"""A candidate's recording, from the first part of its upload to its deletion.

The browser records, then sends the file in fixed-size parts, in order. Each part is its own request, so a dropped
connection costs one part: the page asks how many have arrived and carries on from there, and sending a part again
replaces it. The first part's bytes decide what the file is (never its name or declared type); the assembled file's
size must be what was declared, and its length is read from the file itself where the container states it.

A recording is stored under a key no browser ever sees and is read back only by two routes: the candidate's own,
here, and a hiring team's, which services/intake/access.py decides on every request.
"""

import hashlib
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.errors import AppError, ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableError
from app.core.rate_limit import RateLimiter
from app.integrations.media_storage import MediaStorage, MediaStorageError
from app.models import ApplicationDraft, ApplicationMedia, Candidate
from app.models.base import utcnow
from app.schemas.intake import MediaCreate
from app.services.intake import drafts, media_check

logger = logging.getLogger(__name__)

# Someone re-recording is normal; this many new uploads in an hour is a script.
upload_limiter = RateLimiter(
    30, 3600, "You've started a lot of uploads this hour. Please wait a little and try again.", code="too_many_uploads"
)
DURATION_SLACK_MS = 1500  # a recorder stops a moment after the timer does
MIN_MS = 1000
NO_STORE = "Recordings can't be kept right now. Type your answer instead."


class InvalidMedia(UnprocessableError):
    code = "invalid_media"


class RetentionHold(AppError):
    status_code = 409
    code = "retention_hold"


class RangeNotSatisfiable(AppError):
    status_code = 416
    code = "range_not_satisfiable"


RANGE = re.compile(r"bytes=(\d*)-(\d*)")
# The most one ranged answer carries. A player asks for the next range itself; the page that plays a recording
# asks for it range by range, so the API never holds a whole recording for one request.
RANGE_BYTES = 4 * 1024 * 1024
# A recording is never stored by a browser or a proxy, never sniffed into another type, and never offered as a
# download with a name.
PRIVATE_HEADERS = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store, private",
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
}


@dataclass(frozen=True)
class Served:
    """Part of a recording, ready to send: 200 with all of it, or 206 with the range asked for."""

    status: int
    headers: dict[str, str]
    body: bytes
    start: int
    content_type: str


async def serve(storage: MediaStorage, media: ApplicationMedia, range_header: str | None) -> Served:
    """The bytes of a recording the caller has already been allowed to have. Without a Range header, all of it;
    with one ("bytes=a-b", "bytes=a-" or "bytes=-n"), that range, at most RANGE_BYTES of it."""
    size = media.size_bytes or 0
    start, end, status = 0, size, 200
    headers = dict(PRIVATE_HEADERS)
    if range_header:
        asked = RANGE.fullmatch(range_header.strip())
        if asked is None or not (asked[1] or asked[2]):
            raise RangeNotSatisfiable("That isn't a range of this recording.")
        if asked[1]:
            start = int(asked[1])
            end = min(size, int(asked[2]) + 1) if asked[2] else size
        else:
            start = max(0, size - int(asked[2]))
        if start >= size or end <= start:
            raise RangeNotSatisfiable("That isn't a range of this recording.")
        end = min(end, start + RANGE_BYTES)
        status = 206
        headers["Content-Range"] = f"bytes {start}-{end - 1}/{size}"
    try:
        body = await storage.read(media.storage_key, start, end)
    except MediaStorageError as error:
        logger.warning("intake.media_not_read media=%s error=%s", media.id, error)
        raise NotFoundError("We couldn't find that recording.", code="media_not_found") from None
    return Served(status, headers, body, start, media.content_type)


def store(storage: MediaStorage | None) -> MediaStorage:
    if storage is None:
        raise ServiceUnavailableError(NO_STORE, code="media_storage_unavailable")
    return storage


def expected_parts(media: ApplicationMedia) -> int:
    return -(-media.declared_bytes // drafts.PART_BYTES)


def part_size(media: ApplicationMedia, index: int) -> int:
    return min(drafts.PART_BYTES, media.declared_bytes - index * drafts.PART_BYTES)


async def own(
    session: AsyncSession, candidate: Candidate, draft: ApplicationDraft, media_id: uuid.UUID
) -> ApplicationMedia:
    media = await session.get(ApplicationMedia, media_id)
    if media is None or media.candidate_id != candidate.id or media.draft_id != draft.id or media.status == "deleted":
        raise NotFoundError("We couldn't find that recording.", code="media_not_found")
    return media


async def erase(session: AsyncSession, storage: MediaStorage | None, media: ApplicationMedia, reason: str) -> None:
    """Remove a recording from the store and mark its record deleted. The record stays, without the recording, so
    there is always an answer to "what happened to it". Refused while a retention hold keeps it."""
    if media.status == "deleted":
        return
    if media.retention_hold:
        raise RetentionHold("This recording is being kept for a legal reason and can't be deleted yet.")
    await store(storage).delete(media.storage_key, expected_parts(media))
    media.status = "deleted"
    media.deleted_at = utcnow()
    media.deleted_reason = reason
    logger.info("intake.media_deleted media=%s kind=%s reason=%s", media.id, media.kind, reason)


async def create(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, draft_id: uuid.UUID, body: MediaCreate
) -> ApplicationMedia:
    """Announce an upload: what kind of recording, its type, size and length. Everything is checked against the
    limits before a single byte is accepted, and again against the file once it has arrived."""
    storage = store(storage)
    draft = await drafts.own(session, candidate, draft_id)
    if draft.method not in ("video", "voice") or (body.kind == "video" and draft.method != "video"):
        raise ConflictError("This application isn't set to be recorded that way.", code="method_mismatch")
    if draft.recording_consent_at is None:
        raise UnprocessableError("Agree to be recorded before you record.", code="recording_consent_required")
    if media_check.base_type(body.content_type) not in media_check.allowed_types(body.kind):
        raise InvalidMedia(
            "This browser records in a format we can't take. Try another browser, or type your answer.",
            code="unsupported_media",
        )
    megabytes = settings.media_max_video_mb if body.kind == "video" else settings.media_max_audio_mb
    if body.bytes > megabytes * 1024 * 1024:
        raise InvalidMedia(f"That recording is too large (the limit is {megabytes} MB).", code="media_too_large")
    if body.duration_ms > settings.media_max_seconds * 1000 + DURATION_SLACK_MS:
        raise InvalidMedia(
            f"That recording is too long (the limit is {settings.media_max_seconds // 60} minutes).",
            code="media_too_long",
        )
    if body.duration_ms < MIN_MS:
        raise InvalidMedia("That recording is too short to use. Record again.", code="media_too_short")

    # A new recording replaces the one before it: there is only ever one answer.
    for earlier in await drafts.media_of(session, draft):
        if earlier.kind == body.kind:
            await erase(session, storage, earlier, "retake")
    if body.kind == "audio" and draft.transcript:
        draft.transcript = None
        drafts.reset_reading(draft)
    media = ApplicationMedia(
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
    media.storage_key = f"{candidate.id}/{media.id}"
    session.add(media)
    await session.commit()
    await session.refresh(media)
    return media


async def add_part(
    session: AsyncSession,
    storage: MediaStorage | None,
    candidate: Candidate,
    draft_id: uuid.UUID,
    media_id: uuid.UUID,
    index: int,
    data: bytes,
    *,
    questions: bool = False,
) -> ApplicationMedia:
    """One part of the file. Parts arrive in order; sending one again (after a dropped connection) replaces it and
    counts nothing twice. 409 part_out_of_order names the part that is expected next. `questions`: the draft answers
    an employer's questions (services/video_apply)."""
    storage = store(storage)
    draft = await drafts.own(session, candidate, draft_id, questions=questions)
    media = await own(session, candidate, draft, media_id)
    if media.status != "uploading":
        raise ConflictError("That upload has already finished.", code="upload_closed")
    if not 0 <= index < expected_parts(media) or index > media.parts:
        raise ConflictError("That part arrived out of order.", code="part_out_of_order", details={"next": media.parts})
    if len(data) != part_size(media, index):
        raise UnprocessableError("That part isn't the size it should be.", code="part_size_mismatch")
    if index == 0:
        try:
            media_check.check_start(media.kind, media.content_type, data[:64])
        except media_check.InvalidMedia as error:
            media.status = "rejected"
            media.rejected_reason = str(error)
            await storage.delete(media.storage_key, expected_parts(media))
            await session.commit()
            raise InvalidMedia(str(error)) from None
    try:
        await storage.write_part(media.storage_key, index, data)
    except MediaStorageError as error:
        logger.warning("intake.part_not_stored media=%s part=%s error=%s", media.id, index, error)
        raise ServiceUnavailableError(
            "We couldn't save that part. It will be sent again.", code="upload_retry"
        ) from None
    # Counted only the first time a part arrives, and atomically, so two copies of one part can't count twice.
    await session.execute(
        update(ApplicationMedia)
        .where(ApplicationMedia.id == media.id, ApplicationMedia.parts == index, ApplicationMedia.status == "uploading")
        .values(parts=index + 1, received_bytes=ApplicationMedia.received_bytes + len(data), updated_at=utcnow())
    )
    await session.commit()
    await session.refresh(media)
    return media


async def _reject(session: AsyncSession, storage: MediaStorage, media: ApplicationMedia, reason: str) -> None:
    media.status = "rejected"
    media.rejected_reason = reason
    await storage.delete(media.storage_key, expected_parts(media))
    await session.commit()


def limit_words(seconds: int) -> str:
    """60 -> "60 seconds", 180 -> "3 minutes"."""
    return f"{seconds} seconds" if seconds < 120 or seconds % 60 else f"{seconds // 60} minutes"


async def complete(
    session: AsyncSession,
    storage: MediaStorage | None,
    candidate: Candidate,
    draft_id: uuid.UUID,
    media_id: uuid.UUID,
    *,
    max_seconds: int | None = None,
    questions: bool = False,
) -> ApplicationMedia:
    """Every part has arrived: join them, check the whole file, and make the recording ready. Asking again once it
    is ready changes nothing. `max_seconds`: a shorter limit than the service's (one answer to one question);
    `questions`: the draft answers an employer's questions (services/video_apply)."""
    storage = store(storage)
    limit = max_seconds or settings.media_max_seconds
    draft = await drafts.own(session, candidate, draft_id, questions=questions)
    media = await own(session, candidate, draft, media_id)
    if media.status == "ready":
        return media
    if media.status != "uploading":
        raise ConflictError("That upload was refused. Record again.", code="upload_closed")
    if media.parts != expected_parts(media):
        raise ConflictError("The upload isn't complete yet.", code="upload_incomplete", details={"next": media.parts})
    try:
        data = await storage.assemble(media.storage_key, media.parts)
    except MediaStorageError as error:
        logger.warning("intake.upload_not_assembled media=%s error=%s", media.id, error)
        raise ServiceUnavailableError(
            "We couldn't finish saving the recording. Try again.", code="upload_retry"
        ) from None
    size = len(data)
    if size != media.declared_bytes:
        await _reject(session, storage, media, "The file that arrived isn't the size that was announced.")
        raise InvalidMedia("The recording didn't arrive whole. Record again.")
    try:
        container = media_check.check_start(media.kind, media.content_type, data[:64])
    except media_check.InvalidMedia as error:
        await _reject(session, storage, media, str(error))
        raise InvalidMedia(str(error)) from None
    length = media_check.length_of(container, data)
    duration = length.milliseconds if length.milliseconds is not None else media.declared_ms
    if duration is not None and duration > limit * 1000 + DURATION_SLACK_MS:
        await _reject(session, storage, media, "The recording runs longer than the limit.")
        raise InvalidMedia(f"That recording is too long (the limit is {limit_words(limit)}).", code="media_too_long")
    media.status = "ready"
    media.size_bytes = size
    media.sha256 = hashlib.sha256(data).hexdigest()
    media.duration_ms = duration
    media.duration_source = "container" if length.milliseconds is not None else "declared"
    media.expires_at = draft.expires_at  # kept as long as the draft is; submitting sets its own date
    await session.commit()
    await session.refresh(media)
    logger.info(
        "intake.media_ready media=%s kind=%s bytes=%s ms=%s length_from=%s",
        media.id, media.kind, size, duration, media.duration_source,
    )  # fmt: skip
    return media


async def remove(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, draft_id: uuid.UUID, media_id: uuid.UUID
) -> None:
    """Cancel an upload or delete a recording before submitting. Deleting the sound takes what was read from it
    with it: the candidate is starting that answer again."""
    draft = await drafts.own(session, candidate, draft_id)
    media = await own(session, candidate, draft, media_id)
    await erase(session, storage, media, "candidate")
    if media.kind == "audio" and draft.transcript:
        draft.transcript = None
        drafts.reset_reading(draft)
    await session.commit()


async def own_recording(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, media_id: uuid.UUID
) -> tuple[ApplicationMedia, MediaStorage]:
    """A ready recording of the candidate's own, for them to play back."""
    media = await session.get(ApplicationMedia, media_id)
    if media is None or media.candidate_id != candidate.id or media.status != "ready":
        raise NotFoundError("We couldn't find that recording.", code="media_not_found")
    return media, store(storage)


async def ready(session: AsyncSession, draft: ApplicationDraft, kind: str) -> ApplicationMedia | None:
    return await session.scalar(
        select(ApplicationMedia)
        .where(ApplicationMedia.draft_id == draft.id, ApplicationMedia.kind == kind, ApplicationMedia.status == "ready")
        .order_by(ApplicationMedia.created_at.desc())
        .limit(1)
    )
