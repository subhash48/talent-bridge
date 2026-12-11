"""A candidate's own career workspace: their résumé library, saved and recently viewed jobs, job alerts and the
applications they track themselves (migration 025).

Everything here is scoped to the signed-in candidate (every query filters on their id) and private: no employer
query reads these tables, and a library résumé is never an employer's (core/tenancy.py). A job is "on the board"
by the board's own rules (careers.public_job_criteria for Hirvello's jobs, job_feeds.listed_criteria for
career-site jobs), so a saved job that closes stays saved but shows as no longer listed.
"""

import hashlib
import uuid
from datetime import date, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.enums import ResumePurpose
from app.core.errors import ConflictError, NotFoundError
from app.models import (
    Application,
    Candidate,
    CandidateResume,
    CareerProject,
    CopilotDocument,
    ExternalJob,
    Job,
    JobAlert,
    JobView,
    SavedJob,
    TrackedApplication,
)
from app.models.base import utcnow
from app.schemas.career import (
    AlertCreate,
    AlertQuery,
    AlertUpdate,
    HirvelloTracked,
    JobAlertItem,
    JobRef,
    PortalResume,
    ResumeCreate,
    SavedJobItem,
    TrackedCreate,
    TrackedItem,
    TrackedUpdate,
    Tracker,
)
from app.schemas.demo import CareerJobSummary
from app.services import candidate_portal_service, careers, job_feeds, resumes
from app.services.demo_resumes import read_upload

MAX_LIBRARY = 10
MAX_ALERTS = 10
MAX_VIEWS = 30
NOT_ON_BOARD = "That job isn't on the job board."


# The résumé library


def _present(row: CandidateResume, sent_to: str | None = None) -> PortalResume:
    return PortalResume(
        id=row.id,
        purpose=row.purpose,
        label=row.label,
        file_name=row.file_name,
        content_type=row.content_type,
        size_bytes=row.size_bytes,
        readable=bool(row.text),
        created_at=row.created_at,
        sent_to=sent_to,
    )


async def list_resumes(session: AsyncSession, candidate: Candidate) -> list[PortalResume]:
    """The library first, then those sent with applications, newest first in each."""
    rows = list(
        await session.scalars(
            select(CandidateResume)
            .where(CandidateResume.candidate_id == candidate.id)
            .order_by(CandidateResume.created_at.desc())
        )
    )
    sent_to: dict[uuid.UUID, str] = {}
    application_ids = [row.application_id for row in rows if row.application_id]
    if application_ids:
        applications = await session.scalars(
            select(Application)
            .options(selectinload(Application.job).selectinload(Job.company))
            .where(Application.id.in_(application_ids))
        )
        for application in applications:
            sent_to[application.id] = f"{application.job.company.name}, {application.job.title}"
    library = [_present(row) for row in rows if row.purpose == ResumePurpose.LIBRARY]
    sent = [
        _present(row, sent_to.get(row.application_id) if row.application_id else None)
        for row in rows
        if row.purpose == ResumePurpose.APPLICATION
    ]
    return library + sent


async def add_resume(session: AsyncSession, candidate: Candidate, body: ResumeCreate) -> PortalResume:
    """Add a résumé to the library (at most MAX_LIBRARY). It never becomes any employer's: applying with it sends
    a copy with that application."""
    count = await session.scalar(
        select(func.count())
        .select_from(CandidateResume)
        .where(CandidateResume.candidate_id == candidate.id, CandidateResume.purpose == ResumePurpose.LIBRARY)
    )
    if (count or 0) >= MAX_LIBRARY:
        raise ConflictError(f"Your library holds up to {MAX_LIBRARY} résumés. Remove one first.", code="library_full")
    upload = read_upload(body.resume)
    row = CandidateResume(
        id=uuid.uuid4(),
        candidate_id=candidate.id,
        application_id=None,
        purpose=ResumePurpose.LIBRARY,
        label=body.label,
        file_name=upload.file_name,
        content_type=upload.content_type,
        size_bytes=len(upload.content),
        sha256=hashlib.sha256(upload.content).hexdigest(),
        content=upload.content,
        text=resumes.read_text(upload),
    )
    session.add(row)
    await session.commit()
    return _present(row)


async def own_resume(session: AsyncSession, candidate: Candidate, resume_id: uuid.UUID) -> CandidateResume:
    row = await session.get(CandidateResume, resume_id)
    if row is None or row.candidate_id != candidate.id:
        raise NotFoundError("Résumé not found.", code="resume_not_found")
    return row


async def rename_resume(session: AsyncSession, candidate: Candidate, resume_id: uuid.UUID, label: str) -> PortalResume:
    row = await own_resume(session, candidate, resume_id)
    if row.purpose != ResumePurpose.LIBRARY:
        raise ConflictError("A résumé sent with an application keeps its name.", code="sent_with_application")
    row.label = label
    await session.commit()
    return _present(row)


async def delete_resume(session: AsyncSession, candidate: Candidate, resume_id: uuid.UUID) -> None:
    """Only library résumés: one sent with an application is that employer's copy of what was sent."""
    row = await own_resume(session, candidate, resume_id)
    if row.purpose != ResumePurpose.LIBRARY:
        raise ConflictError(
            "This résumé was sent with an application, so the employer keeps it. You can remove library résumés.",
            code="sent_with_application",
        )
    await session.delete(row)
    await session.commit()


async def resume_for_copilot(
    session: AsyncSession, candidate: Candidate, resume_id: uuid.UUID | None
) -> CandidateResume | None:
    """The résumé the candidate chose, or their newest readable one. Only ever their own."""
    if resume_id is not None:
        return await own_resume(session, candidate, resume_id)
    return await session.scalar(
        select(CandidateResume)
        .where(CandidateResume.candidate_id == candidate.id, CandidateResume.text.is_not(None))
        .order_by(CandidateResume.created_at.desc())
        .limit(1)
    )


# Jobs on the board


async def board_job(session: AsyncSession, ref: JobRef) -> CareerJobSummary | None:
    """The job as the board shows it, while it's on the board."""
    if ref.origin == "career_site":
        external = await job_feeds.listed_job(session, ref.job_id)
        return job_feeds.summary(external) if external else None
    job = await careers.public_job(session, ref.job_id)
    return careers.summary_of(job) if job else None


async def _board_jobs(session: AsyncSession, refs: list[JobRef]) -> dict[uuid.UUID, CareerJobSummary]:
    """Many jobs at once, keyed by id; jobs no longer on the board are missing."""
    now = utcnow()
    native = [ref.job_id for ref in refs if ref.origin == "hirvello"]
    external = [ref.job_id for ref in refs if ref.origin == "career_site"]
    found: dict[uuid.UUID, CareerJobSummary] = {}
    if native:
        rows = await session.scalars(select(Job).where(Job.id.in_(native), *careers.public_job_criteria(now)))
        found |= {job.id: careers.summary_of(job) for job in rows}
    if external:
        rows2 = await session.scalars(
            select(ExternalJob).where(ExternalJob.id.in_(external), *job_feeds.listed_criteria(now))
        )
        found |= {job.id: job_feeds.summary(job) for job in rows2}
    return found


def job_columns(ref: JobRef) -> dict[str, uuid.UUID | None]:
    return {
        "job_id": ref.job_id if ref.origin == "hirvello" else None,
        "external_job_id": ref.job_id if ref.origin == "career_site" else None,
    }


def job_ref_of(row: SavedJob | JobView | TrackedApplication | CopilotDocument | CareerProject) -> JobRef | None:
    if row.job_id is not None:
        return JobRef(job_id=row.job_id, origin="hirvello")
    if row.external_job_id is not None:
        return JobRef(job_id=row.external_job_id, origin="career_site")
    return None


def _matching(model: type[SavedJob] | type[JobView], candidate: Candidate, ref: JobRef):
    column = model.external_job_id if ref.origin == "career_site" else model.job_id
    return select(model).where(model.candidate_id == candidate.id, column == ref.job_id)


# Saved jobs


async def save_job(session: AsyncSession, candidate: Candidate, ref: JobRef) -> SavedJobItem:
    """Save a job on the board. Saving it again changes nothing."""
    job = await board_job(session, ref)
    if job is None:
        raise NotFoundError(NOT_ON_BOARD, code="job_not_found")
    row = await session.scalar(_matching(SavedJob, candidate, ref))
    if row is None:
        row = SavedJob(id=uuid.uuid4(), candidate_id=candidate.id, created_at=utcnow(), **job_columns(ref))
        session.add(row)
        await session.commit()
    return SavedJobItem(job_id=ref.job_id, origin=ref.origin, saved_at=row.created_at, job=job)


async def unsave_job(session: AsyncSession, candidate: Candidate, ref: JobRef) -> None:
    row = await session.scalar(_matching(SavedJob, candidate, ref))
    if row is not None:
        await session.delete(row)
        await session.commit()


async def saved_jobs(session: AsyncSession, candidate: Candidate) -> list[SavedJobItem]:
    rows = list(
        await session.scalars(
            select(SavedJob).where(SavedJob.candidate_id == candidate.id).order_by(SavedJob.created_at.desc())
        )
    )
    refs = [ref for row in rows if (ref := job_ref_of(row)) is not None]
    jobs = await _board_jobs(session, refs)
    return [
        SavedJobItem(job_id=ref.job_id, origin=ref.origin, saved_at=row.created_at, job=jobs.get(ref.job_id))
        for row in rows
        if (ref := job_ref_of(row)) is not None
    ]


# Recently viewed


async def record_view(session: AsyncSession, candidate: Candidate, ref: JobRef) -> None:
    """Remember the candidate opened a job on the board, keeping the latest MAX_VIEWS."""
    if await board_job(session, ref) is None:
        raise NotFoundError(NOT_ON_BOARD, code="job_not_found")
    row = await session.scalar(_matching(JobView, candidate, ref))
    if row is None:
        session.add(JobView(id=uuid.uuid4(), candidate_id=candidate.id, viewed_at=utcnow(), **job_columns(ref)))
    else:
        row.viewed_at = utcnow()
    await session.flush()
    stale = (
        select(JobView.id)
        .where(JobView.candidate_id == candidate.id)
        .order_by(JobView.viewed_at.desc())
        .offset(MAX_VIEWS)
    )
    await session.execute(delete(JobView).where(JobView.id.in_(stale)))
    await session.commit()


async def recent_views(session: AsyncSession, candidate: Candidate, limit: int = 10) -> list[CareerJobSummary]:
    """The jobs viewed most recently that are still on the board."""
    rows = list(
        await session.scalars(
            select(JobView)
            .where(JobView.candidate_id == candidate.id)
            .order_by(JobView.viewed_at.desc())
            .limit(MAX_VIEWS)
        )
    )
    refs = [ref for row in rows if (ref := job_ref_of(row)) is not None]
    jobs = await _board_jobs(session, refs)
    return [jobs[ref.job_id] for ref in refs if ref.job_id in jobs][:limit]


# Alerts


async def _alert_item(session: AsyncSession, alert: JobAlert) -> JobAlertItem:
    query = AlertQuery.model_validate(alert.query)
    new: list[CareerJobSummary] = []
    if alert.active:
        page = await careers.search(session, query.board_query())
        new = [
            job
            for job in page.items
            if (job.published_at or job.first_seen_at or alert.created_at) > alert.last_checked_at
        ]
    return JobAlertItem(
        id=alert.id,
        name=alert.name,
        query=query,
        active=alert.active,
        last_checked_at=alert.last_checked_at,
        created_at=alert.created_at,
        new_matches=len(new),
        latest=new[:3],
    )


async def _own_alert(session: AsyncSession, candidate: Candidate, alert_id: uuid.UUID) -> JobAlert:
    alert = await session.get(JobAlert, alert_id)
    if alert is None or alert.candidate_id != candidate.id:
        raise NotFoundError("Alert not found.", code="alert_not_found")
    return alert


async def alerts(session: AsyncSession, candidate: Candidate) -> list[JobAlertItem]:
    rows = await session.scalars(
        select(JobAlert).where(JobAlert.candidate_id == candidate.id).order_by(JobAlert.created_at.desc())
    )
    return [await _alert_item(session, alert) for alert in rows]


async def create_alert(session: AsyncSession, candidate: Candidate, body: AlertCreate) -> JobAlertItem:
    count = await session.scalar(
        select(func.count()).select_from(JobAlert).where(JobAlert.candidate_id == candidate.id)
    )
    if (count or 0) >= MAX_ALERTS:
        raise ConflictError(f"You can keep up to {MAX_ALERTS} alerts. Remove one first.", code="too_many_alerts")
    now = utcnow()
    alert = JobAlert(
        id=uuid.uuid4(),
        candidate_id=candidate.id,
        name=body.name,
        query=body.query.model_dump(exclude_none=True),
        active=True,
        last_checked_at=now,
        created_at=now,
    )
    session.add(alert)
    await session.commit()
    return await _alert_item(session, alert)


async def update_alert(
    session: AsyncSession, candidate: Candidate, alert_id: uuid.UUID, body: AlertUpdate
) -> JobAlertItem:
    alert = await _own_alert(session, candidate, alert_id)
    if body.name is not None:
        alert.name = body.name
    if body.active is not None:
        alert.active = body.active
        if body.active:
            alert.last_checked_at = utcnow()  # turned back on: only jobs from now on are new
    await session.commit()
    return await _alert_item(session, alert)


async def mark_alert_seen(session: AsyncSession, candidate: Candidate, alert_id: uuid.UUID) -> JobAlertItem:
    alert = await _own_alert(session, candidate, alert_id)
    alert.last_checked_at = utcnow()
    await session.commit()
    return await _alert_item(session, alert)


async def delete_alert(session: AsyncSession, candidate: Candidate, alert_id: uuid.UUID) -> None:
    await session.delete(await _own_alert(session, candidate, alert_id))
    await session.commit()


# The tracker


def _tracked(row: TrackedApplication) -> TrackedItem:
    ref = job_ref_of(row)
    return TrackedItem(
        id=row.id,
        company=row.company,
        title=row.title,
        url=row.url,
        status=row.status,
        applied_on=row.applied_on,
        interview_at=row.interview_at,
        next_action=row.next_action,
        next_action_on=row.next_action_on,
        follow_up_on=row.follow_up_on,
        notes=row.notes,
        job_id=ref.job_id if ref else None,
        origin=ref.origin if ref else None,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def _reminders(rows: list[TrackedApplication], today: date) -> list[str]:
    reminders = []
    for row in rows:
        if row.follow_up_on and row.follow_up_on <= today:
            reminders.append(
                f"Follow up with {row.company} about {row.title}" + (" today" if row.follow_up_on == today else "")
            )
        if row.next_action and row.next_action_on and row.next_action_on <= today:
            reminders.append(f"{row.next_action} ({row.company})")
        if row.interview_at and today <= row.interview_at.date() <= today + timedelta(days=2):
            reminders.append(f"Interview with {row.company} on {row.interview_at:%a %d %b}")
    return reminders


async def tracker(session: AsyncSession, candidate: Candidate) -> Tracker:
    """Applications made on Hirvello, with the employer's stage, next to the ones the candidate records."""
    hirvello = [
        HirvelloTracked(
            application_id=item.id,
            company=item.company,
            title=item.job_title,
            stage_label=item.stage_label,
            status=item.status,
            applied_at=item.applied_at,
            updated_at=item.updated_at,
            next_interview_at=item.next_interview_at,
        )
        for item in await candidate_portal_service.list_applications(session, candidate)
    ]
    rows = list(
        await session.scalars(
            select(TrackedApplication)
            .where(TrackedApplication.candidate_id == candidate.id)
            .order_by(TrackedApplication.updated_at.desc())
        )
    )
    return Tracker(
        hirvello=hirvello, recorded=[_tracked(row) for row in rows], reminders=_reminders(rows, utcnow().date())
    )


async def _own_tracked(session: AsyncSession, candidate: Candidate, tracked_id: uuid.UUID) -> TrackedApplication:
    row = await session.get(TrackedApplication, tracked_id)
    if row is None or row.candidate_id != candidate.id:
        raise NotFoundError("Tracked application not found.", code="tracked_not_found")
    return row


async def track(session: AsyncSession, candidate: Candidate, body: TrackedCreate) -> TrackedItem:
    values = body.model_dump(exclude={"job"})
    row = TrackedApplication(
        id=uuid.uuid4(), candidate_id=candidate.id, **values, **(job_columns(body.job) if body.job else {})
    )
    session.add(row)
    await session.commit()
    return _tracked(row)


async def update_tracked(
    session: AsyncSession, candidate: Candidate, tracked_id: uuid.UUID, body: TrackedUpdate
) -> TrackedItem:
    row = await _own_tracked(session, candidate, tracked_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        if field in ("company", "title", "status") and value is None:
            continue  # required fields can be changed, never cleared
        setattr(row, field, value)
    row.updated_at = utcnow()
    await session.commit()
    return _tracked(row)


async def untrack(session: AsyncSession, candidate: Candidate, tracked_id: uuid.UUID) -> None:
    await session.delete(await _own_tracked(session, candidate, tracked_id))
    await session.commit()


# Privacy


async def delete_career_data(session: AsyncSession, candidate: Candidate) -> dict[str, int]:
    """Delete everything the candidate keeps for themselves: library résumés, saved and viewed jobs, alerts,
    Career Copilot documents and projects, and tracked applications. Applications made to employers, and the
    résumés sent with them, stay: they are the employers' records too."""
    deleted: dict[str, int] = {}
    statements = {
        "library_resumes": delete(CandidateResume).where(
            CandidateResume.candidate_id == candidate.id, CandidateResume.purpose == ResumePurpose.LIBRARY
        ),
        "saved_jobs": delete(SavedJob).where(SavedJob.candidate_id == candidate.id),
        "job_views": delete(JobView).where(JobView.candidate_id == candidate.id),
        "job_alerts": delete(JobAlert).where(JobAlert.candidate_id == candidate.id),
        "copilot_documents": delete(CopilotDocument).where(CopilotDocument.candidate_id == candidate.id),
        "career_projects": delete(CareerProject).where(CareerProject.candidate_id == candidate.id),
        "tracked_applications": delete(TrackedApplication).where(TrackedApplication.candidate_id == candidate.id),
    }
    for name, statement in statements.items():
        result = await session.execute(statement)
        deleted[name] = result.rowcount or 0  # type: ignore[attr-defined]
    await session.commit()
    return deleted
