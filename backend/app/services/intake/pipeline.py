"""Reading an answer: a recording turned into text, typed details read out of the text, and the follow-up
questions planned. It runs after the request that asked for it has answered, and the draft says how far it has got
(processing_status), so a refresh reads it back and a second click never starts the same work twice.

    idle -> transcribing -> extracting -> ready
                 \\             \\-> needs_input   the candidate carries on by hand (processing_code says why)
                  \\-> needs_input
    any step -> failed                             our fault; nothing lost; trying again is safe

The work is claimed with one conditional UPDATE: only the request that moves the draft out of a resting state runs
it, and each claim is a new attempt with its own idempotency keys, so a model is asked at most once per attempt
(services/ai/router/contract.py). A claim nobody finished (the API restarted mid-way) can be taken over after
STALE_AFTER.

A model is asked for exactly two things here, text from sound and typed details from text, and neither answer is
trusted: details are kept only where the candidate's own words carry them (extraction.check). When no model is
available the candidate types their answer or fills the details in themselves. Nothing is ever made up for them.

Hirvello pays for this, never the candidate (billing/catalog.py, payer "platform"), so it is rate limited per
candidate and capped per draft.
"""

import copy
import hashlib
import logging
import uuid
from typing import Any

from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import ConflictError
from app.core.rate_limit import RateLimiter
from app.integrations.media_storage import MediaStorage, MediaStorageError
from app.models import ApplicationDraft, Candidate, Job
from app.models.base import utcnow
from app.services.ai import structured
from app.services.ai.router import (
    INVALID_OUTPUT,
    PROVIDER_FAILED,
    ModelRouter,
    RouteContext,
    Task,
)
from app.services.intake import clarify, drafts, extraction, media, statements
from app.services.intake.extraction import Extracted

logger = logging.getLogger(__name__)

STALE_AFTER = drafts.READING_FOR
MAX_ATTEMPTS = 8  # per draft: after that the candidate finishes by hand
process_limiter = RateLimiter(
    20, 3600, "You've asked us to read a lot of answers this hour. Please wait a little.", code="too_many_requests"
)
TRANSCRIPT_LIMIT = 12_000


def _failed(code: str | None) -> bool:
    return code in (PROVIDER_FAILED, INVALID_OUTPUT)


async def claim(
    session: AsyncSession, candidate: Candidate, draft_id: uuid.UUID
) -> tuple[ApplicationDraft, int | None]:
    """Take the next piece of work on the candidate's draft, if there is one and nobody else has it. Returns the
    draft and the attempt to run, or None when there is nothing to start (already running, or nothing to read)."""
    draft = await drafts.own(session, candidate, draft_id)
    if draft.processing_consent_at is None:
        raise ConflictError("Agree to how your answer is used first.", code="processing_consent_required")
    now = utcnow()
    running = draft.processing_status in drafts.ACTIVE
    if running and draft.processing_started_at and now - draft.processing_started_at < STALE_AFTER:
        return draft, None
    source = drafts.source_text(draft)
    audio = await media.ready(session, draft, "audio") if draft.method in ("video", "voice") else None
    if audio is not None and not source:
        step = "transcribing"
    elif len(source.strip()) >= drafts.MIN_ANSWER:
        read = (draft.details or {}).get("read") or {}
        if read.get("of") == _digest(source) and draft.processing_status == "ready":
            return draft, None  # this answer has been read already
        step = "extracting"
    else:
        return draft, None
    if draft.processing_attempt >= MAX_ATTEMPTS:
        draft.processing_status = "needs_input"
        draft.processing_code = "too_many_attempts"
        await session.commit()
        return draft, None
    process_limiter.check(str(candidate.id))
    attempt = draft.processing_attempt + 1
    claimed = await session.execute(
        update(ApplicationDraft)
        .where(
            ApplicationDraft.id == draft.id,
            ApplicationDraft.status == "open",
            ApplicationDraft.processing_attempt == draft.processing_attempt,
            or_(
                ApplicationDraft.processing_status.not_in(drafts.ACTIVE),
                ApplicationDraft.processing_started_at < now - STALE_AFTER,
            ),
        )
        .values(
            processing_status=step,
            processing_code=None,
            processing_attempt=attempt,
            processing_started_at=now,
            updated_at=now,
        )
    )
    await session.commit()
    await session.refresh(draft)
    if claimed.rowcount != 1:  # type: ignore[attr-defined]
        return draft, None  # another request got there first
    return draft, attempt


def _digest(source: str) -> str:
    return hashlib.sha256(source.encode()).hexdigest()


async def _rest(session: AsyncSession, draft: ApplicationDraft, status: str, code: str | None) -> None:
    draft.processing_status = status
    draft.processing_code = code
    await session.commit()


async def run(
    factory: async_sessionmaker[AsyncSession],
    router: ModelRouter,
    storage: MediaStorage | None,
    draft_id: uuid.UUID,
    attempt: int,
) -> None:
    """Do the claimed work, in a session of its own. Whatever happens, the draft ends in a resting state."""
    async with factory() as session:
        draft = await session.get(ApplicationDraft, draft_id)
        if (
            draft is None
            or draft.status != "open"
            or draft.processing_attempt != attempt
            or draft.processing_status not in drafts.ACTIVE
        ):
            return
        try:
            if draft.processing_status == "transcribing" and not await _transcribe(session, router, storage, draft):
                return
            await _extract(session, router, draft)
        except Exception as error:  # noqa: BLE001  (whatever it was, the draft must not be left "working")
            # Only the kind of error: its text could carry what the candidate said.
            logger.error(
                "intake.processing_failed draft=%s attempt=%s error=%s", draft_id, attempt, type(error).__name__
            )
            await session.rollback()
            draft = await session.get(ApplicationDraft, draft_id)
            if draft is not None and draft.processing_attempt == attempt:
                await _rest(session, draft, "failed", "processing_error")


def _context(
    draft: ApplicationDraft, job: Job, candidate: Candidate, task: Task, feature: str, step: str
) -> RouteContext:
    return RouteContext(
        task=task,
        feature=feature,
        idempotency_key=f"draft:{draft.id}:{step}:{draft.processing_attempt}",
        user_id=candidate.user_id,
        company_id=job.company_id,
        subject=f"application_draft:{draft.id}",
        candidate_data=True,
    )


async def _transcribe(
    session: AsyncSession, router: ModelRouter, storage: MediaStorage | None, draft: ApplicationDraft
) -> bool:
    """The recording's sound to text with timestamps. False: the draft is resting and waits for the candidate."""
    audio = await media.ready(session, draft, "audio")
    if audio is None or storage is None:
        await _rest(session, draft, "needs_input", "recording_missing")
        return False
    try:
        sound = await storage.read(audio.storage_key)
    except MediaStorageError:
        await _rest(session, draft, "needs_input", "recording_missing")
        return False
    job = await session.get(Job, draft.job_id)
    candidate = await session.get(Candidate, draft.candidate_id)
    assert job is not None and candidate is not None
    routed = await router.transcribe(
        session,
        _context(draft, job, candidate, Task.TRANSCRIPTION, "application.transcription", "transcribe"),
        audio=sound,
        content_type=audio.content_type,
        duration_ms=audio.duration_ms,
    )
    await session.refresh(draft)
    await session.refresh(audio)
    if draft.status != "open" or audio.status != "ready" or draft.transcript:
        # They recorded again, deleted it or submitted while this ran: this text is of something that is gone.
        await _rest(session, draft, "idle", None)
        return False
    if not routed.ok or routed.value is None:
        logger.info("intake.transcription_unavailable draft=%s code=%s", draft.id, routed.code)
        await _rest(
            session,
            draft,
            "needs_input",
            "transcription_failed" if _failed(routed.code) else "transcription_unavailable",
        )
        return False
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
    # The text is rebuilt from the segments, so a place in it always maps to a time in the recording.
    text = " ".join(str(segment["text"]) for segment in segments)[:TRANSCRIPT_LIMIT]
    if not text.strip():
        await _rest(session, draft, "needs_input", "no_speech")
        return False
    draft.transcript = {
        "text": text,
        "segments": segments,
        "duration_ms": routed.value.duration_ms or audio.duration_ms,
        "language": routed.value.language,
        "source": routed.source,
        "provider": routed.provider,
        "model": routed.model,
        "media_id": str(audio.id),
    }
    draft.processing_status = "extracting"
    await session.commit()
    logger.info(
        "intake.transcribed draft=%s source=%s provider=%s segments=%s",
        draft.id,
        routed.source,
        routed.provider,
        len(segments),
    )
    return True


async def _extract(session: AsyncSession, router: ModelRouter, draft: ApplicationDraft) -> None:
    """Typed details from the answer, each kept only where the answer carries it, then the follow-up questions."""
    source = drafts.source_text(draft)
    if len(source.strip()) < drafts.MIN_ANSWER:
        await _rest(session, draft, "idle", None)
        return
    job = await session.get(Job, draft.job_id)
    candidate = await session.get(Candidate, draft.candidate_id)
    assert job is not None and candidate is not None

    def check(proposed: Extracted) -> Extracted:
        kept = extraction.check(source, proposed)
        if proposed.statements and not kept.statements:
            raise structured.Rejected("None of the proposed examples is in the answer.", unsupported=kept.unsupported)
        return proposed

    routed = await router.structured(
        session,
        _context(draft, job, candidate, Task.STRUCTURED_EXTRACTION, "application.extraction", "extract"),
        system=extraction.SYSTEM,
        prompt=extraction.prompt(source, job.title),
        schema=Extracted,
        check=check,
        max_output_tokens=2000,
    )
    if not routed.ok or routed.value is None:
        logger.info("intake.extraction_unavailable draft=%s code=%s", draft.id, routed.code)
        await _rest(
            session, draft, "needs_input", "extraction_failed" if _failed(routed.code) else "extraction_unavailable"
        )
        return
    await session.refresh(draft)
    if draft.status != "open" or drafts.source_text(draft) != source:
        await _rest(session, draft, "idle", None)  # the answer changed while it was being read: read the new one
        return
    kept = extraction.check(source, routed.value)
    details = copy.deepcopy(draft.details or {})
    others = _once(
        kept.statements, [item for item in details.get("statements", []) if item.get("origin") != "extracted"]
    )
    details["statements"] = [*kept.statements, *others]
    details["skills"] = list(dict.fromkeys([*kept.skills, *(str(skill) for skill in details.get("skills", []))]))[
        : statements.MAX_SKILLS
    ]
    details["read"] = {
        "source": routed.source,
        "provider": routed.provider,
        "model": routed.model,
        "unsupported": kept.unsupported,
        "of": _digest(source),
    }
    questions = clarify.plan(details, await drafts.criteria_for(session, job.id))
    if questions and router.available(Task.CLARIFICATION):
        worded = await router.structured(
            session,
            _context(draft, job, candidate, Task.CLARIFICATION, "application.clarification", "clarify"),
            system=clarify.SYSTEM,
            prompt=clarify.wording_prompt(details, questions),
            schema=clarify.Worded,
            max_output_tokens=400,
        )
        if worded.ok and worded.value is not None:
            clarify.reword(questions, worded.value)  # only wording that passes the rules; else the plain question
    draft.details = details
    draft.clarifications = questions
    draft.processing_status = "ready"
    draft.processing_code = None
    await session.commit()
    logger.info(
        "intake.extracted draft=%s source=%s examples=%s dropped=%s questions=%s",
        draft.id, routed.source, len(kept.statements), kept.unsupported, len(questions),
    )  # fmt: skip


def _once(read: list[dict[str, Any]], others: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A piece of work the answer describes and the candidate's career profile already holds is one example, not
    two: the one read from this answer stays, with what they confirmed before filled in where the answer says
    nothing. A profile example they have already put something of their own into here is left as it is. Returns
    the others that remain."""
    remaining = []
    for item in others:
        if item.get("origin") != "profile":
            remaining.append(item)
            continue
        same = next((one for one in read if statements.same_work(one, item)), None)
        if same is None or statements.touched(item):
            remaining.append(item)
        else:
            statements.fill_from_profile(same, item)
    return remaining


async def select_stale(session: AsyncSession) -> list[uuid.UUID]:
    """Drafts left "working" by a process that stopped: for the retention job to put back to rest."""
    return list(
        await session.scalars(
            select(ApplicationDraft.id).where(
                ApplicationDraft.processing_status.in_(drafts.ACTIVE),
                ApplicationDraft.processing_started_at < utcnow() - STALE_AFTER,
            )
        )
    )
