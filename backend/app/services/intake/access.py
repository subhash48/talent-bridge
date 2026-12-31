"""Who may open an applicant's recording, and when. The answer is decided here, on the server, for every single
request, and it is "nobody" unless all of this is true at that moment:

    1. the recruiter is signed in to the workspace the job belongs to (their session is scoped to it);
    2. a person shortlisted the application (applications.shortlisted_at, set only by a recruiter's own action);
    3. a recruiter asked to open the recording, for that application;
    4. the candidate approved that request, agreeing to share it (a separate consent from the one to be recorded);
    5. the approval hasn't expired, been taken back by the candidate, or been given up;
    6. the application hasn't been withdrawn or archived, the recording hasn't been deleted, and the job isn't in
       blind review.

A recording is never public and never has a link: there are no signed URLs, no tokens in a query string, no
thumbnails and no export that includes one. The only way to its bytes is a request to the API with the recruiter's
own sign-in, checked against this list each time, so taking approval back works from the next request on.

Requests, approvals, refusals, views and revocations are written to the audit trail with who and when, never with
anything the candidate said.
"""

import logging
import uuid
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.dependencies import Workspace
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, UnprocessableError
from app.integrations.media_storage import MediaStorage
from app.models import Application, ApplicationMedia, Candidate, Job, MediaAccessGrant
from app.models.base import utcnow
from app.services import audit
from app.services.intake import drafts, media, submit

logger = logging.getLogger(__name__)

MAX_REQUESTS = 3  # per application: asking again and again is pressure
OPEN = ("requested", "approved")
NOT_AVAILABLE = "That recording isn't available."


class RecordingUnavailable(ForbiddenError):
    code = "recording_not_available"


async def _application(session: AsyncSession, application_id: uuid.UUID) -> Application:
    """The application, if it is in the caller's workspace (the session is scoped to it). 404 otherwise, exactly as
    if it didn't exist."""
    application = await session.get(Application, application_id)
    if application is None:
        raise NotFoundError("Application not found.", code="application_not_found")
    return application


async def _record(
    session: AsyncSession,
    action: str,
    workspace: Workspace | None,
    application: Application,
    *,
    role: str | None = None,
    entity_id: uuid.UUID | None = None,
    details: dict[str, object] | None = None,
) -> None:
    job = await session.get(Job, application.job_id)
    await audit.record(
        session,
        action,
        actor=workspace.user if workspace else None,
        actor_role=role,
        entity_type="media_access_grant" if action.startswith("media.") else "application",
        entity_id=entity_id or application.id,
        company_id=workspace.company.id if workspace else (job.company_id if job else None),
        job_id=application.job_id,
        application_id=application.id,
        details=details,
    )


# The shortlist: a person's decision, and only that.


async def shortlist(session: AsyncSession, workspace: Workspace, application_id: uuid.UUID) -> Application:
    application = await _application(session, application_id)
    if application.withdrawn_at is not None or application.archived_at is not None:
        raise ConflictError("This application is no longer active.", code="application_inactive")
    if application.shortlisted_at is None:
        application.shortlisted_at = utcnow()
        application.shortlisted_by = workspace.user.id
        await _record(session, "application.shortlisted", workspace, application)
        await session.commit()
    return application


async def unshortlist(session: AsyncSession, workspace: Workspace, application_id: uuid.UUID) -> Application:
    """Off the shortlist. Any request or approval to open the recording ends with it."""
    application = await _application(session, application_id)
    if application.shortlisted_at is not None:
        application.shortlisted_at = None
        application.shortlisted_by = None
        await _record(session, "application.unshortlisted", workspace, application)
        await submit._close_access(session, application, "recruiter", "no_longer_shortlisted")
        await session.commit()
    return application


# Asking, and the candidate's answer.


async def current_grant(session: AsyncSession, application_id: uuid.UUID) -> MediaAccessGrant | None:
    """The newest request for the application, whatever became of it."""
    return await session.scalar(
        select(MediaAccessGrant)
        .where(MediaAccessGrant.application_id == application_id)
        .order_by(MediaAccessGrant.requested_at.desc())
        .limit(1)
    )


async def _lapse(session: AsyncSession, grant: MediaAccessGrant, application: Application) -> bool:
    """An approval past its date becomes expired, once, and is recorded. True if it lapsed."""
    if grant.status == "approved" and grant.expires_at is not None and grant.expires_at <= utcnow():
        grant.status = "expired"
        await _record(session, "media.access_expired", None, application, role="system", entity_id=grant.id)
        await session.commit()
        return True
    return False


async def request(
    session: AsyncSession, workspace: Workspace, application_id: uuid.UUID, reason: str | None
) -> MediaAccessGrant:
    """Ask the candidate for their recording. Only for an application a person has shortlisted, and never in blind
    review, where seeing or hearing the applicant is exactly what is being withheld."""
    if not settings.guided_applications_on:
        raise NotFoundError(NOT_AVAILABLE, code="recording_not_available")
    application = await _application(session, application_id)
    job = await session.get(Job, application.job_id)
    if application.withdrawn_at is not None or application.archived_at is not None:
        raise ConflictError("This application is no longer active.", code="application_inactive")
    if application.shortlisted_at is None:
        raise ConflictError(
            "Shortlist this applicant first. A recording can only be asked for after a person has shortlisted them.",
            code="not_shortlisted",
        )
    if job is not None and job.blind_review:
        raise ConflictError(
            "Blind review is on for this job, so recordings stay closed. Turn it off to ask.", code="blind_review_on"
        )
    if _pick(await submit.recordings(session, application.id)) is None:
        raise ConflictError("This application has no recording.", code="no_recording")
    grant = await current_grant(session, application.id)
    if grant is not None and not await _lapse(session, grant, application) and grant.status in OPEN:
        return grant  # asking again while one is open asks nothing new
    asked = await session.scalar(
        select(func.count()).select_from(MediaAccessGrant).where(MediaAccessGrant.application_id == application.id)
    )
    if (asked or 0) >= MAX_REQUESTS:
        raise ConflictError(
            "This applicant has already been asked for their recording several times.", code="too_many_requests"
        )
    grant = MediaAccessGrant(
        id=uuid.uuid4(),
        application_id=application.id,
        requested_by=workspace.user.id,
        requested_at=utcnow(),
        reason=(reason or "").strip()[:300] or None,
        status="requested",
    )
    session.add(grant)
    await _record(session, "media.access_requested", workspace, application, entity_id=grant.id)
    await session.commit()
    return grant


async def give_up(session: AsyncSession, workspace: Workspace, application_id: uuid.UUID) -> None:
    """The hiring team takes its request back, or gives up an approval it no longer needs."""
    application = await _application(session, application_id)
    grant = await current_grant(session, application.id)
    if grant is None or grant.status not in OPEN:
        return
    was = grant.status
    grant.status = "revoked"
    grant.revoked_at = utcnow()
    grant.revoked_by_role = "recruiter"
    await _record(session, "media.access_revoked", workspace, application, entity_id=grant.id, details={"was": was})
    await session.commit()


async def _own_grant(
    session: AsyncSession, candidate: Candidate, grant_id: uuid.UUID
) -> tuple[MediaAccessGrant, Application]:
    grant = await session.get(MediaAccessGrant, grant_id)
    application = await session.get(Application, grant.application_id) if grant else None
    if grant is None or application is None or application.candidate_id != candidate.id:
        raise NotFoundError("We couldn't find that request.", code="request_not_found")
    return grant, application


async def decide(
    session: AsyncSession, candidate: Candidate, grant_id: uuid.UUID, *, approve: bool, sharing_consent: bool
) -> MediaAccessGrant:
    """The candidate's answer to a request. Approving takes their explicit agreement to share the recording with
    this hiring team, under the wording in force, and lasts MEDIA_GRANT_DAYS. Answering twice changes nothing."""
    grant, application = await _own_grant(session, candidate, grant_id)
    if grant.status != "requested":
        return grant
    now = utcnow()
    if approve and not sharing_consent:
        raise UnprocessableError(
            "Agree to share your recording with this hiring team, or decline the request.",
            code="sharing_consent_required",
        )
    if approve and application.withdrawn_at is not None:
        raise ConflictError("You withdrew this application.", code="application_inactive")
    grant.decided_at = now
    if approve:
        grant.status = "approved"
        grant.sharing_consent_version = drafts.SHARING_CONSENT_VERSION
        grant.expires_at = now + timedelta(days=settings.media_grant_days)
    else:
        grant.status = "declined"
    await _record(
        session,
        "media.access_granted" if approve else "media.access_declined",
        None,
        application,
        role="candidate",
        entity_id=grant.id,
        details={"consent_version": grant.sharing_consent_version, "days": settings.media_grant_days}
        if approve
        else None,
    )
    await session.commit()
    return grant


async def revoke(session: AsyncSession, candidate: Candidate, grant_id: uuid.UUID) -> MediaAccessGrant:
    """The candidate takes their approval back (or refuses a request still waiting). From the next request on, the
    recording doesn't open."""
    grant, application = await _own_grant(session, candidate, grant_id)
    if grant.status not in OPEN:
        return grant
    was = grant.status
    grant.status = "revoked"
    grant.revoked_at = utcnow()
    grant.revoked_by_role = "candidate"
    await _record(
        session, "media.access_revoked", None, application, role="candidate", entity_id=grant.id, details={"was": was}
    )
    await session.commit()
    return grant


# Opening it.


def _pick(rows: list[ApplicationMedia]) -> ApplicationMedia | None:
    """The recording the hiring team could be shown: the picture if there is one, else the sound. One past its
    retention date counts as gone from that day, whether or not the sweep has removed it yet and even while a
    hold keeps it: a hold is about keeping, never about access."""
    now = utcnow()
    live = [item for item in rows if item.status == "ready" and (item.expires_at is None or item.expires_at > now)]
    return next((item for item in live if item.kind == "video"), None) or next(iter(live), None)


async def state(session: AsyncSession, application: Application, job: Job) -> dict[str, object]:
    """Where the recording stands for the hiring team, and why, in words. Says nothing about its contents."""
    rows = await submit.recordings(session, application.id)
    recording = _pick(rows)
    grant = await current_grant(session, application.id)
    if grant is not None:
        await _lapse(session, grant, application)
    base: dict[str, object] = {
        "exists": recording is not None,
        "kind": recording.kind if recording else None,
        "duration_ms": recording.duration_ms if recording else None,
        "requested_at": grant.requested_at if grant else None,
        "expires_at": grant.expires_at if grant and grant.status == "approved" else None,
        "can_request": False,
        "can_play": False,
    }
    if not settings.guided_applications_on:
        return {**base, "exists": False, "state": "none", "why": "Recordings aren't switched on."}
    if recording is None:
        if any(item.status == "ready" for item in rows):  # kept, but past its date
            return {**base, "state": "deleted", "why": "The recording is past its retention date, so it stays closed."}
        gone = any(item.status == "deleted" for item in rows)
        why = "The recording has been deleted." if gone else "This application has no recording."
        return {**base, "state": "deleted" if gone else "none", "why": why}
    if application.withdrawn_at is not None:
        return {**base, "state": "none", "why": "The candidate withdrew this application."}
    if application.archived_at is not None:
        return {**base, "state": "none", "why": "This application is archived, so its recording stays closed."}
    if job.blind_review:
        return {**base, "state": "blind", "why": "Blind review is on for this job, so recordings stay closed."}
    if application.shortlisted_at is None:
        return {
            **base,
            "state": "not_shortlisted",
            "why": "Recordings stay private. Shortlist this applicant to be able to ask for theirs.",
        }
    if grant is None or grant.status in ("declined", "revoked", "expired"):
        words = {
            None: "The candidate hasn't been asked for their recording.",
            "declined": "The candidate declined to share their recording.",
            "revoked": "Access to the recording has ended.",
            "expired": "The candidate's approval has expired.",
        }[grant.status if grant else None]
        return {**base, "state": grant.status if grant else "can_request", "why": words, "can_request": True}
    if grant.status == "requested":
        return {**base, "state": "requested", "why": "Waiting for the candidate to answer your request."}
    return {
        **base,
        "state": "approved",
        "why": "The candidate agreed to share their recording with your team.",
        "can_play": True,
    }


async def open_recording(
    session: AsyncSession,
    storage: MediaStorage | None,
    workspace: Workspace,
    application_id: uuid.UUID,
    media_id: uuid.UUID | None = None,
) -> tuple[ApplicationMedia, MediaAccessGrant, MediaStorage, Application]:
    """The recording, if every condition holds right now. Otherwise 403 recording_not_available with the reason's
    code in details, and never a hint of the file itself. `media_id`: one recording of a video application with a
    recording per question (services/video_apply); the conditions are the same, and it must be this application's."""
    if not settings.guided_applications_on:
        raise NotFoundError(NOT_AVAILABLE, code="recording_not_available")
    application = await _application(session, application_id)
    job = await session.get(Job, application.job_id)
    grant = await current_grant(session, application.id)
    if grant is not None:
        await _lapse(session, grant, application)

    def refuse(reason: str, message: str) -> RecordingUnavailable:
        logger.info("media.refused application=%s user=%s reason=%s", application.id, workspace.user.id, reason)
        return RecordingUnavailable(message, details={"reason": reason})

    if application.withdrawn_at is not None:
        raise refuse("withdrawn", "The candidate withdrew this application.")
    if application.archived_at is not None:
        raise refuse("archived", "This application is archived, so its recording stays closed.")
    if job is None or job.blind_review:
        raise refuse("blind_review", "Blind review is on for this job, so recordings stay closed.")
    if application.shortlisted_at is None:
        raise refuse("not_shortlisted", "Recordings stay private until a person has shortlisted the applicant.")
    if grant is None or grant.status == "requested":
        raise refuse("not_approved", "The candidate hasn't agreed to share their recording.")
    if grant.status != "approved" or grant.expires_at is None or grant.expires_at <= utcnow():
        raise refuse(grant.status, "Access to this recording has ended.")
    rows = await submit.recordings(session, application.id)
    recording = _pick([item for item in rows if item.id == media_id] if media_id is not None else rows)
    if recording is None:
        raise refuse("deleted", "The recording is no longer available.")
    return recording, grant, media.store(storage), application


async def viewed(
    session: AsyncSession, workspace: Workspace, application: Application, grant: MediaAccessGrant, kind: str
) -> None:
    """One view: a recording was opened from its beginning."""
    await _record(session, "media.viewed", workspace, application, entity_id=grant.id, details={"kind": kind})
    await session.commit()


async def expire(session: AsyncSession) -> int:
    """Every approval past its date becomes expired (the retention job). Opening a recording checks the date
    itself, so this only keeps the records tidy. Returns how many lapsed."""
    lapsed = 0
    grants = await session.scalars(
        select(MediaAccessGrant)
        .where(MediaAccessGrant.status == "approved", MediaAccessGrant.expires_at <= utcnow())
        .execution_options(all_workspaces=True)
    )
    for grant in grants:
        application = await session.get(Application, grant.application_id)
        if application is not None and await _lapse(session, grant, application):
            lapsed += 1
    return lapsed
