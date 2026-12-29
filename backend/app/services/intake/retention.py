"""Keeping an application's recording and what was read from it only as long as they are needed. An operator runs
this on a scheduler (python -m app.db.media sweep); nothing here runs on its own.

What goes, and when (each period is a setting, core/config.py):

    uploads never finished          after ORPHAN_UPLOAD_HOURS, with their parts
    objects with no record          at once: something in the store that no live record names (unless that is
                                    most of the store: see stray_objects)
    applications never submitted    after DRAFT_RETENTION_DAYS without a change, with their recordings
    recordings                      MEDIA_RETENTION_DAYS after the application was submitted
    what was submitted              SUBMISSION_RETENTION_DAYS after: the frozen answer and the excerpts taken from it
    approvals to open a recording   on their date

A retention hold (a legal reason to keep something, set by an operator with a reason) stops the deletion of a
recording or a submission until it is released. A held recording still can't be opened by anybody: holding is
about keeping, never about access.

Every deletion is recorded in the audit trail, by "system", with what kind of thing went and why, and never with
any of its content.
"""

import logging
import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.integrations.media_storage import MediaStorage
from app.models import (
    Application,
    ApplicationDraft,
    ApplicationEvidence,
    ApplicationMedia,
    ApplicationSubmission,
    Job,
    ScreeningRun,
)
from app.models.base import utcnow
from app.services import audit
from app.services.evidence import support
from app.services.intake import access, drafts, media, pipeline, submit

logger = logging.getLogger(__name__)

# More strays than this, when they are also most of the store, are left alone (stray_objects).
STRAYS_AT_ONCE = 10

# The kinds of evidence that are the candidate's own words from a guided application.
SUBMITTED_SOURCES = ("transcript", "typed_answer", "clarification", "candidate_entry", "application_answer")


def _everywhere(statement: Any) -> Any:
    """This runs for every workspace at once, outside any one of them."""
    return statement.execution_options(all_workspaces=True)


async def rest_stale(session: AsyncSession) -> int:
    """Answers left "being read" by a process that stopped go back to rest, so the candidate can try again."""
    rested = 0
    for draft_id in await pipeline.select_stale(session):
        draft = await session.get(ApplicationDraft, draft_id)
        if draft is not None and draft.processing_status in drafts.ACTIVE:
            draft.processing_status = "failed"
            draft.processing_code = "processing_error"
            rested += 1
    await session.commit()
    return rested


async def orphan_uploads(session: AsyncSession, storage: MediaStorage) -> int:
    """Uploads that were started and never finished."""
    removed = 0
    rows = await session.scalars(
        _everywhere(
            select(ApplicationMedia).where(
                ApplicationMedia.status == "uploading",
                ApplicationMedia.updated_at < utcnow() - timedelta(hours=settings.orphan_upload_hours),
            )
        )
    )
    for row in rows:
        await media.erase(session, storage, row, "orphan_upload")
        removed += 1
    await session.commit()
    return removed


async def stray_objects(session: AsyncSession, storage: MediaStorage, *, force: bool = False) -> tuple[int, int]:
    """Anything in the store that no live record names: the recordings of an account that was deleted, or a file
    whose record was removed. The record is what gives a recording an owner, so without one it goes.

    Returns (removed, left alone). When most of the store has no record here, a store paired with the wrong
    database is a likelier story than that many deleted accounts, and deleting can't be undone: nothing is
    removed then, unless an operator who has checked the pairing says so (force)."""
    live = set(
        await session.scalars(
            _everywhere(select(ApplicationMedia.storage_key).where(ApplicationMedia.status.in_(("uploading", "ready"))))
        )
    )
    largest = max(settings.media_max_video_mb, settings.media_max_audio_mb) * 1024 * 1024
    parts = -(-largest // drafts.PART_BYTES) + 1
    keys = await storage.keys()
    strays = [key for key in keys if key not in live]
    if not force and len(strays) > STRAYS_AT_ONCE and len(strays) * 2 > len(keys):
        logger.warning(
            "retention.strays_left count=%s of=%s: is this the store's own database?", len(strays), len(keys)
        )
        return 0, len(strays)
    for key in strays:
        await storage.delete(key, parts)
    if strays:
        logger.info("retention.stray_objects removed=%s", len(strays))
    return len(strays), 0


async def expired_drafts(session: AsyncSession, storage: MediaStorage) -> int:
    """Applications that were started and left: the draft and everything recorded for it."""
    removed = 0
    rows = list(
        await session.scalars(
            select(ApplicationDraft).where(ApplicationDraft.status == "open", ApplicationDraft.expires_at <= utcnow())
        )
    )
    for draft in rows:
        for item in await drafts.media_of(session, draft):
            if item.status in ("uploading", "ready") and not item.retention_hold:
                await media.erase(session, storage, item, "draft_expired")
        await session.delete(draft)
        removed += 1
    await session.commit()
    if removed:
        logger.info("retention.drafts removed=%s", removed)
    return removed


async def expired_recordings(session: AsyncSession, storage: MediaStorage) -> tuple[int, int]:
    """Recordings past their date. Returns (deleted, kept by a hold)."""
    deleted = held = 0
    rows = list(
        await session.scalars(
            _everywhere(
                select(ApplicationMedia).where(
                    ApplicationMedia.status == "ready", ApplicationMedia.expires_at <= utcnow()
                )
            )
        )
    )
    seen: set[uuid.UUID] = set()
    for row in rows:
        if row.application_id is None:  # recorded for an application that hasn't been submitted
            draft = await session.get(ApplicationDraft, row.draft_id) if row.draft_id else None
            if draft is not None and draft.status == "open" and draft.expires_at > utcnow():
                continue  # still being made: it goes with its draft (expired_drafts), never before it
            if row.retention_hold:
                held += 1
            else:
                await media.erase(session, storage, row, "retention")
                deleted += 1
            continue
        if row.application_id in seen:
            continue
        seen.add(row.application_id)
        application = await session.get(Application, row.application_id, execution_options={"all_workspaces": True})
        if application is None:
            continue
        gone, kept = await submit.erase_recordings(session, storage, application, "retention", "system")
        deleted += gone
        held += kept
    await session.commit()
    return deleted, held


def _without_submission(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A screening run's results without the passages quoted from the candidate's guided application. What the run
    concluded stays; the words it quoted go."""
    cleaned = []
    for item in results:
        evidence = [entry for entry in item.get("evidence", []) if entry.get("section") != support.GUIDED_SECTION]
        changed = len(evidence) != len(item.get("evidence", []))
        cleaned.append(
            {**item, "evidence": evidence, **({"strongest_context": None, "explanation": REDACTED} if changed else {})}
        )
    return cleaned


REDACTED = "The passages this rested on were removed when the application's retention period ended."


async def redact(session: AsyncSession, row: ApplicationSubmission, reason: str) -> None:
    """Empty one submission: the frozen answer, and every excerpt of it kept as evidence or quoted in a screening
    run. What stays says only that there was a submission, how it was made and when."""
    snapshot = row.snapshot or {}
    row.snapshot = {
        "schema": snapshot.get("schema", submit.SNAPSHOT_SCHEMA),
        "redacted": True,
        "method": snapshot.get("method"),
        "job": snapshot.get("job"),
    }
    row.redacted_at = utcnow()
    await session.execute(
        _everywhere(
            delete(ApplicationEvidence).where(
                ApplicationEvidence.application_id == row.application_id,
                ApplicationEvidence.source_type.in_(SUBMITTED_SOURCES),
            )
        )
    )
    runs = await session.scalars(
        _everywhere(select(ScreeningRun).where(ScreeningRun.application_id == row.application_id))
    )
    for run in runs:
        run.results = _without_submission(run.results or [])
    if row.draft_id is not None:
        draft = await session.get(ApplicationDraft, row.draft_id)
        if draft is not None:  # the record that an application was made this way stays; what was said goes
            draft.answer_text = None
            draft.transcript = None
            draft.details = {}
            draft.clarifications = []
            draft.contact = {}
    application = await session.get(Application, row.application_id, execution_options={"all_workspaces": True})
    job = (
        await session.get(Job, application.job_id, execution_options={"all_workspaces": True}) if application else None
    )
    await audit.record(
        session,
        "application.submission_redacted",
        actor=None,
        actor_role="system",
        entity_type="application_submission",
        entity_id=row.id,
        company_id=job.company_id if job else None,
        job_id=application.job_id if application else None,
        application_id=row.application_id,
        details={"why": reason, "version": row.version},
    )


async def expired_submissions(session: AsyncSession) -> tuple[int, int]:
    """Submissions past SUBMISSION_RETENTION_DAYS. Returns (emptied, kept by a hold)."""
    emptied = held = 0
    rows = list(
        await session.scalars(
            _everywhere(
                select(ApplicationSubmission).where(
                    ApplicationSubmission.redacted_at.is_(None),
                    ApplicationSubmission.submitted_at <= utcnow() - timedelta(days=settings.submission_retention_days),
                )
            )
        )
    )
    for row in rows:
        if row.retention_hold:
            held += 1
            continue
        await redact(session, row, "retention")
        emptied += 1
    await session.commit()
    return emptied, held


async def sweep(session: AsyncSession, storage: MediaStorage | None, *, all_strays: bool = False) -> dict[str, int]:
    """Everything above, once. Safe to run as often as you like: each part only touches what is past its date."""
    done = {"stale_readings": await rest_stale(session), "approvals_expired": await access.expire(session)}
    emptied, submissions_held = await expired_submissions(session)
    done |= {"submissions_emptied": emptied, "submissions_held": submissions_held}
    if storage is None:
        logger.warning("retention.no_store: recordings can't be swept without a recording store")
        return done
    done["uploads_abandoned"] = await orphan_uploads(session, storage)
    done["drafts_expired"] = await expired_drafts(session, storage)
    deleted, held = await expired_recordings(session, storage)
    done |= {"recordings_deleted": deleted, "recordings_held": held}
    removed, left = await stray_objects(session, storage, force=all_strays)
    done["stray_objects"] = removed
    if left:
        done["stray_objects_left"] = left
    return done


async def hold(session: AsyncSession, application_id: uuid.UUID, reason: str | None) -> int:
    """Set (with a reason) or release (reason None) a retention hold on an application's recordings and
    submissions. Returns how many records changed. An operator's action, recorded in the audit trail."""
    application = await session.get(Application, application_id, execution_options={"all_workspaces": True})
    if application is None:
        return 0
    on = reason is not None
    changed = 0
    recordings = await session.scalars(
        _everywhere(select(ApplicationMedia).where(ApplicationMedia.application_id == application.id))
    )
    submissions = await session.scalars(
        _everywhere(select(ApplicationSubmission).where(ApplicationSubmission.application_id == application.id))
    )
    for row in [*recordings, *submissions]:
        if row.retention_hold != on or (on and row.hold_reason != reason):
            row.retention_hold = on
            row.hold_reason = reason
            changed += 1
    if not changed:
        return 0  # already as asked: nothing to do, and nothing to record
    job = await session.get(Job, application.job_id, execution_options={"all_workspaces": True})
    await audit.record(
        session,
        "media.hold_set" if on else "media.hold_released",
        actor=None,
        actor_role="system",
        entity_type="application",
        entity_id=application.id,
        company_id=job.company_id if job else None,
        job_id=application.job_id,
        application_id=application.id,
        details={"records": changed},
    )
    await session.commit()
    return changed
