"""The application in progress: one per candidate and job, kept on the server so a refresh, a closed tab or a
dropped connection loses nothing.

A draft is the candidate's alone. Every function here takes the signed-in candidate and reads only their own rows;
no employer query can load a draft (core/tenancy.py). What the candidate said (a transcript, or what they typed) is
the source and is never rewritten: what was read from it is kept beside it, field by field, and their own changes
are recorded as theirs (services/intake/statements.py).

`revision` counts the candidate's saves. A save names the revision the page last read; if another tab saved since,
it is refused (409 stale_draft) and the page reloads rather than overwrite.
"""

import copy
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.enums import Weekday
from app.core.errors import ConflictError, NotFoundError, UnprocessableError
from app.models import (
    Application,
    ApplicationDraft,
    ApplicationMedia,
    Candidate,
    CandidateCareerProfile,
    Job,
    ScreeningCriteriaVersion,
)
from app.models.base import utcnow
from app.schemas.intake import (
    AIAvailability,
    AnsweredOut,
    ContactOut,
    DraftOut,
    DraftUpdate,
    FieldOut,
    IntakeState,
    LimitsOut,
    MediaOut,
    QuestionOut,
    QuoteOut,
    SegmentOut,
    StartIn,
    StatementIn,
    StatementOut,
    ToolsOut,
    TranscriptOut,
)
from app.services import careers
from app.services.ai.router import ModelRouter, Task
from app.services.evidence.criteria import Criterion
from app.services.intake import clarify, media_check, statements, text

# The wording a candidate agreed to. A change to what is recorded, processed or kept gets a new version, so a
# draft or a grant always says which wording it was given under (docs/video-applications.md).
CONSENT_VERSION = "2026-12-28"
SHARING_CONSENT_VERSION = "2026-12-28"
PART_BYTES = 2 * 1024 * 1024
MIN_ANSWER = 40  # characters: less than a sentence or two isn't an answer anyone can review
ACTIVE = ("transcribing", "extracting")
READING_FOR = timedelta(minutes=4)  # after this a reading nobody finished can be started again

NOT_OFFERED = "This job doesn't take applications this way. You can apply with your résumé instead."
MESSAGES = {
    "transcription_unavailable": (
        "We can't turn recordings into text right now. Type your answer below (your recording stays attached), "
        "or try again later."
    ),
    "transcription_failed": "Turning your recording into text didn't work. Try again, or type your answer below.",
    "no_speech": "We couldn't hear any speech in that recording. Record again, or type your answer below.",
    "recording_missing": "We don't have your recording. Record again, or type your answer below.",
    "extraction_unavailable": (
        "We can't read the details out of your answer right now. Add your examples below yourself: your answer is "
        "kept exactly as you gave it."
    ),
    "extraction_failed": (
        "Reading the details out of your answer didn't work. Try again, or add your examples below yourself."
    ),
    "too_many_attempts": "This answer has been read several times already. Add or correct the details yourself.",
    "processing_error": "Something went wrong on our side and nothing was lost. Try again.",
}


class GuidedUnavailable(ConflictError):
    code = "guided_not_available"


class StaleDraft(ConflictError):
    code = "stale_draft"


class StillReading(ConflictError):
    code = "still_reading"


def reading(draft: ApplicationDraft) -> bool:
    """Whether the answer is being read right now (and not by a process that stopped part-way)."""
    return (
        draft.processing_status in ACTIVE
        and draft.processing_started_at is not None
        and utcnow() - draft.processing_started_at < READING_FOR
    )


def offered(job: Job) -> bool:
    """Whether this job takes applications made by describing your experience: the rollout flag, somewhere private
    to keep a recording, and the employer's own switch for the job."""
    return settings.guided_applications_on and job.guided_applications


def limits() -> LimitsOut:
    return LimitsOut(
        max_seconds=settings.media_max_seconds,
        max_video_bytes=settings.media_max_video_mb * 1024 * 1024,
        max_audio_bytes=settings.media_max_audio_mb * 1024 * 1024,
        part_bytes=PART_BYTES,
        video_types=sorted(media_check.VIDEO_TYPES),
        audio_types=sorted(media_check.AUDIO_TYPES),
        draft_days=settings.draft_retention_days,
        recording_days=settings.media_retention_days,
    )


def availability(router: ModelRouter) -> AIAvailability:
    return AIAvailability(
        transcription=router.available(Task.TRANSCRIPTION), extraction=router.available(Task.STRUCTURED_EXTRACTION)
    )


def source_text(draft: ApplicationDraft) -> str:
    """What the candidate said: the transcript of their recording, or what they typed."""
    if draft.transcript and draft.transcript.get("text"):
        return str(draft.transcript["text"])
    return draft.answer_text or ""


def source_kind(draft: ApplicationDraft) -> str:
    return "transcript" if draft.transcript and draft.transcript.get("text") else "typed_answer"


def statement_out(statement: dict[str, Any], segments: list[dict[str, Any]] | None = None) -> StatementOut:
    quote = statement.get("quote")
    quoted = None
    if quote:
        began, ended = text.spoken_at(segments, quote["start"], quote["end"]) if segments else (None, None)
        quoted = QuoteOut(text=quote["text"], start=quote["start"], end=quote["end"], start_ms=began, end_ms=ended)
    return StatementOut(
        id=statement["id"],
        origin=statement.get("origin", "extracted"),
        include=bool(statement.get("include", True)),
        quote=quoted,
        fields={
            name: FieldOut(
                value=statements.value(statement, name),
                source=(statement["fields"].get(name) or {}).get("source", "candidate"),
                edited=bool((statement["fields"].get(name) or {}).get("edited")),
                original=(statement["fields"].get(name) or {}).get("original"),
            )
            for name in statements.FIELDS
        },
        tools=ToolsOut(
            value=statements.tools(statement),
            source=(statement.get("tools") or {}).get("source", "candidate"),
            edited=bool((statement.get("tools") or {}).get("edited")),
            original=(statement.get("tools") or {}).get("original"),
        ),
        ownership=statements.ownership(statement),  # type: ignore[arg-type]
        gaps=statements.gaps(statement),
        corrected=statements.corrected(statement),
        changed=bool(statement.get("changed")),
    )


def media_out(media: ApplicationMedia) -> MediaOut:
    return MediaOut(
        id=media.id,
        kind=media.kind,  # type: ignore[arg-type]
        status=media.status,  # type: ignore[arg-type]
        content_type=media.content_type,
        declared_bytes=media.declared_bytes,
        received_bytes=media.received_bytes,
        parts=media.parts,
        part_bytes=PART_BYTES,
        parts_expected=-(-media.declared_bytes // PART_BYTES),
        duration_ms=media.duration_ms,
        rejected_reason=media.rejected_reason,
    )


def _contact(draft: ApplicationDraft) -> ContactOut:
    contact = draft.contact or {}
    return ContactOut(
        phone=contact.get("phone"),
        phone_consent=bool(contact.get("phone_consent")),
        linkedin_url=contact.get("linkedin_url"),
        availability=[Weekday(day) for day in contact.get("availability") or []],
    )


def has_content(draft: ApplicationDraft) -> bool:
    """Something a person can review: an answer of a few sentences, or at least one example with something in it."""
    if len(source_text(draft).strip()) >= MIN_ANSWER:
        return True
    return any(
        item.get("include", True) and any(statements.value(item, name) for name in statements.FIELDS)
        for item in (draft.details or {}).get("statements", [])
    )


def missing(draft: ApplicationDraft, job: Job, media: list[ApplicationMedia]) -> list[str]:
    """What still stands between this draft and submitting it, in words. Empty: it can be sent."""
    needs: list[str] = []
    if draft.method is None:
        return ["Choose how you'd like to answer."]
    if draft.processing_consent_at is None:
        needs.append("Agree to how your answer is used.")
    recorded = any(item.kind == "audio" and item.status == "ready" for item in media)
    uploading = any(item.status == "uploading" for item in media)
    if uploading:
        needs.append("Wait for your recording to finish uploading.")
    if draft.processing_status in ACTIVE:
        needs.append("Wait until your answer has been read.")
    elif not has_content(draft):
        if draft.method == "text" or recorded:
            needs.append("Write a few sentences about the work you've done, or add at least one example of it.")
        else:
            needs.append("Record your answer, type it instead, or add at least one example of your work.")
    if clarify.current(draft.clarifications or []) is not None:
        needs.append("Answer or skip the follow-up question.")
    if job.work_days and not (draft.contact or {}).get("availability"):
        needs.append("Choose the days you can work.")
    return needs


def view(
    draft: ApplicationDraft, job: Job, media: list[ApplicationMedia], router: ModelRouter | None = None
) -> DraftOut:
    details = draft.details or {}
    questions = draft.clarifications or []
    segments = (draft.transcript or {}).get("segments") or []
    by_id = {item["id"]: item for item in details.get("statements", [])}
    now_asked = clarify.current(questions)
    asked = [item for item in questions if item["status"] != clarify.RESOLVED]
    needs = missing(draft, job, media) if draft.status == "open" else []
    read = details.get("read") or {}
    live = [item for item in media if item.status in ("uploading", "ready", "rejected")]
    return DraftOut(
        id=draft.id,
        job_id=draft.job_id,
        job_title=job.title,
        company=job.company.name if job.company else None,
        status=draft.status,  # type: ignore[arg-type]
        method=draft.method,  # type: ignore[arg-type]
        revision=draft.revision,
        consent_version=draft.consent_version,
        recording_consent=draft.recording_consent_at is not None,
        processing_consent=draft.processing_consent_at is not None,
        answer_text=draft.answer_text,
        transcript=TranscriptOut(
            text=str(draft.transcript.get("text", "")),
            segments=[
                SegmentOut(text=item["text"], start_ms=item["start_ms"], end_ms=item["end_ms"]) for item in segments
            ],
            duration_ms=draft.transcript.get("duration_ms"),
            language=draft.transcript.get("language"),
        )
        if draft.transcript
        else None,
        statements=[statement_out(item, segments) for item in details.get("statements", [])],
        skills=[str(skill) for skill in details.get("skills", [])],
        question=QuestionOut(
            id=now_asked["id"],
            statement_id=now_asked["statement_id"],
            about=statements.summary(by_id[now_asked["statement_id"]]) if now_asked["statement_id"] in by_id else "",
            question=now_asked["question"],
            number=asked.index(now_asked) + 1,
            of=len(asked),
        )
        if now_asked
        else None,
        questions_total=len(asked),
        questions_done=sum(1 for item in asked if item["status"] != clarify.OPEN),
        answered=[
            AnsweredOut(question=item["question"], answer=item["answer"], statement_id=item["statement_id"])
            for item in questions
            if item["status"] == clarify.ANSWERED and item.get("answer")
        ],
        processing=draft.processing_status,  # type: ignore[arg-type]
        processing_code=draft.processing_code,
        processing_message=MESSAGES.get(draft.processing_code or ""),
        media=[media_out(item) for item in live],
        contact=_contact(draft),
        work_days=[Weekday(day) for day in job.work_days or []],
        can_submit=draft.status == "open" and not needs,
        missing=needs,
        ai=availability(router) if router else AIAvailability(transcription=False, extraction=False),
        fixture="fixture" in (read.get("source"), (draft.transcript or {}).get("source")),
        unsupported=int(read.get("unsupported") or 0),
        application_id=draft.application_id,
        expires_at=draft.expires_at,
        updated_at=draft.updated_at,
    )


async def media_of(session: AsyncSession, draft: ApplicationDraft) -> list[ApplicationMedia]:
    return list(
        await session.scalars(
            select(ApplicationMedia)
            .where(ApplicationMedia.draft_id == draft.id, ApplicationMedia.status != "deleted")
            .order_by(ApplicationMedia.created_at)
        )
    )


def answers_questions(draft: ApplicationDraft | None) -> bool:
    """Whether the draft is an application made by answering the employer's questions one at a time
    (services/video_apply), which these routes never open."""
    return draft is not None and (draft.details or {}).get("mode") == "questions"


async def own(
    session: AsyncSession,
    candidate: Candidate,
    draft_id: uuid.UUID,
    *,
    open_only: bool = True,
    questions: bool = False,
) -> ApplicationDraft:
    """The candidate's own draft, or 404 as if it didn't exist. One already submitted can be read, not changed.
    A draft answering the employer's questions is opened only by services/video_apply (`questions=True`)."""
    draft = await session.get(ApplicationDraft, draft_id)
    if draft is None or draft.candidate_id != candidate.id or (answers_questions(draft) and not questions):
        raise NotFoundError("We couldn't find that application.", code="draft_not_found")
    if open_only and draft.status != "open":
        raise ConflictError("This application has already been submitted.", code="already_submitted")
    return draft


async def _job(session: AsyncSession, job_id: uuid.UUID) -> Job:
    job = await session.get(Job, job_id)
    if job is None:
        raise NotFoundError(careers.NOT_LISTED, code="job_not_found")
    return job


async def criteria_for(session: AsyncSession, job_id: uuid.UUID) -> list[Criterion]:
    """The job's approved criteria, which decide only which examples a follow-up question is about first."""
    version = await session.scalar(
        select(ScreeningCriteriaVersion)
        .where(ScreeningCriteriaVersion.job_id == job_id)
        .order_by(ScreeningCriteriaVersion.version.desc())
        .limit(1)
    )
    return [Criterion.from_dict(item) for item in version.criteria] if version else []


async def read(session: AsyncSession, router: ModelRouter, candidate: Candidate, draft_id: uuid.UUID) -> DraftOut:
    draft = await own(session, candidate, draft_id, open_only=False)
    return view(draft, await _job(session, draft.job_id), await media_of(session, draft), router)


async def state(session: AsyncSession, router: ModelRouter, candidate: Candidate, job_id: uuid.UUID) -> IntakeState:
    job = await careers.public_job(session, job_id)
    if job is None:
        raise NotFoundError(careers.NOT_LISTED, code="job_not_found")
    draft = await session.scalar(
        select(ApplicationDraft).where(ApplicationDraft.candidate_id == candidate.id, ApplicationDraft.job_id == job.id)
    )
    application = await session.scalar(
        select(Application).where(Application.candidate_id == candidate.id, Application.job_id == job.id).limit(1)
    )
    profile = await session.scalar(
        select(CandidateCareerProfile).where(CandidateCareerProfile.candidate_id == candidate.id)
    )
    on = offered(job) and not await _asks_questions(session, job)
    if answers_questions(draft):
        draft = None
    return IntakeState(
        offered=on,
        available=on and application is None,
        reason=None if on else NOT_OFFERED,
        job_id=job.id,
        job_title=job.title,
        company=job.company.name,
        applied=application is not None,
        withdrawn=application is not None and application.withdrawn_at is not None,
        application_id=application.id if application else None,
        draft=view(draft, job, await media_of(session, draft), router)
        if draft is not None and on and draft.status == "open"
        else None,
        limits=limits(),
        consent_version=CONSENT_VERSION,
        ai=availability(router),
        work_days=[Weekday(day) for day in job.work_days or []],
        profile_examples=len(profile.experiences) if profile else 0,
    )


async def _asks_questions(session: AsyncSession, job: Job) -> bool:
    """A job whose employer set questions takes applications that answer them, not this single answer."""
    from app.services.questions import sets

    return await sets.offering(session, job) is not None


def _consent(draft: ApplicationDraft, *, processing: bool, recording: bool) -> None:
    """Record what they agreed to, once, under the wording in force. Recording is asked for only when a recording
    will be made; neither is ever a consent to share a recording with anyone."""
    now = utcnow()
    if not processing and draft.processing_consent_at is None:
        raise UnprocessableError(
            "Agree to how your answer is used before you start.", code="processing_consent_required"
        )
    if draft.method in ("video", "voice") and not recording and draft.recording_consent_at is None:
        raise UnprocessableError(
            "Agree to be recorded, or type your answer instead.", code="recording_consent_required"
        )
    draft.consent_version = CONSENT_VERSION
    if processing and draft.processing_consent_at is None:
        draft.processing_consent_at = now
    if recording and draft.method in ("video", "voice") and draft.recording_consent_at is None:
        draft.recording_consent_at = now


async def start(
    session: AsyncSession, router: ModelRouter, candidate: Candidate, job_id: uuid.UUID, body: StartIn
) -> DraftOut:
    """Begin, or pick up, the candidate's application to this job. Starting again never makes a second draft."""
    job = await careers._job_taking_applications(session, job_id)
    if not offered(job) or await _asks_questions(session, job):
        raise GuidedUnavailable(NOT_OFFERED)
    await careers._lock_email(session, candidate.email)
    if await careers._application_of(session, candidate, job) is not None:
        raise ConflictError("You've already applied for this job.", code="already_applied")
    draft = await session.scalar(
        select(ApplicationDraft).where(ApplicationDraft.candidate_id == candidate.id, ApplicationDraft.job_id == job.id)
    )
    if answers_questions(draft):
        raise GuidedUnavailable(NOT_OFFERED)
    if draft is not None and draft.status != "open":
        raise ConflictError("You've already applied for this job.", code="already_applied")
    if draft is None:
        draft = ApplicationDraft(
            id=uuid.uuid4(),
            candidate_id=candidate.id,
            job_id=job.id,
            status="open",
            details={"statements": [], "skills": []},
            clarifications=[],
            contact={},
            expires_at=utcnow() + timedelta(days=settings.draft_retention_days),
        )
        session.add(draft)
        if body.use_profile:
            from app.services.intake import profile

            draft.details = await profile.seed(session, candidate, await criteria_for(session, job.id))
    draft.method = body.method
    _consent(draft, processing=body.processing_consent, recording=body.recording_consent)
    draft.expires_at = utcnow() + timedelta(days=settings.draft_retention_days)
    await session.commit()
    await session.refresh(draft)
    return view(draft, job, await media_of(session, draft), router)


def reset_reading(draft: ApplicationDraft) -> None:
    """The answer changed, so what was read from the old one goes: the examples a model proposed and the questions
    about them. What the candidate typed in themselves, and what came from their profile, stays."""
    details = copy.deepcopy(draft.details or {})
    details["statements"] = [item for item in details.get("statements", []) if item.get("origin") != "extracted"]
    details.pop("read", None)
    draft.details = details
    draft.clarifications = []
    if draft.processing_status not in ACTIVE:
        draft.processing_status = "idle"
        draft.processing_code = None


def _apply(details: dict[str, Any], items: list[StatementIn]) -> None:
    current = details.setdefault("statements", [])
    by_id = {item["id"]: item for item in current}
    for item in items:
        if item.id is None:
            if item.remove or not (any((value or "").strip() for value in item.fields.values()) or item.tools):
                continue
            added = sum(1 for existing in current if existing.get("origin") == "candidate")
            if added >= statements.MAX_STATEMENTS:
                raise UnprocessableError(
                    f"You can add up to {statements.MAX_STATEMENTS} examples of your own.", code="too_many_examples"
                )
            taken = {existing["id"] for existing in current}
            new_id = next(f"m{number}" for number in range(1, 200) if f"m{number}" not in taken)
            statement = statements.empty(new_id, "candidate")
            current.append(statement)
        else:
            statement = by_id.get(item.id)  # type: ignore[assignment]
            if statement is None:
                raise UnprocessableError("That example isn't in this application.", code="unknown_example")
            if item.remove and statement.get("origin") == "candidate":
                current.remove(statement)
                continue
        statement["include"] = item.include and not item.remove
        statement["changed"] = True
        for name, value in item.fields.items():
            statements.set_field(statement, name, value, by_candidate=True)
        if item.tools is not None:
            statements.set_tools(statement, item.tools, by_candidate=True)


def settle(draft: ApplicationDraft) -> None:
    """A question whose example was left out, or whose missing fact the candidate has since filled in themselves,
    is no longer asked."""
    questions = copy.deepcopy(draft.clarifications or [])
    by_id = {item["id"]: item for item in (draft.details or {}).get("statements", [])}
    for question in questions:
        if question["status"] != clarify.OPEN:
            continue
        statement = by_id.get(question["statement_id"])
        if statement is None or not statement.get("include", True) or question["gap"] not in statements.gaps(statement):
            question["status"] = clarify.RESOLVED
    draft.clarifications = questions


async def update(
    session: AsyncSession, router: ModelRouter, candidate: Candidate, draft_id: uuid.UUID, body: DraftUpdate
) -> DraftOut:
    draft = await own(session, candidate, draft_id)
    if body.revision != draft.revision:
        raise StaleDraft("This application was changed in another tab. Reload it to carry on.")
    job = await _job(session, draft.job_id)
    changes_answer = body.answer_text is not None or body.statements is not None or body.skills is not None
    if reading(draft) and (changes_answer or (body.method is not None and body.method != draft.method)):
        raise StillReading("We're still reading your answer. This takes a moment.")
    if body.method is not None and body.method != draft.method:
        draft.method = body.method
        _consent(draft, processing=False, recording=bool(body.recording_consent))
        if body.method == "text" and draft.transcript:
            # Typing instead: what they type is the answer now, so what was read from the recording goes. The
            # recording itself stays until they submit (a written answer is sent without one) or delete it.
            draft.transcript = None
            reset_reading(draft)
    elif body.recording_consent:
        _consent(draft, processing=False, recording=True)
    if body.answer_text is not None:
        typed = body.answer_text.strip() or None
        if typed != draft.answer_text:
            if draft.transcript and draft.transcript.get("text"):
                # The transcript is what they said and is never rewritten. Details read from it are corrected in
                # the examples, where the change is kept next to the original.
                raise ConflictError(
                    "Your recording has already been turned into text. Correct the details below, record again, "
                    "or switch to typing your answer.",
                    code="transcript_exists",
                )
            draft.answer_text = typed
            reset_reading(draft)  # what they typed is the source, and it changed
    if body.statements is not None or body.skills is not None:
        details = copy.deepcopy(draft.details or {})
        if body.statements is not None:
            _apply(details, body.statements)
        if body.skills is not None:
            details["skills"] = list(dict.fromkeys(skill for skill in body.skills if skill))
        draft.details = details
        settle(draft)
    if body.contact is not None:
        careers._check_availability(job, body.contact.availability) if body.contact.availability else None
        draft.contact = {
            "phone": body.contact.phone,
            "phone_consent": bool(body.contact.phone and body.contact.phone_consent),
            "linkedin_url": body.contact.linkedin_url,
            "availability": [day.value for day in body.contact.availability],
        }
    draft.revision += 1
    draft.expires_at = utcnow() + timedelta(days=settings.draft_retention_days)
    await session.commit()
    await session.refresh(draft)
    return view(draft, job, await media_of(session, draft), router)


async def answer_question(
    session: AsyncSession,
    router: ModelRouter,
    candidate: Candidate,
    draft_id: uuid.UUID,
    question_id: str,
    choice: str,
    answer: str | None,
) -> DraftOut:
    """Their reply to the current follow-up question: an answer, a skip, or that they don't know or can't share
    it. A reply to any other question changes nothing, so a double click or a stale tab is harmless."""
    draft = await own(session, candidate, draft_id)
    if choice == "answer" and not (answer or "").strip():
        raise UnprocessableError("Write your answer, or skip the question.", code="answer_required")
    details = copy.deepcopy(draft.details or {})
    questions = copy.deepcopy(draft.clarifications or [])
    if clarify.respond(details, questions, question_id, choice, answer) is not None:
        draft.details = details
        draft.clarifications = questions
        draft.revision += 1
        await session.commit()
        await session.refresh(draft)
    return view(draft, await _job(session, draft.job_id), await media_of(session, draft), router)
