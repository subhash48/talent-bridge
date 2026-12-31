"""Submitting an application described in the candidate's own words, what they see of it afterwards, and
withdrawing it.

Submitting freezes a snapshot: the answer as given (the transcript or what they typed), the examples they included
as they left them, with where every detail came from and which ones they corrected, and the follow-up questions with
their replies. The snapshot is a version; nothing edits it later. The application itself is made by the same code
as every other application from the board (services/careers.py), so it lands in the employer's workspace exactly
like one made with a résumé, and existing pages and old clients keep working.

Submitting twice, from two tabs or by a double click, makes one application: the second request gets the first's
answer.
"""

import copy
import hashlib
import json
import logging
import uuid
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.enums import ActivityType, ApplicationStage, Weekday
from app.core.errors import ConflictError, UnprocessableError
from app.integrations.media_storage import MediaStorage
from app.models import (
    Application,
    ApplicationDraft,
    ApplicationMedia,
    ApplicationSubmission,
    Candidate,
    Job,
    MediaAccessGrant,
    User,
)
from app.models.base import utcnow
from app.schemas.intake import (
    AccessRequestOut,
    AnsweredOut,
    RecordingOut,
    SubmissionOut,
    SubmitIn,
    SubmitResult,
    SubmittedAnswerOut,
)
from app.services import audit, careers
from app.services.activity_service import record_activity
from app.services.candidate_portal_service import owned_application
from app.services.demo_resumes import read_upload
from app.services.intake import clarify, drafts, media, profile
from app.services.screening import runner

logger = logging.getLogger(__name__)

SNAPSHOT_SCHEMA = 1
KEPT = {"video": ("video", "audio"), "voice": ("audio",), "text": ()}
METHOD_WORDS = {"video": "a short recording", "voice": "a voice note", "text": "a written answer"}
CLOSED_STAGES = (ApplicationStage.HIRED, ApplicationStage.REJECTED)


@dataclass
class _Answers:
    """careers.Answers, from a draft."""

    phone: str | None = None
    phone_consent: bool = False
    linkedin_url: str | None = None
    availability: list[Weekday] = field(default_factory=list)
    experience_note: str | None = None


def digest(snapshot: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def snapshot_of(draft: ApplicationDraft, job: Job, kept: list[ApplicationMedia]) -> dict[str, Any]:
    """What is being submitted, as data that stands on its own."""
    details = draft.details or {}
    transcript = draft.transcript or {}
    text = drafts.source_text(draft)
    return {
        "schema": SNAPSHOT_SCHEMA,
        "method": draft.method,
        "job": {"id": str(job.id), "title": job.title},
        "consent": {
            "version": draft.consent_version,
            "processing_at": draft.processing_consent_at.isoformat() if draft.processing_consent_at else None,
            "recording_at": draft.recording_consent_at.isoformat() if draft.recording_consent_at else None,
        },
        "source": {
            "kind": drafts.source_kind(draft) if text else "none",
            "text": text,
            "segments": transcript.get("segments") or [],
            "duration_ms": transcript.get("duration_ms"),
            "language": transcript.get("language"),
            "read_by": {key: transcript.get(key) for key in ("source", "provider", "model")} if transcript else None,
            "media_id": transcript.get("media_id"),
        },
        "statements": [
            {key: copy.deepcopy(value) for key, value in item.items() if key != "changed"}
            for item in details.get("statements", [])
            if item.get("include", True)
        ],
        "skills": [str(skill) for skill in details.get("skills", [])],
        "clarifications": copy.deepcopy(draft.clarifications or []),
        "extraction": details.get("read") or {"source": "manual"},
        "media": [
            {
                "id": str(item.id),
                "kind": item.kind,
                "duration_ms": item.duration_ms,
                "duration_source": item.duration_source,
                "size_bytes": item.size_bytes,
                "sha256": item.sha256,
            }
            for item in kept
        ],
    }


def _result(status: str, draft: ApplicationDraft, job: Job) -> SubmitResult:
    assert draft.application_id is not None
    return SubmitResult(
        status=status,  # type: ignore[arg-type]
        application_id=draft.application_id,
        job_title=job.title,
        company=job.company.name if job.company else None,
    )


async def submit(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, draft_id: uuid.UUID, body: SubmitIn
) -> SubmitResult:
    draft = await drafts.own(session, candidate, draft_id, open_only=False)
    job = await session.get(Job, draft.job_id)
    assert job is not None
    if draft.status == "submitted" and draft.application_id:
        return _result("already_submitted", draft, job)
    await careers._lock_email(session, candidate.email)
    await session.refresh(draft)
    if draft.status == "submitted" and draft.application_id:
        return _result("already_submitted", draft, job)
    if body.revision != draft.revision:
        raise drafts.StaleDraft("This application was changed in another tab. Reload it to carry on.")
    job = await careers._job_taking_applications(session, draft.job_id)
    if not drafts.offered(job):
        raise drafts.GuidedUnavailable(drafts.NOT_OFFERED)
    if await careers._application_of(session, candidate, job) is not None:
        raise ConflictError("You've already applied for this job.", code="already_applied")
    rows = await drafts.media_of(session, draft)
    needs = drafts.missing(draft, job, rows)
    if needs:
        raise UnprocessableError(needs[0], code="application_incomplete", details={"missing": needs})
    contact = draft.contact or {}
    answers = _Answers(
        phone=contact.get("phone"),
        phone_consent=bool(contact.get("phone_consent")),
        linkedin_url=contact.get("linkedin_url"),
        availability=[Weekday(day) for day in contact.get("availability") or []],
    )
    careers._check_availability(job, answers.availability)
    resume = read_upload(body.resume) if body.resume else None  # 422 invalid_resume says what to fix

    now = utcnow()
    application = await careers._create_application(
        session, candidate, job, answers, resume, careers.APPLIED_SIGNED_IN, method=draft.method
    )
    if answers.phone and not candidate.phone:
        candidate.phone = answers.phone
    # Only what this way of answering includes goes with the application; anything else recorded is deleted.
    kept: list[ApplicationMedia] = []
    for item in rows:
        if item.status == "ready" and item.kind in KEPT[draft.method or "text"]:
            item.application_id = application.id
            item.expires_at = now + timedelta(days=settings.media_retention_days)
            kept.append(item)
        else:
            await media.erase(session, storage, item, "not_submitted")
    snapshot = snapshot_of(draft, job, kept)
    row = ApplicationSubmission(
        id=uuid.uuid4(),
        application_id=application.id,
        draft_id=draft.id,
        version=1,
        method=draft.method or "text",
        snapshot=snapshot,
        sha256=digest(snapshot),
        submitted_at=now,
    )
    session.add(row)
    draft.status = "submitted"
    draft.application_id = application.id
    draft.revision += 1
    await profile.absorb(session, candidate, snapshot["statements"], snapshot["skills"])
    await audit.record(
        session,
        "application.submitted",
        actor=None,
        actor_role="candidate",
        entity_type="application_submission",
        entity_id=row.id,
        company_id=job.company_id,
        job_id=job.id,
        application_id=application.id,
        details={
            "method": draft.method,
            "version": row.version,
            "examples": len(snapshot["statements"]),
            "source": snapshot["source"]["kind"],
            "recording": [item.kind for item in kept],
            "read_by": snapshot["extraction"].get("source"),
            "consent_version": draft.consent_version,
        },
    )
    try:
        await session.commit()
    except IntegrityError:
        # Another request made the application in the same instant (one per candidate and job).
        await session.rollback()
        draft = await drafts.own(session, candidate, draft_id, open_only=False)
        if draft.status == "submitted" and draft.application_id:
            return _result("already_submitted", draft, job)
        raise ConflictError("You've already applied for this job.", code="already_applied") from None
    logger.info(
        "intake.submitted job=%s application=%s method=%s examples=%s",
        job.id, application.id, draft.method, len(snapshot["statements"]),
    )  # fmt: skip
    # Read it against the job's approved criteria straight away, with the rules alone, so the hiring team opens
    # evidence. The application stands whether or not this works: a recruiter can run it again.
    try:
        await runner.screen_submission(session, application.id)
    except Exception as error:  # noqa: BLE001
        await session.rollback()
        logger.error("intake.screening_failed application=%s error=%s", application.id, type(error).__name__)
    return _result("submitted", draft, job)


async def latest(session: AsyncSession, application_id: uuid.UUID) -> ApplicationSubmission | None:
    return await session.scalar(
        select(ApplicationSubmission)
        .where(ApplicationSubmission.application_id == application_id)
        .order_by(ApplicationSubmission.version.desc())
        .limit(1)
    )


async def recordings(session: AsyncSession, application_id: uuid.UUID) -> list[ApplicationMedia]:
    return list(
        await session.scalars(
            select(ApplicationMedia)
            .where(ApplicationMedia.application_id == application_id)
            .order_by(ApplicationMedia.created_at)
        )
    )


def recording_out(rows: list[ApplicationMedia]) -> RecordingOut:
    live = [item for item in rows if item.status == "ready"]
    gone = [item for item in rows if item.status == "deleted"]
    playable = next((item for item in live if item.kind == "video"), None) or next(iter(live), None)
    return RecordingOut(
        exists=bool(live),
        kinds=[item.kind for item in live],  # type: ignore[misc]
        media_id=playable.id if playable else None,
        duration_ms=playable.duration_ms if playable else None,
        expires_at=min((item.expires_at for item in live if item.expires_at), default=None),
        deleted_at=max((item.deleted_at for item in gone if item.deleted_at), default=None) if not live else None,
        on_hold=any(item.retention_hold for item in live),
    )


def can_withdraw(application: Application) -> bool:
    return (
        application.withdrawn_at is None
        and application.archived_at is None
        and application.stage not in CLOSED_STAGES
        and application.external_id is None
    )


async def view(session: AsyncSession, candidate: Candidate, application_id: uuid.UUID) -> SubmissionOut:
    """What the candidate submitted, exactly as frozen, and what has happened to their recording since."""
    application = await owned_application(session, candidate, application_id)
    job = application.job
    row = await latest(session, application.id)
    rows = await recordings(session, application.id)
    grants = list(
        await session.scalars(
            select(MediaAccessGrant)
            .where(MediaAccessGrant.application_id == application.id)
            .order_by(MediaAccessGrant.requested_at.desc())
        )
    )
    askers = {item.requested_by for item in grants if item.requested_by}
    names: dict[uuid.UUID, str] = {}
    if askers:
        found = await session.execute(select(User.id, User.full_name).where(User.id.in_(askers)))
        names = dict(found.all())  # type: ignore[arg-type]
    snapshot = row.snapshot if row and not row.redacted_at else {}
    segments = (snapshot.get("source") or {}).get("segments") or []
    return SubmissionOut(
        application_id=application.id,
        job_title=job.title,
        company=job.company.name if job.company else None,
        guided=row is not None,
        version=row.version if row else None,
        method=row.method if row else None,  # type: ignore[arg-type]
        submitted_at=row.submitted_at if row else None,
        source_text=(snapshot.get("source") or {}).get("text") or None,
        statements=[drafts.statement_out(item, segments) for item in snapshot.get("statements", [])],
        skills=snapshot.get("skills", []),
        answered=[
            AnsweredOut(question=item["question"], answer=item["answer"], statement_id=item["statement_id"])
            for item in snapshot.get("clarifications", [])
            if item["status"] == clarify.ANSWERED and item.get("answer")
        ],
        recording=recording_out(rows),
        access=[
            AccessRequestOut(
                id=item.id,
                status=item.status,  # type: ignore[arg-type]
                requested_at=item.requested_at,
                requested_by=names.get(item.requested_by) if item.requested_by else None,
                company=job.company.name if job.company else None,
                reason=item.reason,
                decided_at=item.decided_at,
                expires_at=item.expires_at,
                revoked_at=item.revoked_at,
            )
            for item in grants
        ],
        withdrawn_at=application.withdrawn_at,
        can_withdraw=can_withdraw(application),
        redacted=bool(row and row.redacted_at),
        fixture="fixture"
        in (
            (snapshot.get("extraction") or {}).get("source"),
            ((snapshot.get("source") or {}).get("read_by") or {}).get("source"),
        ),
        sharing_consent_version=drafts.SHARING_CONSENT_VERSION,
        grant_days=settings.media_grant_days,
        mode="questions" if snapshot.get("mode") == "questions" else "guided",
        questions=_answers_out(snapshot),
    )


def _answers_out(snapshot: dict) -> list[SubmittedAnswerOut]:
    """The employer's questions and the candidate's answers, from a snapshot of an application made by answering
    them. Empty for every other application."""
    if snapshot.get("mode") != "questions":
        return []
    answers = snapshot.get("answers") or {}
    out = []
    for question in snapshot.get("questions") or []:
        answer = answers.get(question["id"]) or {}
        extracted = answer.get("extracted") or {}
        out.append(
            SubmittedAnswerOut(
                id=question["id"],
                prompt=question["prompt"],
                transcript=(answer.get("transcript") or {}).get("text") or None,
                answer=extracted.get("answer") or None,
                edited=(answer.get("edited") or {}).get("text") or None,
                written=answer.get("written") or None,
            )
        )
    return out


async def _close_access(session: AsyncSession, application: Application, role: str, why: str) -> int:
    """End every open request or approval for the application's recording. Returns how many ended."""
    now = utcnow()
    ended = 0
    grants = await session.scalars(
        select(MediaAccessGrant).where(
            MediaAccessGrant.application_id == application.id, MediaAccessGrant.status.in_(("requested", "approved"))
        )
    )
    for grant in grants:
        was = grant.status
        grant.status = "revoked"
        grant.revoked_at = now
        grant.revoked_by_role = role
        ended += 1
        job = await session.get(Job, application.job_id)
        await audit.record(
            session,
            "media.access_revoked",
            actor=None,
            actor_role=role,
            entity_type="media_access_grant",
            entity_id=grant.id,
            company_id=job.company_id if job else None,
            job_id=application.job_id,
            application_id=application.id,
            details={"was": was, "why": why},
        )
    return ended


async def erase_recordings(
    session: AsyncSession, storage: MediaStorage | None, application: Application, reason: str, role: str
) -> tuple[int, int]:
    """Delete an application's recordings and end access to them. Returns (deleted, kept by a retention hold): a
    held recording stays, but nobody can open it."""
    await _close_access(session, application, role, reason)
    deleted = held = 0
    for item in await recordings(session, application.id):
        if item.status != "ready":
            continue
        if item.retention_hold:
            held += 1
            continue
        await media.erase(session, storage, item, reason)
        deleted += 1
    if deleted:  # what a hold kept is recorded where the hold was set, not again at every sweep
        job = await session.get(Job, application.job_id)
        await audit.record(
            session,
            "media.deleted",
            actor=None,
            actor_role=role,
            entity_type="application",
            entity_id=application.id,
            company_id=job.company_id if job else None,
            job_id=application.job_id,
            application_id=application.id,
            details={"deleted": deleted, "held": held, "why": reason},
        )
    return deleted, held


async def delete_recording(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, application_id: uuid.UUID
) -> SubmissionOut:
    """The candidate deletes their recording. What they said, as structured details, stays with the application."""
    application = await owned_application(session, candidate, application_id)
    _, held = await erase_recordings(session, storage, application, "candidate", "candidate")
    if held:  # the candidate asked, and a hold stood in the way: that is worth a record of its own
        await audit.record(
            session,
            "media.deletion_refused",
            actor=None,
            actor_role="candidate",
            entity_type="application",
            entity_id=application.id,
            company_id=application.job.company_id,
            job_id=application.job_id,
            application_id=application.id,
            details={"held": held, "why": "retention_hold"},
        )
    await session.commit()
    if held:
        raise media.RetentionHold(
            "This recording is being kept for a legal reason and can't be deleted yet. Nobody can open it meanwhile."
        )
    return await view(session, candidate, application.id)


async def withdraw(
    session: AsyncSession, storage: MediaStorage | None, candidate: Candidate, application_id: uuid.UUID
) -> SubmissionOut:
    """The candidate withdraws their application: it leaves the hiring team's active list, its recording is
    deleted and nobody can open one. Withdrawing twice changes nothing."""
    application = await owned_application(session, candidate, application_id)
    if application.withdrawn_at is not None:
        return await view(session, candidate, application.id)
    if not can_withdraw(application):
        raise ConflictError("This application can't be withdrawn anymore.", code="cannot_withdraw")
    now = utcnow()
    application.withdrawn_at = now
    application.archived_at = now
    if application.shortlisted_at is not None:
        application.shortlisted_at = None
        application.shortlisted_by = None
    record_activity(
        session, application.id, ActivityType.APPLICATION_ARCHIVED, "Withdrawn by the candidate",
        metadata={"withdrawn": True}, at=now,
    )  # fmt: skip
    await erase_recordings(session, storage, application, "withdrawn", "candidate")
    await audit.record(
        session,
        "application.withdrawn",
        actor=None,
        actor_role="candidate",
        entity_type="application",
        entity_id=application.id,
        company_id=application.job.company_id,
        job_id=application.job_id,
        application_id=application.id,
    )
    await session.commit()
    logger.info("intake.withdrawn application=%s", application.id)
    return await view(session, candidate, application.id)
