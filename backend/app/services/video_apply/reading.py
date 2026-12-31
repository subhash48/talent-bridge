"""Reading one answer: its recording turned into text with timestamps, then a structured answer read from the text,
each part kept only where the candidate's own words carry it. It runs after the request that asked for it has
answered; the answer's `processing` says how far it has got, so a refresh reads it back and a second request never
starts the same work twice.

    idle -> transcribing -> extracting -> ready
                 \\             \\-> needs_input   (processing.code says why; the candidate carries on)
                  \\-> needs_input
    any step -> failed                             our fault; nothing lost; trying again is safe

A model is asked for exactly two things, and neither answer is trusted: the structured answer must be carried by the
transcript (text.supported), its quote and every fact's quote must be in it word for word, and anything that isn't
is dropped and counted. Nothing is ever made up for the candidate: when no model is available the transcript stands
on its own and they can write the answer in their own words, marked as theirs.

Nothing here looks at the picture, or at how anyone sounds: only the words. Hirvello pays for it, never the
candidate or the employer (billing/catalog.py, payer "platform").
"""

import copy
import logging
import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import ConflictError
from app.core.rate_limit import RateLimiter
from app.integrations.media_storage import MediaStorage, MediaStorageError
from app.models import ApplicationDraft, ApplicationMedia, Candidate, Job
from app.models.base import utcnow
from app.services.ai import structured
from app.services.ai.router import INVALID_OUTPUT, PROVIDER_FAILED, ModelRouter, RouteContext, Task
from app.services.ai.untrusted import fence
from app.services.intake import text
from app.services.questions import guard
from app.services.video_apply import flow

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 6  # per recording: after that the candidate writes the answer in their own words
TRANSCRIPT_LIMIT = 12_000
MAX_FACTS = 12
limiter = RateLimiter(
    60, 3600, "You've asked us to read a lot of answers this hour. Please wait a little.", code="too_many_requests"
)

SYSTEM = structured.system_prompt(
    "You read a job applicant's spoken answer to one question from an employer, and say what it answers.",
    "- Use only what the answer says. Never add, infer, round, combine, improve or complete a fact.",
    '- "answer" is their answer to the question in one or two short sentences, in their own words as far as '
    "possible. Leave it null when the answer doesn't take up the question.",
    '- "quote" is the exact passage the answer rests on, copied character for character from the answer.',
    '- "addresses" is "yes" when the answer takes up what the question asks, "partly" when it takes up only part of '
    'it, and "no" when it doesn\'t.',
    '- "missing" lists at most three short notes on what the question asks that the answer doesn\'t say, like '
    '"Doesn\'t say which days". Notes are about the answer, never about the person.',
    '- "facts" are job-related things the answer states: skills, experience, qualifications (certificates, '
    "licences), availability, or other. Each has its exact quote. Write them as stated: they are what the person "
    "says about themselves, not checked facts.",
    "- Never judge, score, rank or describe the person, and never comment on how they speak, look or sound, their "
    "accent, emotions, or any personal characteristic.",
)
SHAPE = (
    'Return one JSON object: {"addresses": "yes" | "partly" | "no", "answer": short answer or null, "quote": exact '
    'passage or null, "missing": [short notes], "facts": [{"kind": "skill" | "experience" | "qualification" | '
    '"availability" | "other", "value": the fact as stated, "quote": exact passage}]}.'
)


class ReadFact(BaseModel):
    kind: Literal["skill", "experience", "qualification", "availability", "other"] = "other"
    value: str = Field(max_length=300)
    quote: str = Field(max_length=1000)


class AnswerRead(BaseModel):
    addresses: Literal["yes", "partly", "no"] = "no"
    answer: str | None = Field(default=None, max_length=800)
    quote: str | None = Field(default=None, max_length=1500)
    missing: list[str] = Field(default_factory=list, max_length=6)
    facts: list[ReadFact] = Field(default_factory=list, max_length=30)


def prompt(question: str, answer: str, job_title: str) -> str:
    return (
        f"The job: {fence('job title', job_title, 200)}\n\n{fence('employer question', question, 400)}\n\n"
        f"{fence('applicant answer', answer, TRANSCRIPT_LIMIT)}\n\n{SHAPE}"
    )


def _quote(quote: str | None, source: str) -> dict[str, Any] | None:
    if not quote:
        return None
    span = text.locate(quote, source)
    return {"text": span.of(source), "start": span.start, "end": span.end} if span else None


def check(source: str, read: AnswerRead) -> dict[str, Any]:
    """Keep only what the answer itself carries. Deterministic: the same proposal and answer always give the same
    result."""
    unsupported = 0
    quote = _quote(read.quote, source)
    if read.quote and quote is None:
        unsupported += 1
    answer = " ".join((read.answer or "").split())[:600] or None
    if answer and not text.supported(answer, source):
        answer = None
        unsupported += 1
    missing = []
    for note in read.missing[:3]:
        note = " ".join(note.split())[:160]
        if note and not guard.blocked(note):
            missing.append(note)
    facts: list[dict[str, Any]] = []
    seen: set[str] = set()
    for fact in read.facts:
        found = _quote(fact.quote, source)
        value = " ".join(fact.value.split())[:200]
        if (
            found is None
            or not value
            or not (text.mentions(value, source) or text.supported(value, found["text"], threshold=0.6))
        ):
            unsupported += 1
            continue
        key = value.lower()
        if key in seen or len(facts) >= MAX_FACTS:
            continue
        seen.add(key)
        facts.append({"id": f"f{len(facts) + 1}", "kind": fact.kind, "value": value, "quote": found, "removed": False})
    return {
        "answer": answer,
        "quote": quote,
        "addresses": read.addresses,
        "missing": missing,
        "facts": facts,
        "unsupported": unsupported,
    }


def _failed(code: str | None) -> bool:
    return code in (PROVIDER_FAILED, INVALID_OUTPUT)


def _step(answer: dict[str, Any], method: str | None, ready_audio: bool) -> str | None:
    if method != "text" and ready_audio and not (answer.get("transcript") or {}).get("text"):
        return "transcribing"
    if flow.source_of(answer, method).strip() and answer.get("extracted") is None:
        return "extracting"
    return None


async def claim(session: AsyncSession, candidate: Candidate, draft_id: uuid.UUID, question_id: str) -> int | None:
    """Take the next piece of work on one answer, if there is one and nobody else has it: the attempt to run, or None
    (already running, or nothing to read)."""
    draft = await flow.own(session, candidate, draft_id)
    if draft.processing_consent_at is None:
        raise ConflictError("Agree to how your answers are used first.", code="processing_consent_required")
    draft = await flow.locked(session, draft_id)
    details = copy.deepcopy(draft.details or {})
    answer = flow.answer_of(details, question_id)
    if flow.running(answer):
        await session.commit()
        return None
    audio_id = (answer.get("media") or {}).get("audio")
    audio = await session.get(ApplicationMedia, uuid.UUID(audio_id)) if audio_id else None
    step = _step(answer, draft.method, audio is not None and audio.status == "ready")
    proc = answer.get("processing") or {}
    if step is None:
        await session.commit()
        return None
    if int(proc.get("tries") or 0) >= MAX_ATTEMPTS:
        answer["processing"] = {**proc, "status": "needs_input", "code": "too_many_attempts"}
        draft.details = details
        await session.commit()
        return None
    limiter.check(str(candidate.id))
    attempt = int(proc.get("attempt") or 0) + 1
    answer["processing"] = {
        "status": step,
        "code": None,
        "attempt": attempt,
        "tries": int(proc.get("tries") or 0) + 1,
        "started_at": utcnow().isoformat(),
    }
    draft.details = details
    await session.commit()
    return attempt


async def _settle(session: AsyncSession, draft_id: uuid.UUID, question_id: str, attempt: int, **changes: Any) -> bool:
    """Write what this attempt found, if the answer is still the one it was reading. False: it moved on (recorded
    again, deleted, submitted) and nothing is written."""
    draft = await flow.locked(session, draft_id)
    details = copy.deepcopy(draft.details or {})
    answer = (details.get("answers") or {}).get(question_id)
    if draft.status != "open" or answer is None or int((answer.get("processing") or {}).get("attempt") or 0) != attempt:
        await session.commit()
        return False
    status = changes.pop("status")
    code = changes.pop("code", None)
    answer.update(changes)
    answer["processing"] = {**answer["processing"], "status": status, "code": code}
    if status not in flow.ACTIVE:
        answer["processing"]["started_at"] = None
    draft.details = details
    await session.commit()
    return True


def _context(
    draft: ApplicationDraft, job: Job, candidate: Candidate, task: Task, feature: str, step: str, key: str
) -> RouteContext:
    return RouteContext(
        task=task,
        feature=feature,
        idempotency_key=f"draft:{draft.id}:{key}:{step}",
        user_id=candidate.user_id,
        company_id=job.company_id,
        subject=f"application_draft:{draft.id}",
        candidate_data=True,
    )


async def run(
    factory: async_sessionmaker[AsyncSession],
    router: ModelRouter,
    storage: MediaStorage | None,
    draft_id: uuid.UUID,
    question_id: str,
    attempt: int,
) -> None:
    """Do the claimed work, in a session of its own. Whatever happens, the answer ends in a resting state."""
    async with factory() as session:
        try:
            draft = await session.get(ApplicationDraft, draft_id)
            answer = ((draft.details or {}).get("answers") or {}).get(question_id) if draft is not None else None
            proc = (answer or {}).get("processing") or {}
            if draft is None or draft.status != "open" or int(proc.get("attempt") or 0) != attempt:
                return
            if proc.get("status") == "transcribing":
                answer = await _transcribe(session, router, storage, draft, question_id, attempt)
                if answer is None:
                    return
            await _extract(session, router, draft_id, question_id, attempt)
        except Exception as error:  # noqa: BLE001  (whatever it was, the answer must not be left "working")
            logger.error(
                "video_apply.processing_failed draft=%s question=%s attempt=%s error=%s",
                draft_id, question_id, attempt, type(error).__name__,
            )  # fmt: skip
            await session.rollback()
            await _settle(session, draft_id, question_id, attempt, status="failed", code="processing_error")


async def _transcribe(
    session: AsyncSession,
    router: ModelRouter,
    storage: MediaStorage | None,
    draft: ApplicationDraft,
    question_id: str,
    attempt: int,
) -> dict[str, Any] | None:
    answer = (draft.details or {})["answers"][question_id]
    audio_id = (answer.get("media") or {}).get("audio")
    audio = await session.get(ApplicationMedia, uuid.UUID(audio_id)) if audio_id else None
    if audio is None or audio.status != "ready" or storage is None:
        await _settle(session, draft.id, question_id, attempt, status="needs_input", code="recording_missing")
        return None
    try:
        sound = await storage.read(audio.storage_key)
    except MediaStorageError:
        await _settle(session, draft.id, question_id, attempt, status="needs_input", code="recording_missing")
        return None
    job = await session.get(Job, draft.job_id)
    candidate = await session.get(Candidate, draft.candidate_id)
    assert job is not None and candidate is not None
    routed = await router.transcribe(
        session,
        _context(
            draft,
            job,
            candidate,
            Task.TRANSCRIPTION,
            "application.transcription",
            "transcribe",
            f"{question_id}:{audio.id}:{attempt}",
        ),
        audio=sound,
        content_type=audio.content_type,
        duration_ms=audio.duration_ms,
    )
    if not routed.ok or routed.value is None:
        logger.info(
            "video_apply.transcription_unavailable draft=%s question=%s code=%s", draft.id, question_id, routed.code
        )
        code = "transcription_failed" if _failed(routed.code) else "transcription_unavailable"
        await _settle(session, draft.id, question_id, attempt, status="needs_input", code=code)
        return None
    segments = [
        {
            "text": " ".join(segment.text.split()),
            "start_ms": int(segment.start_ms),
            "end_ms": int(segment.end_ms),
            "words": [[word.text, int(word.start_ms), int(word.end_ms)] for word in segment.words],
        }
        for segment in routed.value.segments
        if segment.text.strip()
    ]
    # Rebuilt from the segments, so a place in the text always maps to a time in the recording.
    said = " ".join(str(segment["text"]) for segment in segments)[:TRANSCRIPT_LIMIT]
    if not said.strip():
        await _settle(session, draft.id, question_id, attempt, status="needs_input", code="no_speech")
        return None
    transcript = {
        "text": said,
        "segments": segments,
        "duration_ms": routed.value.duration_ms or audio.duration_ms,
        "language": routed.value.language,
        "source": routed.source,
        "provider": routed.provider,
        "model": routed.model,
        "media_id": str(audio.id),
    }
    if not await _settle(session, draft.id, question_id, attempt, status="extracting", transcript=transcript):
        return None
    logger.info("video_apply.transcribed draft=%s question=%s segments=%s", draft.id, question_id, len(segments))
    return transcript


async def _extract(
    session: AsyncSession, router: ModelRouter, draft_id: uuid.UUID, question_id: str, attempt: int
) -> None:
    draft = await session.get(ApplicationDraft, draft_id, populate_existing=True)
    assert draft is not None
    details = draft.details or {}
    answer = details["answers"][question_id]
    source = flow.source_of(answer, draft.method)
    if not source.strip():
        await _settle(session, draft_id, question_id, attempt, status="idle")
        return
    question = next(item for item in details.get("questions") or [] if item["id"] == question_id)
    job = await session.get(Job, draft.job_id)
    candidate = await session.get(Candidate, draft.candidate_id)
    assert job is not None and candidate is not None
    routed = await router.structured(
        session,
        _context(
            draft,
            job,
            candidate,
            Task.STRUCTURED_EXTRACTION,
            "application.extraction",
            "extract",
            f"{question_id}:{attempt}",
        ),
        system=SYSTEM,
        prompt=prompt(question["prompt"], source, job.title),
        schema=AnswerRead,
        max_output_tokens=900,
    )
    if not routed.ok or routed.value is None:
        logger.info(
            "video_apply.extraction_unavailable draft=%s question=%s code=%s", draft_id, question_id, routed.code
        )
        code = "extraction_failed" if _failed(routed.code) else "extraction_unavailable"
        await _settle(session, draft_id, question_id, attempt, status="needs_input", code=code)
        return
    kept = check(source, routed.value)
    kept["read_by"] = {"source": routed.source, "provider": routed.provider, "model": routed.model}
    kept["read_at"] = utcnow().isoformat()
    # Only if the words are still the ones that were read: a written answer can change while it's read.
    fresh = await session.get(ApplicationDraft, draft_id, populate_existing=True)
    if fresh is None or flow.source_of(fresh.details["answers"][question_id], fresh.method) != source:
        await _settle(session, draft_id, question_id, attempt, status="idle")
        return
    await _settle(session, draft_id, question_id, attempt, status="ready", extracted=kept)
    logger.info(
        "video_apply.extracted draft=%s question=%s addresses=%s facts=%s dropped=%s",
        draft_id, question_id, kept["addresses"], len(kept["facts"]), kept["unsupported"],
    )  # fmt: skip


def stale(answer: dict[str, Any], now: datetime | None = None) -> bool:
    proc = answer.get("processing") or {}
    return proc.get("status") in flow.ACTIVE and not flow.running(answer, now)
