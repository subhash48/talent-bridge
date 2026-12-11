"""The candidate's own career workspace in the candidate portal: their résumé library, saved and recently viewed
jobs, job alerts and the applications they track themselves. Every route acts as the signed-in candidate and only
ever reads or changes their own rows; another candidate's id answers 404."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Response

from app.core.dependencies import CurrentCandidateDep, SessionDep
from app.schemas.career import (
    AlertCreate,
    AlertUpdate,
    JobAlertItem,
    JobRef,
    PortalResume,
    ResumeCreate,
    ResumeUpdate,
    SavedJobItem,
    TrackedCreate,
    TrackedItem,
    TrackedUpdate,
    Tracker,
)
from app.schemas.demo import CareerJobSummary
from app.schemas.notices import Notice
from app.services import career, demo_resumes, notices

router = APIRouter(prefix="/candidate", tags=["candidate career"])

Origin = Literal["hirvello", "career_site"]


@router.get("/notices", response_model=list[Notice], response_model_exclude_none=True, summary="What's waiting for me")
async def waiting(session: SessionDep, candidate: CurrentCandidateDep) -> list[Notice]:
    """Questions from hiring teams, gig messages and responses, and alert matches. Each goes once it's dealt with."""
    return await notices.notices(session, candidate)


# Résumés


@router.get("/resumes", response_model=list[PortalResume], summary="My résumés")
async def resumes(session: SessionDep, candidate: CurrentCandidateDep) -> list[PortalResume]:
    """The private library first, then the résumés sent with applications (those employers' copies)."""
    return await career.list_resumes(session, candidate)


@router.post("/resumes", response_model=PortalResume, status_code=201, summary="Add a résumé to my library")
async def add_resume(body: ResumeCreate, session: SessionDep, candidate: CurrentCandidateDep) -> PortalResume:
    """PDF, DOC or DOCX up to 5 MB, its type checked from its content. Private: no employer ever sees it. 409
    library_full past ten; 422 invalid_resume."""
    return await career.add_resume(session, candidate, body)


@router.patch("/resumes/{resume_id}", response_model=PortalResume, summary="Rename a library résumé")
async def rename_resume(
    resume_id: UUID, body: ResumeUpdate, session: SessionDep, candidate: CurrentCandidateDep
) -> PortalResume:
    return await career.rename_resume(session, candidate, resume_id, body.label)


@router.delete("/resumes/{resume_id}", status_code=204, summary="Remove a library résumé")
async def delete_resume(resume_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    """409 sent_with_application for a résumé sent with an application: the employer keeps what was sent."""
    await career.delete_resume(session, candidate, resume_id)
    return Response(status_code=204)


@router.get("/resumes/{resume_id}/file", summary="Download one of my résumés")
async def resume_file(resume_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    row = await career.own_resume(session, candidate, resume_id)
    return Response(
        content=row.content,
        media_type=row.content_type,
        headers={
            "Content-Disposition": demo_resumes.content_disposition(row.file_name),
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


# Saved and recently viewed jobs


@router.get("/saved-jobs", response_model=list[SavedJobItem], summary="My saved jobs")
async def saved_jobs(session: SessionDep, candidate: CurrentCandidateDep) -> list[SavedJobItem]:
    """Newest first. A job that has left the board stays saved, with job null."""
    return await career.saved_jobs(session, candidate)


@router.put("/saved-jobs", response_model=SavedJobItem, summary="Save a job")
async def save_job(body: JobRef, session: SessionDep, candidate: CurrentCandidateDep) -> SavedJobItem:
    """Idempotent. 404 job_not_found unless the job is on the board."""
    return await career.save_job(session, candidate, body)


@router.delete("/saved-jobs/{origin}/{job_id}", status_code=204, summary="Unsave a job")
async def unsave_job(origin: Origin, job_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await career.unsave_job(session, candidate, JobRef(job_id=job_id, origin=origin))
    return Response(status_code=204)


@router.post("/job-views", status_code=204, summary="Record that I viewed a job")
async def record_view(body: JobRef, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await career.record_view(session, candidate, body)
    return Response(status_code=204)


@router.get("/job-views", response_model=list[CareerJobSummary], summary="Recently viewed jobs")
async def recent_views(session: SessionDep, candidate: CurrentCandidateDep) -> list[CareerJobSummary]:
    return await career.recent_views(session, candidate)


# Alerts


@router.get("/alerts", response_model=list[JobAlertItem], summary="My job alerts")
async def alerts(session: SessionDep, candidate: CurrentCandidateDep) -> list[JobAlertItem]:
    """Each with how many jobs matching it were posted since it was last seen. Shown in the portal; not emailed."""
    return await career.alerts(session, candidate)


@router.post("/alerts", response_model=JobAlertItem, status_code=201, summary="Create a job alert")
async def create_alert(body: AlertCreate, session: SessionDep, candidate: CurrentCandidateDep) -> JobAlertItem:
    return await career.create_alert(session, candidate, body)


@router.patch("/alerts/{alert_id}", response_model=JobAlertItem, summary="Rename, pause or resume an alert")
async def update_alert(
    alert_id: UUID, body: AlertUpdate, session: SessionDep, candidate: CurrentCandidateDep
) -> JobAlertItem:
    return await career.update_alert(session, candidate, alert_id, body)


@router.post("/alerts/{alert_id}/seen", response_model=JobAlertItem, summary="Mark an alert's new jobs as seen")
async def alert_seen(alert_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> JobAlertItem:
    return await career.mark_alert_seen(session, candidate, alert_id)


@router.delete("/alerts/{alert_id}", status_code=204, summary="Delete an alert")
async def delete_alert(alert_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await career.delete_alert(session, candidate, alert_id)
    return Response(status_code=204)


# The tracker


@router.get("/tracker", response_model=Tracker, summary="My application tracker")
async def tracker(session: SessionDep, candidate: CurrentCandidateDep) -> Tracker:
    """Applications made on Hirvello (each with the employer's own stage) and the ones the candidate records
    themselves (their own notes, never an employer's status), with reminders from the candidate's own dates."""
    return await career.tracker(session, candidate)


@router.post("/tracker", response_model=TrackedItem, status_code=201, summary="Track an application")
async def track(body: TrackedCreate, session: SessionDep, candidate: CurrentCandidateDep) -> TrackedItem:
    return await career.track(session, candidate, body)


@router.patch("/tracker/{tracked_id}", response_model=TrackedItem, summary="Update a tracked application")
async def update_tracked(
    tracked_id: UUID, body: TrackedUpdate, session: SessionDep, candidate: CurrentCandidateDep
) -> TrackedItem:
    return await career.update_tracked(session, candidate, tracked_id, body)


@router.delete("/tracker/{tracked_id}", status_code=204, summary="Stop tracking an application")
async def untrack(tracked_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await career.untrack(session, candidate, tracked_id)
    return Response(status_code=204)


# Privacy


@router.delete("/career-data", summary="Delete my career data")
async def delete_career_data(session: SessionDep, candidate: CurrentCandidateDep) -> dict[str, int]:
    """Delete everything kept for the candidate alone: library résumés, saved and viewed jobs, alerts, Career
    Copilot documents and projects, tracked applications. Applications to employers stay. Returns the counts."""
    return await career.delete_career_data(session, candidate)
