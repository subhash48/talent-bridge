"""One recording per question: announced with its kind, type, size and length, sent in parts (services/intake/media.py
does the parts and the checks), completed, played back to the candidate alone, or deleted to record again.

A video answer is two files from one take: the picture with sound, and the sound alone (what is turned into text).
Announcing a new picture replaces the question's earlier take, both files; announcing new sound replaces only the
earlier sound (the picture of the same take was announced just before it). Recording again also drops what was read
from the earlier take and the candidate's own wording of it: they are answering again.

No prerecorded file can come in this way: the page only sends what it recorded itself, and every file is checked
from its first bytes, its size and its real length, which can't be over the answer's limit.
"""

import copy
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import ConflictError, NotFoundError, UnprocessableError
from app.integrations.media_storage import MediaStorage
from app.models import ApplicationDraft, ApplicationMedia, Candidate
from app.models.base import utcnow
from app.schemas.intake import MediaCreate
from app.services.intake import media, media_check
from app.services.video_apply import flow


def question_of(details: dict[str, Any], media_id: uuid.UUID) -> str | None:
    wanted = str(media_id)
    for question_id, answer in (details.get("answers") or {}).items():
        if wanted in ((answer.get("media") or {}).get("video"), (answer.get("media") or {}).get("audio")):
            return question_id
    return None


def reset(answer: dict[str, Any]) -> None:
    """A new take: nothing read from the last one, and nothing they wrote about it, carries over."""
    answer["transcript"] = None
    answer["extracted"] = None
    answer["edited"] = None
    attempt = int((answer.get("processing") or {}).get("attempt") or 0)
    answer["processing"] = {"status": "idle", "code": None, "attempt": attempt, "tries": 0, "started_at": None}


async def _erase(session: AsyncSession, storage: MediaStorage, media_id: str | None, reason: str) -> None:
    if not media_id:
        return
    row = await session.get(ApplicationMedia, uuid.UUID(media_id))
    if row is not None:
        await media.erase(session, storage, row, reason)


async def create(
    session: AsyncSession,
    storage: MediaStorage | None,
    candidate: Candidate,
    draft_id: uuid.UUID,
    question_id: str,
    body: MediaCreate,
) -> ApplicationMedia:
    storage = media.store(storage)
    draft = await flow.own(session, candidate, draft_id)
    if draft.method == "text" or (body.kind == "video" and draft.method != "video"):
        raise ConflictError("This application isn't set to be recorded that way.", code="method_mismatch")
    if draft.recording_consent_at is None:
        raise UnprocessableError("Agree to be recorded before you record.", code="recording_consent_required")
    if media_check.base_type(body.content_type) not in media_check.allowed_types(body.kind):
        raise media.InvalidMedia(
            "This browser records in a format we can't take. Try a current version of Chrome, Edge, Firefox or Safari.",
            code="unsupported_media",
        )
    megabytes = settings.media_max_video_mb if body.kind == "video" else settings.media_max_audio_mb
    if body.bytes > megabytes * 1024 * 1024:
        raise media.InvalidMedia(f"That recording is too large (the limit is {megabytes} MB).", code="media_too_large")
    seconds = flow.answer_seconds(draft)
    if body.duration_ms > seconds * 1000 + media.DURATION_SLACK_MS:
        raise media.InvalidMedia(
            f"That answer is too long (the limit is {media.limit_words(seconds)}).", code="media_too_long"
        )
    if body.duration_ms < media.MIN_MS:
        raise media.InvalidMedia("That recording is too short to use. Record again.", code="media_too_short")

    draft = await flow.locked(session, draft.id)
    details = copy.deepcopy(draft.details or {})
    answer = flow.answer_of(details, question_id)
    recorded = answer.setdefault("media", {"video": None, "audio": None})
    if body.kind == "video":
        await _erase(session, storage, recorded.get("video"), "retake")
        await _erase(session, storage, recorded.get("audio"), "retake")
        recorded["audio"] = None
        reset(answer)
    else:
        await _erase(session, storage, recorded.get("audio"), "retake")
        reset(answer)
    row = ApplicationMedia(
        id=uuid.uuid4(),
        candidate_id=candidate.id,
        draft_id=draft.id,
        kind=body.kind,
        status="uploading",
        content_type=media_check.base_type(body.content_type),
        declared_bytes=body.bytes,
        declared_ms=body.duration_ms,
        expires_at=utcnow() + timedelta(hours=settings.orphan_upload_hours),
    )
    row.storage_key = f"{candidate.id}/{row.id}"
    session.add(row)
    recorded[body.kind] = str(row.id)
    answer["duration_ms"] = body.duration_ms
    draft.details = details
    await session.commit()
    await session.refresh(row)
    return row


async def complete(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, draft_id: uuid.UUID, media_id: uuid.UUID
) -> tuple[ApplicationMedia, str | None]:
    """The whole file, checked against the answer's own limit. Returns it and the question it answers."""
    draft = await flow.own(session, candidate, draft_id)
    done = await media.complete(
        session, storage, candidate, draft_id, media_id, max_seconds=flow.answer_seconds(draft), questions=True
    )
    draft = await flow.locked(session, draft_id)
    details = copy.deepcopy(draft.details or {})
    question_id = question_of(details, media_id)
    if question_id is not None and done.kind == "audio" and done.duration_ms is not None:
        details["answers"][question_id]["duration_ms"] = done.duration_ms
        draft.details = details
    await session.commit()
    await session.refresh(done)
    return done, question_id


async def remove_answer(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, draft_id: uuid.UUID, question_id: str
) -> ApplicationDraft:
    """Delete a question's recording (both files) and what was read from it, to record it again."""
    storage = media.store(storage)
    await flow.own(session, candidate, draft_id)
    draft = await flow.locked(session, draft_id)
    details = copy.deepcopy(draft.details or {})
    answer = flow.answer_of(details, question_id)
    recorded = answer.get("media") or {}
    await _erase(session, storage, recorded.get("video"), "candidate")
    await _erase(session, storage, recorded.get("audio"), "candidate")
    details["answers"][question_id] = flow.empty_answer(int((answer.get("processing") or {}).get("attempt") or 0))
    draft.details = details
    draft.revision += 1
    await session.commit()
    await session.refresh(draft)
    return draft


async def playback(
    session: AsyncSession,
    storage: MediaStorage | None,
    candidate: Candidate,
    draft: ApplicationDraft,
    media_id: uuid.UUID,
) -> tuple[ApplicationMedia, MediaStorage]:
    """A ready recording of this draft, to its own candidate: a guest's token never opens another draft's."""
    row = await session.get(ApplicationMedia, media_id)
    if row is None or row.candidate_id != candidate.id or row.draft_id != draft.id or row.status != "ready":
        raise NotFoundError("We couldn't find that recording.", code="media_not_found")
    return row, media.store(storage)
