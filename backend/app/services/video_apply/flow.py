"""A video application in progress: the draft, as the candidate sees and changes it.

The draft is an application_drafts row (migration 032) in questions mode. Its details hold a copy of the question
set it started from (so changing the questions later never changes what this applicant answers), one answer per
question, and any accommodation they asked for:

    details = {
        "mode": "questions",
        "set": {"id": ..., "version": 2},
        "questions": [{"id": "q1", "prompt": "...", "required": true, "position": 0}],
        "requirements": ["Cash handling"],
        "answers": {"q1": {"media": {"video": id, "audio": id}, "processing": {...}, "transcript": {...},
                           "extracted": {...}, "edited": {...}, "written": null}},
        "accommodation": {"types": ["more_time"], "note": "...", "requested_at": ...} | null,
        "guest": {"token": sha256 of the guest's token} | absent,
    }

What they said (the transcript) is never rewritten. What was read from it is kept beside it, and their own wording
of an answer is kept beside that, marked as theirs (`edited`), with whether it says something the recording
doesn't (`material`): that is shown as a candidate-provided clarification, never as a quote.

Every change to `details` happens under a row lock on the draft, re-read inside the lock, so an answer being read
in the background and the candidate's own edits never overwrite each other.
"""

import copy
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.enums import Weekday
from app.core.errors import ConflictError, NotFoundError, UnprocessableError
from app.models import Application, ApplicationDraft, ApplicationMedia, Candidate, Job, JobQuestionSet
from app.models.base import utcnow
from app.schemas.intake import AIAvailability, SegmentOut
from app.schemas.video_apply import (
    AccommodationIn,
    AccommodationOut,
    AnswerOut,
    Applicant,
    ContactOut,
    DraftPatch,
    EditOut,
    ExtractedOut,
    FactOut,
    QuestionPreview,
    QuoteOut,
    StartIn,
    TranscriptOut,
    VideoDraftOut,
    VideoLimits,
    VideoState,
)
from app.services import careers
from app.services.ai.router import ModelRouter
from app.services.intake import drafts, media, media_check, text
from app.services.questions import sets

MODE = "questions"
QUESTION_SECONDS = 60
MORE_TIME_SECONDS = 120
COUNTDOWN_SECONDS = 3
ACTIVE = ("transcribing", "extracting")
STALE_AFTER = timedelta(minutes=4)
MIN_WRITTEN = 2

NOT_OFFERED = "This job doesn't take video applications."
MESSAGES = {
    "transcription_unavailable": (
        "We can't turn this answer into text right now. Your recording is kept and goes with your application. "
        "You can try again later."
    ),
    "transcription_failed": "Turning this answer into text didn't work. Try again, or record it again.",
    "no_speech": "We couldn't hear any speech in this answer. Record it again.",
    "recording_missing": "We don't have this recording. Record it again.",
    "extraction_unavailable": (
        "We can't read this answer right now. What you said is kept exactly as you said it, and you can write the "
        "answer in your own words below."
    ),
    "extraction_failed": "Reading this answer didn't work. Try again, or write the answer in your own words below.",
    "too_many_attempts": "This answer has been read several times already. Write it in your own words if anything is wrong.",
    "processing_error": "Something went wrong on our side and nothing was lost. Try again.",
}


class VideoUnavailable(ConflictError):
    code = "video_not_available"


def is_questions(draft: ApplicationDraft) -> bool:
    return (draft.details or {}).get("mode") == MODE


def accommodation_types(draft: ApplicationDraft) -> list[str]:
    found = (draft.details or {}).get("accommodation") or {}
    return list(found.get("types") or [])


def answer_seconds(draft: ApplicationDraft | None) -> int:
    return MORE_TIME_SECONDS if draft is not None and "more_time" in accommodation_types(draft) else QUESTION_SECONDS


def limits(draft: ApplicationDraft | None = None) -> VideoLimits:
    return VideoLimits(
        answer_seconds=answer_seconds(draft),
        more_time_seconds=MORE_TIME_SECONDS,
        countdown_seconds=COUNTDOWN_SECONDS,
        max_video_bytes=settings.media_max_video_mb * 1024 * 1024,
        max_audio_bytes=settings.media_max_audio_mb * 1024 * 1024,
        part_bytes=drafts.PART_BYTES,
        video_types=sorted(media_check.VIDEO_TYPES),
        audio_types=sorted(media_check.AUDIO_TYPES),
        draft_days=settings.draft_retention_days,
        recording_days=settings.media_retention_days,
    )


def empty_answer(attempt: int = 0) -> dict[str, Any]:
    """`attempt` only ever grows (it names a reading, so one from an earlier take can never write over a later one);
    `tries` counts readings of the current take."""
    return {
        "media": {"video": None, "audio": None},
        "duration_ms": None,
        "processing": {"status": "idle", "code": None, "attempt": attempt, "tries": 0, "started_at": None},
        "transcript": None,
        "extracted": None,
        "edited": None,
        "written": None,
    }


def fresh(found: JobQuestionSet) -> dict[str, Any]:
    questions = [
        {"id": item["id"], "prompt": item["prompt"], "required": bool(item.get("required", True)), "position": index}
        for index, item in enumerate(found.questions)
    ]
    return {
        "mode": MODE,
        "set": {"id": str(found.id), "version": found.version},
        "questions": questions,
        "requirements": list(found.requirements or []),
        "answers": {item["id"]: empty_answer() for item in questions},
        "accommodation": None,
    }


def questions_of(details: dict[str, Any]) -> list[dict[str, Any]]:
    return list(details.get("questions") or [])


def answer_of(details: dict[str, Any], question_id: str) -> dict[str, Any]:
    answers = details.get("answers") or {}
    if question_id not in answers:
        raise NotFoundError("That question isn't in this application.", code="question_not_found")
    return answers[question_id]


def source_of(answer: dict[str, Any], method: str | None) -> str:
    """What the candidate said for one question: its transcript, or (with the written-answers accommodation) what
    they wrote."""
    transcript = answer.get("transcript") or {}
    if transcript.get("text"):
        return str(transcript["text"])
    if method == "text":
        return str(answer.get("written") or "")
    return ""


def running(answer: dict[str, Any], now: datetime | None = None) -> bool:
    proc = answer.get("processing") or {}
    started = proc.get("started_at")
    if proc.get("status") not in ACTIVE or not started:
        return False
    return (now or utcnow()) - datetime.fromisoformat(started) < STALE_AFTER


def answered(answer: dict[str, Any], method: str | None, ready: set[str]) -> bool:
    """A recording is up (the picture too, for a video answer), or a written answer under the accommodation."""
    if method == "text":
        return len((answer.get("written") or "").strip()) >= MIN_WRITTEN
    recorded = answer.get("media") or {}
    if not recorded.get("audio") or recorded["audio"] not in ready:
        return False
    return method != "video" or (recorded.get("video") is not None and recorded["video"] in ready)


def material(edited: str, source: str) -> bool:
    """Whether the candidate's wording says something what they said doesn't: a number it doesn't have, or two or
    more meaningful words it never uses. Rewording, fixing a word the transcript got wrong, or leaving something out
    isn't material; adding a fact is."""
    if not source.strip():
        return True
    have = set(text.numbers(source))
    if any(number not in have for number in text.numbers(edited)):
        return True
    known = set(text.content_words(source))
    new = {word for word in text.content_words(edited) if word not in known}
    return len(new) >= 2


async def locked(session: AsyncSession, draft_id: uuid.UUID) -> ApplicationDraft:
    """The draft, read again under a row lock held until the next commit (Postgres; SQLite writes one at a time)."""
    draft = await session.scalar(
        select(ApplicationDraft)
        .where(ApplicationDraft.id == draft_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if draft is None:
        raise NotFoundError("We couldn't find that application.", code="draft_not_found")
    return draft


async def own(
    session: AsyncSession, candidate: Candidate, draft_id: uuid.UUID, *, open_only: bool = True
) -> ApplicationDraft:
    """The candidate's own video application, or 404 as if it didn't exist (an application of the other kind too)."""
    draft = await drafts.own(session, candidate, draft_id, open_only=False, questions=True)
    if not is_questions(draft):
        raise NotFoundError("We couldn't find that application.", code="draft_not_found")
    if open_only and draft.status != "open":
        raise ConflictError("This application has already been submitted.", code="already_submitted")
    return draft


def _availability(router: ModelRouter | None) -> AIAvailability:
    if router is None:
        return AIAvailability(transcription=False, extraction=False)
    return drafts.availability(router)


def _quote(quote: dict[str, Any] | None, segments: list[dict[str, Any]]) -> QuoteOut | None:
    if not quote:
        return None
    began, ended = text.spoken_at(segments, quote["start"], quote["end"]) if segments else (None, None)
    return QuoteOut(text=quote["text"], start=quote["start"], end=quote["end"], start_ms=began, end_ms=ended)


def transcript_out(transcript: dict[str, Any] | None) -> TranscriptOut | None:
    if not transcript:
        return None
    return TranscriptOut(
        text=str(transcript.get("text", "")),
        segments=[
            SegmentOut(text=item["text"], start_ms=item["start_ms"], end_ms=item["end_ms"])
            for item in transcript.get("segments") or []
        ],
        duration_ms=transcript.get("duration_ms"),
        language=transcript.get("language"),
    )


def extracted_out(extracted: dict[str, Any] | None, segments: list[dict[str, Any]]) -> ExtractedOut | None:
    if not extracted:
        return None
    return ExtractedOut(
        answer=extracted.get("answer"),
        quote=_quote(extracted.get("quote"), segments),
        addresses=extracted.get("addresses") or "no",
        missing=list(extracted.get("missing") or []),
        facts=[
            FactOut(
                id=fact["id"],
                kind=fact["kind"],
                value=fact["value"],
                quote=_quote(fact["quote"], segments),  # type: ignore[arg-type]
                removed=bool(fact.get("removed")),
            )
            for fact in extracted.get("facts") or []
        ],
        unsupported=int(extracted.get("unsupported") or 0),
    )


def accommodation_out(found: dict[str, Any] | None) -> AccommodationOut | None:
    if not found or not found.get("types"):
        return None
    requested = found.get("requested_at")
    return AccommodationOut(
        types=list(found["types"]),
        note=found.get("note"),
        requested_at=datetime.fromisoformat(requested) if requested else None,
    )


def missing(draft: ApplicationDraft, job: Job, rows: list[ApplicationMedia]) -> list[str]:
    """What still stands between this draft and sending it, in words. Empty: it can be sent."""
    details = draft.details or {}
    contact = draft.contact or {}
    needs: list[str] = []
    if not (contact.get("first_name") or contact.get("full_name") or "").strip():
        needs.append("Enter your first name.")
    if details.get("guest") and "first_name" in contact and not (contact.get("last_name") or "").strip():
        needs.append("Enter your last name.")
    if not (contact.get("phone") or "").strip():
        needs.append("Enter your phone number.")
    if draft.processing_consent_at is None:
        needs.append("Agree to how your answers are used.")
    if draft.method != "text" and draft.recording_consent_at is None:
        needs.append("Agree to be recorded.")
    ready = {str(item.id) for item in rows if item.status == "ready"}
    if any(item.status == "uploading" for item in rows):
        needs.append("Wait for your recordings to finish uploading.")
    answers = details.get("answers") or {}
    for number, question in enumerate(questions_of(details), start=1):
        answer = answers.get(question["id"]) or {}
        if question.get("required", True) and not answered(answer, draft.method, ready):
            needs.append(f"Answer question {number}.")
    if any(running(answer) for answer in answers.values()):
        needs.append("Wait until your answers have been read.")
    return needs


def view(
    draft: ApplicationDraft, job: Job, rows: list[ApplicationMedia], router: ModelRouter | None = None
) -> VideoDraftOut:
    details = draft.details or {}
    contact = draft.contact or {}
    by_id = {str(item.id): item for item in rows if item.status in ("uploading", "ready", "rejected")}
    ready = {key for key, item in by_id.items() if item.status == "ready"}
    answers = details.get("answers") or {}
    out: list[AnswerOut] = []
    for question in questions_of(details):
        answer = answers.get(question["id"]) or empty_answer()
        recorded = answer.get("media") or {}
        mine = [drafts.media_out(by_id[key]) for key in (recorded.get("video"), recorded.get("audio")) if key in by_id]
        proc = answer.get("processing") or {}
        status = proc.get("status") or "idle"
        code = proc.get("code")
        if status in ACTIVE and not running(answer):
            status = "failed"  # stopped part-way (a restart): trying again is safe
        if status == "failed" and not code:
            code = "processing_error"
        segments = (answer.get("transcript") or {}).get("segments") or []
        edited = answer.get("edited")
        out.append(
            AnswerOut(
                id=question["id"],
                prompt=question["prompt"],
                required=bool(question.get("required", True)),
                position=int(question.get("position", 0)),
                media=mine,
                duration_ms=answer.get("duration_ms"),
                processing=status,
                processing_code=code,
                processing_message=MESSAGES.get(code or ""),
                transcript=transcript_out(answer.get("transcript")),
                extracted=extracted_out(answer.get("extracted"), segments),
                edited=EditOut(
                    text=edited["text"], material=bool(edited["material"]), at=datetime.fromisoformat(edited["at"])
                )
                if edited
                else None,
                written=answer.get("written"),
                answered=answered(answer, draft.method, ready),
            )
        )
    needs = missing(draft, job, rows) if draft.status == "open" else []
    return VideoDraftOut(
        id=draft.id,
        job_id=draft.job_id,
        job_title=job.title,
        company=job.company.name if job.company else None,
        status=draft.status,  # type: ignore[arg-type]
        revision=draft.revision,
        method=draft.method or "video",  # type: ignore[arg-type]
        guest=bool(details.get("guest")),
        consent_version=draft.consent_version,
        recording_consent=draft.recording_consent_at is not None,
        processing_consent=draft.processing_consent_at is not None,
        contact=ContactOut(
            full_name=contact.get("full_name"),
            first_name=contact.get("first_name", names_of(contact.get("full_name"))[0]),
            last_name=contact.get("last_name", names_of(contact.get("full_name"))[1]),
            email=contact.get("email"),
            phone=contact.get("phone"),
            availability=[Weekday(day) for day in contact.get("availability") or []],
        ),
        question_version=int((details.get("set") or {}).get("version") or 0),
        questions=out,
        limits=limits(draft),
        accommodation=accommodation_out(details.get("accommodation")),
        work_days=[Weekday(day) for day in job.work_days or []],
        missing=needs,
        can_submit=draft.status == "open" and not needs,
        ai=_availability(router),
        application_id=draft.application_id,
        expires_at=draft.expires_at,
        updated_at=draft.updated_at,
    )


async def read(
    session: AsyncSession, router: ModelRouter | None, candidate: Candidate, draft_id: uuid.UUID
) -> VideoDraftOut:
    draft = await own(session, candidate, draft_id, open_only=False)
    job = await session.get(Job, draft.job_id)
    assert job is not None
    return view(draft, job, await drafts.media_of(session, draft), router)


def preview(found: JobQuestionSet | None) -> list[QuestionPreview]:
    return [
        QuestionPreview(id=item["id"], prompt=item["prompt"], required=bool(item.get("required", True)), position=index)
        for index, item in enumerate(found.questions if found else [])
    ]


def full_name(candidate: Candidate) -> str:
    return " ".join(part for part in (candidate.first_name, candidate.last_name) if part).strip()


def names_of(full: str | None) -> tuple[str, str]:
    """A full name as first and last, for drafts saved before the two were asked for apart."""
    first, _, rest = " ".join((full or "").split()).partition(" ")
    return first[:100], rest[:100]


def named(contact: dict[str, Any], first: str, last: str) -> None:
    contact["first_name"], contact["last_name"] = first, last
    contact["full_name"] = " ".join(part for part in (first, last) if part)


async def state(
    session: AsyncSession, router: ModelRouter | None, candidate: Candidate | None, job_id: uuid.UUID
) -> VideoState:
    """Whether this job takes video applications and the questions, shown before anything is recorded. Signed in,
    also the application in progress and whether they have applied."""
    job = await careers.public_job(session, job_id)
    if job is None:
        raise NotFoundError(careers.NOT_LISTED, code="job_not_found")
    found = await sets.offering(session, job)
    base = VideoState(
        offered=found is not None,
        job_id=job.id,
        job_title=job.title,
        company=job.company.name,
        questions=preview(found),
        limits=limits(),
        consent_version=drafts.CONSENT_VERSION,
        work_days=[Weekday(day) for day in job.work_days or []],
    )
    if candidate is None or found is None:
        return base
    application = await careers._application_of(session, candidate, job)
    draft = await session.scalar(
        select(ApplicationDraft).where(ApplicationDraft.candidate_id == candidate.id, ApplicationDraft.job_id == job.id)
    )
    current = None
    if draft is not None and draft.status == "open" and is_questions(draft):
        current = view(draft, job, await drafts.media_of(session, draft), router)
        base.limits = current.limits
    base.applicant = Applicant(
        full_name=full_name(candidate),
        first_name=candidate.first_name,
        last_name=candidate.last_name,
        email=candidate.email,
        phone=candidate.phone,
    )
    base.applied = application is not None
    base.application_id = application.id if application else None
    base.draft = current
    return base


def consent(draft: ApplicationDraft, *, processing: bool, recording: bool) -> None:
    """Record what they agreed to, once, under the wording in force. Never a consent to share a recording with
    anyone: that is asked separately, per request, later (services/intake/access.py)."""
    now = utcnow()
    if not processing and draft.processing_consent_at is None:
        raise UnprocessableError(
            "Agree to how your answers are used before you start.", code="processing_consent_required"
        )
    if draft.method != "text" and not recording and draft.recording_consent_at is None:
        raise UnprocessableError("Agree to be recorded before you start.", code="recording_consent_required")
    draft.consent_version = drafts.CONSENT_VERSION
    if processing and draft.processing_consent_at is None:
        draft.processing_consent_at = now
    if recording and draft.recording_consent_at is None:
        draft.recording_consent_at = now


async def erase_draft_media(session: AsyncSession, storage: Any, draft: ApplicationDraft, reason: str) -> None:
    for item in await drafts.media_of(session, draft):
        await media.erase(session, storage, item, reason)


async def begin(
    session: AsyncSession,
    storage: Any,
    candidate: Candidate,
    job: Job,
    found: JobQuestionSet,
    body: StartIn,
    contact: dict[str, Any],
    *,
    guest: dict[str, Any] | None = None,
) -> ApplicationDraft:
    """Start, or pick up, the candidate's video application to this job. Starting again never makes a second draft.
    A draft of the other kind (an earlier single-answer application) is started over in this one's shape."""
    if body.availability:
        careers._check_availability(job, list(body.availability))
    if await careers._application_of(session, candidate, job) is not None:
        raise ConflictError("You've already applied for this job.", code="already_applied")
    draft = await session.scalar(
        select(ApplicationDraft).where(ApplicationDraft.candidate_id == candidate.id, ApplicationDraft.job_id == job.id)
    )
    if draft is not None and draft.status != "open":
        raise ConflictError("You've already applied for this job.", code="already_applied")
    restart = draft is not None and (not is_questions(draft) or guest is not None)
    if draft is not None and restart:
        await erase_draft_media(session, storage, draft, "restarted")
    if draft is None:
        draft = ApplicationDraft(
            id=uuid.uuid4(),
            candidate_id=candidate.id,
            job_id=job.id,
            status="open",
            clarifications=[],
            expires_at=utcnow() + timedelta(days=settings.draft_retention_days),
        )
        session.add(draft)
    if restart or not is_questions(draft):
        draft.details = fresh(found)
        draft.transcript = None
        draft.answer_text = None
        draft.clarifications = []
        draft.processing_status = "idle"
        draft.processing_code = None
        draft.recording_consent_at = None
        draft.processing_consent_at = None
        draft.revision = (draft.revision or 0) + 1
    if guest is not None:
        details = copy.deepcopy(draft.details)
        details["guest"] = guest
        draft.details = details
    if body.accommodation is not None:
        details = copy.deepcopy(draft.details)
        _accommodate(draft, details, body.accommodation, body.recording_consent)
        draft.details = details
    else:
        draft.method = "video" if not accommodation_types(draft) else draft.method or "video"
    consent(draft, processing=body.processing_consent, recording=body.recording_consent)
    draft.contact = {**contact, "phone_consent": True}
    draft.expires_at = utcnow() + timedelta(days=settings.draft_retention_days)
    return draft


async def start(
    session: AsyncSession,
    router: ModelRouter | None,
    storage: Any,
    candidate: Candidate,
    job_id: uuid.UUID,
    body: StartIn,
) -> VideoDraftOut:
    """Signed in: the application is under the account's own name and email, never ones a request sends."""
    job = await careers._job_taking_applications(session, job_id)
    found = await sets.offering(session, job)
    if found is None:
        raise VideoUnavailable(NOT_OFFERED)
    await careers._lock_email(session, candidate.email)
    contact = {
        "full_name": full_name(candidate) or candidate.email,
        "first_name": candidate.first_name or "",
        "last_name": candidate.last_name or "",
        "email": candidate.email,
        "phone": body.phone,
        "availability": [day.value for day in body.availability],
    }
    draft = await begin(session, storage, candidate, job, found, body, contact)
    await session.commit()
    await session.refresh(draft)
    return view(draft, job, await drafts.media_of(session, draft), router)


def _accommodate(draft: ApplicationDraft, details: dict[str, Any], wanted: AccommodationIn, recording: bool) -> None:
    """What they asked for, and what it changes: more time per answer, sound only, or answers in writing. Whatever
    they ask for is shown to the employer with the application and never changes how the answers are read."""
    types = list(dict.fromkeys(wanted.types))
    note = " ".join((wanted.note or "").split()) or None
    if not types and note:
        types = ["other"]
    before = details.get("accommodation") or {}
    if not types:
        details["accommodation"] = None
    else:
        changed = types != before.get("types") or note != before.get("note")
        details["accommodation"] = {
            "types": types,
            "note": note,
            "requested_at": utcnow().isoformat()
            if changed or not before.get("requested_at")
            else before["requested_at"],
        }
    method = "text" if "written" in types else "voice" if "camera_off" in types else "video"
    if method != "text" and draft.recording_consent_at is None and not recording:
        raise UnprocessableError(
            "Agree to be recorded to answer on camera or by voice.", code="recording_consent_required"
        )
    draft.method = method


async def update(
    session: AsyncSession, router: ModelRouter | None, candidate: Candidate, draft_id: uuid.UUID, body: DraftPatch
) -> tuple[VideoDraftOut, list[str]]:
    """The candidate's changes: contact details, their own wording of an answer, facts they took out, written
    answers (with that accommodation) and accommodations. Returns the draft and the questions whose written answer
    changed, to be read again."""
    await own(session, candidate, draft_id)
    draft = await locked(session, draft_id)
    if body.revision != draft.revision:
        raise drafts.StaleDraft("This application was changed in another tab. Reload it to carry on.")
    job = await session.get(Job, draft.job_id)
    assert job is not None
    details = copy.deepcopy(draft.details or {})
    contact = dict(draft.contact or {})
    reread: list[str] = []
    if (body.first_name is not None or body.last_name is not None) and details.get("guest"):
        # Signed in, the name is the account's.
        before = (contact.get("first_name"), contact.get("last_name"))
        if before == (None, None):
            before = names_of(contact.get("full_name"))
        named(contact, body.first_name or before[0] or "", body.last_name or before[1] or "")
    if body.phone is not None:
        contact["phone"] = body.phone
    if body.availability is not None:
        if body.availability:
            careers._check_availability(job, list(body.availability))
        contact["availability"] = [day.value for day in body.availability]
    if body.recording_consent:
        consent(draft, processing=False, recording=True)
    if body.accommodation is not None:
        _accommodate(draft, details, body.accommodation, bool(body.recording_consent))
    for patch in body.answers:
        answer = answer_of(details, patch.id)
        if patch.written is not None:
            if draft.method != "text":
                raise ConflictError(
                    "Written answers are part of the written-answers accommodation.", code="written_not_requested"
                )
            written = patch.written.strip() or None
            if written != answer.get("written"):
                answer["written"] = written
                answer["extracted"] = None
                answer["edited"] = None
                # A reading of the earlier words, still under way, can no longer write over these.
                proc = answer.get("processing") or {}
                answer["processing"] = {
                    **proc,
                    "status": "idle",
                    "code": None,
                    "tries": 0,
                    "attempt": int(proc.get("attempt") or 0) + 1,
                    "started_at": None,
                }
                if written:
                    reread.append(patch.id)
        if patch.clear_edit:
            answer["edited"] = None
        elif patch.edited_text is not None:
            wording = " ".join(patch.edited_text.split())
            source = source_of(answer, draft.method)
            if not wording:
                answer["edited"] = None
            elif not source and not (answer.get("media") or {}).get("audio"):
                raise ConflictError("Record this answer before changing it.", code="nothing_to_edit")
            else:
                extracted = answer.get("extracted") or {}
                if wording != (extracted.get("answer") or ""):
                    answer["edited"] = {
                        "text": wording,
                        "at": utcnow().isoformat(),
                        "material": material(wording, source),
                    }
        facts = (answer.get("extracted") or {}).get("facts") or []
        for fact in facts:
            if fact["id"] in patch.remove_facts:
                fact["removed"] = True
            if fact["id"] in patch.restore_facts:
                fact["removed"] = False
    draft.details = details
    draft.contact = contact
    draft.revision += 1
    draft.expires_at = utcnow() + timedelta(days=settings.draft_retention_days)
    await session.commit()
    await session.refresh(draft)
    return view(draft, job, await drafts.media_of(session, draft), router), reread


async def application_of(session: AsyncSession, candidate: Candidate, job: Job) -> Application | None:
    return await careers._application_of(session, candidate, job)
