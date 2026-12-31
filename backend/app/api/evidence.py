"""Evidence-first review in the recruiter workspace: what each applicant's material supports for each of the job's
criteria, with the exact excerpts, so a shortlist can be made without opening a recording. Every route runs in the
recruiter's own workspace (another employer's job or application answers 404).

The shortlist is a person's decision and nothing else sets it. A recording stays closed until a person has
shortlisted the applicant, a recruiter has asked for it and the candidate has agreed; GET .../recording checks all
of that again on every request (services/intake/access.py) and there is no other way to one: no link, no
thumbnail, no export.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Query, Response

from app.core.dependencies import SessionDep, WorkspaceDep
from app.integrations.media_storage import MediaStorageDep
from app.schemas.evidence import (
    AccessRequestIn,
    CompareOut,
    EvidenceDetail,
    GuidedIn,
    GuidedOut,
    VerificationIn,
)
from app.services.intake import access, media
from app.services.screening import evidence

router = APIRouter(tags=["evidence review"])


@router.get(
    "/applications/{application_id}/evidence", response_model=EvidenceDetail, summary="An application's evidence"
)
async def detail(application_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> EvidenceDetail:
    """Each criterion with what kind of support the applicant's material gives it (no information, mentioned only,
    described with an example, artifact supplied, independently verified) and the excerpts it rests on; the work
    examples they described; and where their recording stands. Identity is withheld in blind review."""
    return await evidence.detail(session, workspace, application_id)


@router.post("/applications/{application_id}/shortlist", response_model=EvidenceDetail, summary="Shortlist")
async def shortlist(application_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> EvidenceDetail:
    """A person's decision, recorded with who and when. It moves nothing and tells the candidate nothing; it is
    what makes asking for a recording possible. 409 application_inactive."""
    await access.shortlist(session, workspace, application_id)
    return await evidence.detail(session, workspace, application_id)


@router.delete("/applications/{application_id}/shortlist", response_model=EvidenceDetail, summary="Off the shortlist")
async def unshortlist(application_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> EvidenceDetail:
    """Any request or approval to open the recording ends with it."""
    await access.unshortlist(session, workspace, application_id)
    return await evidence.detail(session, workspace, application_id)


@router.post(
    "/applications/{application_id}/evidence/{criterion_id}/verifications",
    response_model=EvidenceDetail,
    status_code=201,
    summary="Record an independent verification",
)
async def verify(
    application_id: UUID, criterion_id: str, body: VerificationIn, session: SessionDep, workspace: WorkspaceDep
) -> EvidenceDetail:
    """How this reviewer verified the criterion apart from the applicant's own account (a reference, a work
    sample, a credential check, an artifact they reviewed), in their words, under their name. Nothing else makes
    a criterion "independently verified". 400 unknown_criterion."""
    return await evidence.verify(session, workspace, application_id, criterion_id[:80], body)


@router.delete(
    "/applications/{application_id}/evidence/verifications/{verification_id}",
    response_model=EvidenceDetail,
    summary="Take a verification back",
)
async def revoke_verification(
    application_id: UUID, verification_id: UUID, session: SessionDep, workspace: WorkspaceDep
) -> EvidenceDetail:
    return await evidence.revoke_verification(session, workspace, application_id, verification_id)


@router.post(
    "/applications/{application_id}/recording/request", response_model=EvidenceDetail, summary="Ask for the recording"
)
async def request_recording(
    application_id: UUID, body: AccessRequestIn, session: SessionDep, workspace: WorkspaceDep
) -> EvidenceDetail:
    """Asks the candidate, in their portal, to share their recording with this hiring team. 409 not_shortlisted,
    blind_review_on, no_recording, application_inactive or too_many_requests (three per application)."""
    await access.request(session, workspace, application_id, body.reason)
    return await evidence.detail(session, workspace, application_id)


@router.delete(
    "/applications/{application_id}/recording/request", response_model=EvidenceDetail, summary="Give up access"
)
async def give_up_recording(application_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> EvidenceDetail:
    """Takes a waiting request back, or gives up an approval the team no longer needs."""
    await access.give_up(session, workspace, application_id)
    return await evidence.detail(session, workspace, application_id)


@router.get(
    "/applications/{application_id}/recording", summary="Play an applicant's recording", response_class=Response
)
async def recording(
    application_id: UUID,
    session: SessionDep,
    workspace: WorkspaceDep,
    storage: MediaStorageDep,
    byte_range: Annotated[str | None, Header(alias="Range")] = None,
    media_id: Annotated[
        UUID | None, Query(alias="media", description="One question's recording, in a video application")
    ] = None,
) -> Response:
    """The recording's bytes, whole or by Range, if right now the applicant is shortlisted, the candidate's
    approval is in force and nothing has closed it. Otherwise 403 recording_not_available with the reason in
    `details.reason` (not_shortlisted, not_approved, revoked, expired, declined, withdrawn, archived,
    blind_review, deleted). Opening it from its beginning is recorded as a view. Never cached. `media` picks one
    question's recording of a video application (the same conditions, and it must be this application's)."""
    found, grant, store, application = await access.open_recording(
        session, storage, workspace, application_id, media_id
    )
    served = await media.serve(store, found, byte_range)
    if served.start == 0:
        await access.viewed(session, workspace, application, grant, found.kind)
    return Response(served.body, status_code=served.status, headers=served.headers, media_type=served.content_type)


@router.get("/jobs/{job_id}/evidence/compare", response_model=CompareOut, summary="Applicants side by side")
async def compare(
    job_id: UUID,
    session: SessionDep,
    workspace: WorkspaceDep,
    application: Annotated[list[UUID] | None, Query(max_length=4)] = None,
) -> CompareOut:
    """Up to four applicants to one job against its approved criteria, in the order asked for. Nothing is ranked
    or scored. 409 criteria_not_approved; 400 different_job or no_applicants."""
    return await evidence.compare(session, workspace, job_id, application or [])


@router.get(
    "/jobs/{job_id}/guided-applications", response_model=GuidedOut, summary="Can applicants describe their experience?"
)
async def guided(job_id: UUID, session: SessionDep, workspace: WorkspaceDep) -> GuidedOut:
    return await evidence.guided(session, job_id)


@router.put("/jobs/{job_id}/guided-applications", response_model=GuidedOut, summary="Turn that on or off for a job")
async def set_guided(job_id: UUID, body: GuidedIn, session: SessionDep, workspace: WorkspaceDep) -> GuidedOut:
    """On: applicants can answer with a short recording, a voice note or in writing, as well as with a résumé.
    Only once the job's criteria are approved (409 criteria_not_approved), so everyone is read against the same
    ones. `offered` is false while the feature is switched off for the whole service."""
    return await evidence.set_guided(session, workspace, job_id, body.enabled)
