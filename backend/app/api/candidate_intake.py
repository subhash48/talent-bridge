"""Applying by describing your experience, from the candidate portal: a short recording, a voice note or a written
answer, turned into details the candidate checks and corrects before anything is sent. Only ever the signed-in
candidate's own drafts, recordings and applications; anyone else's answers 404 as if it didn't exist.

A recording is uploaded in parts (PUT .../parts/{n}, the raw bytes), so a dropped connection costs one part. It is
read back only through GET /candidate/media/{id}, with the candidate's own sign-in: there is no link to one.

The résumé way of applying (POST /candidate/jobs/{id}/apply) is unchanged and always there.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Header, Request, Response

from app.core.dependencies import CurrentCandidateDep, SessionDep, SessionFactoryDep
from app.core.errors import AppError
from app.integrations.media_storage import MediaStorageDep
from app.schemas.intake import (
    AccessDecisionIn,
    CareerProfileOut,
    CareerProfileUpdate,
    ClarificationAnswer,
    DraftOut,
    DraftUpdate,
    IntakeState,
    MediaCreate,
    MediaOut,
    StartIn,
    SubmissionOut,
    SubmitIn,
    SubmitResult,
)
from app.services import careers
from app.services.ai.router import RouterDep
from app.services.intake import access, drafts, media, pipeline, profile, submit

router = APIRouter(prefix="/candidate", tags=["applying by describing your experience"])


class PartTooLarge(AppError):
    status_code = 413
    code = "part_too_large"


async def _part(request: Request) -> bytes:
    """One part's bytes, never more than a part can be: the size is checked before and while reading."""
    limit = drafts.PART_BYTES
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise PartTooLarge("That part is larger than a part can be.")
    received = bytearray()
    async for chunk in request.stream():
        received += chunk
        if len(received) > limit:
            raise PartTooLarge("That part is larger than a part can be.")
    return bytes(received)


@router.get("/jobs/{job_id}/intake", response_model=IntakeState, summary="Can I apply by describing my experience?")
async def state(
    job_id: UUID, session: SessionDep, candidate: CurrentCandidateDep, model_router: RouterDep
) -> IntakeState:
    """Whether this job takes applications this way, the limits, and the application in progress if there is one.
    404 job_not_found unless the job is on the board."""
    return await drafts.state(session, model_router, candidate, job_id)


@router.post(
    "/jobs/{job_id}/intake", response_model=DraftOut, status_code=201, summary="Start, or pick up, an application"
)
async def start(
    job_id: UUID, body: StartIn, session: SessionDep, candidate: CurrentCandidateDep, model_router: RouterDep
) -> DraftOut:
    """Choose how to answer (video, voice or text) and agree to how the answer is used; to be recorded as well
    for video or voice. Starting again returns the same draft. 409 guided_not_available, job_closed or
    already_applied; 422 processing_consent_required or recording_consent_required."""
    return await drafts.start(session, model_router, candidate, job_id, body)


@router.get("/intake/{draft_id}", response_model=DraftOut, summary="The application in progress")
async def read(
    draft_id: UUID, session: SessionDep, candidate: CurrentCandidateDep, model_router: RouterDep
) -> DraftOut:
    """Everything a refresh needs: what was said, what was read from it, the question to answer now, how far
    reading has got, and what is still missing before it can be sent."""
    return await drafts.read(session, model_router, candidate, draft_id)


@router.patch("/intake/{draft_id}", response_model=DraftOut, summary="Save changes")
async def update(
    draft_id: UUID, body: DraftUpdate, session: SessionDep, candidate: CurrentCandidateDep, model_router: RouterDep
) -> DraftOut:
    """A typed answer, corrections to the examples, examples of your own, skills, contact details. 409 stale_draft
    when another tab saved since `revision`, still_reading while the answer is being read, transcript_exists for
    a typed answer once a recording has been turned into text."""
    return await drafts.update(session, model_router, candidate, draft_id, body)


@router.post("/intake/{draft_id}/media", response_model=MediaOut, status_code=201, summary="Announce a recording")
async def create_media(
    draft_id: UUID, body: MediaCreate, session: SessionDep, candidate: CurrentCandidateDep, storage: MediaStorageDep
) -> MediaOut:
    """Its kind, type, size and length, checked against the limits before a byte is sent. A new recording of the
    same kind replaces the earlier one. 422 unsupported_media, media_too_large, media_too_long, media_too_short
    or recording_consent_required; 429 too_many_uploads; 503 media_storage_unavailable."""
    media.upload_limiter.check(str(candidate.id))
    return drafts.media_out(await media.create(session, storage, candidate, draft_id, body))


@router.put(
    "/intake/{draft_id}/media/{media_id}/parts/{index}", response_model=MediaOut, summary="Send one part of a recording"
)
async def add_part(
    draft_id: UUID,
    media_id: UUID,
    index: int,
    request: Request,
    session: SessionDep,
    candidate: CurrentCandidateDep,
    storage: MediaStorageDep,
) -> MediaOut:
    """The raw bytes of part `index` (parts are `part_bytes` long, the last one shorter), in order. Sending a part
    again replaces it. 409 part_out_of_order says which part is next (`details.next`); 413 part_too_large; 422
    part_size_mismatch or invalid_media (the file isn't what it claims to be); 503 upload_retry."""
    return drafts.media_out(
        await media.add_part(session, storage, candidate, draft_id, media_id, index, await _part(request))
    )


@router.post(
    "/intake/{draft_id}/media/{media_id}/complete", response_model=MediaOut, summary="Finish a recording's upload"
)
async def complete_media(
    draft_id: UUID, media_id: UUID, session: SessionDep, candidate: CurrentCandidateDep, storage: MediaStorageDep
) -> MediaOut:
    """Joins the parts and checks the whole file: its type, its size against what was announced, and its length.
    Asking again once it is ready changes nothing. 409 upload_incomplete; 422 invalid_media or media_too_long."""
    return drafts.media_out(await media.complete(session, storage, candidate, draft_id, media_id))


@router.delete("/intake/{draft_id}/media/{media_id}", status_code=204, summary="Cancel an upload or delete a recording")
async def delete_media(
    draft_id: UUID, media_id: UUID, session: SessionDep, candidate: CurrentCandidateDep, storage: MediaStorageDep
) -> Response:
    await media.remove(session, storage, candidate, draft_id, media_id)
    return Response(status_code=204)


@router.get("/media/{media_id}", summary="Play back your own recording", response_class=Response)
async def play(
    media_id: UUID,
    session: SessionDep,
    candidate: CurrentCandidateDep,
    storage: MediaStorageDep,
    byte_range: Annotated[str | None, Header(alias="Range")] = None,
) -> Response:
    """The candidate's own recording, to them alone, whole or by Range. Never cached, never a link."""
    recording, store = await media.own_recording(session, storage, candidate, media_id)
    served = await media.serve(store, recording, byte_range)
    return Response(served.body, status_code=served.status, headers=served.headers, media_type=served.content_type)


@router.post("/intake/{draft_id}/process", response_model=DraftOut, status_code=202, summary="Read my answer")
async def process(
    draft_id: UUID,
    background: BackgroundTasks,
    session: SessionDep,
    candidate: CurrentCandidateDep,
    model_router: RouterDep,
    storage: MediaStorageDep,
    factory: SessionFactoryDep,
) -> DraftOut:
    """Turn the recording into text and read the details out of it (or out of a typed answer). It runs after this
    answers: `processing` on the draft says how far it has got, so poll GET. Asking twice never starts it twice.
    When no model is available the draft says so (`processing_code`) and the candidate carries on by hand.
    409 processing_consent_required; 429 too_many_requests."""
    draft, attempt = await pipeline.claim(session, candidate, draft_id)
    if attempt is not None:
        background.add_task(pipeline.run, factory, model_router, storage, draft.id, attempt)
    return await drafts.read(session, model_router, candidate, draft_id)


@router.post(
    "/intake/{draft_id}/questions/{question_id}", response_model=DraftOut, summary="Answer or skip a follow-up question"
)
async def answer(
    draft_id: UUID,
    question_id: str,
    body: ClarificationAnswer,
    session: SessionDep,
    candidate: CurrentCandidateDep,
    model_router: RouterDep,
) -> DraftOut:
    """An answer, a skip, or "I don't know / can't share". Skipping costs nothing: the fact simply stays unknown.
    A reply to a question that isn't the current one changes nothing. 422 answer_required."""
    return await drafts.answer_question(
        session, model_router, candidate, draft_id, question_id[:20], body.choice, body.answer
    )


@router.post("/intake/{draft_id}/submit", response_model=SubmitResult, summary="Submit the application")
async def submit_application(
    draft_id: UUID, body: SubmitIn, session: SessionDep, candidate: CurrentCandidateDep, storage: MediaStorageDep
) -> SubmitResult:
    """Freezes what the candidate reviewed as version 1 of their submission and creates the application. Sending
    it twice creates one (already_submitted). 409 stale_draft, job_closed, guided_not_available or
    already_applied; 422 application_incomplete (with what is missing), invalid_resume or availability_required;
    429 too_many_applications."""
    careers.candidate_limiter.check(str(candidate.id))
    return await submit.submit(session, storage, candidate, draft_id, body)


@router.get("/applications/{application_id}/submission", response_model=SubmissionOut, summary="What I submitted")
async def submission(application_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> SubmissionOut:
    """The frozen submission, the state of the recording, and every request a hiring team has made to open it."""
    return await submit.view(session, candidate, application_id)


@router.post("/applications/{application_id}/withdraw", response_model=SubmissionOut, summary="Withdraw my application")
async def withdraw(
    application_id: UUID, session: SessionDep, candidate: CurrentCandidateDep, storage: MediaStorageDep
) -> SubmissionOut:
    """It leaves the hiring team's active list, its recording is deleted and nobody can open one. Withdrawing
    twice changes nothing. 409 cannot_withdraw once the application has been decided."""
    return await submit.withdraw(session, storage, candidate, application_id)


@router.delete("/applications/{application_id}/recording", response_model=SubmissionOut, summary="Delete my recording")
async def delete_recording(
    application_id: UUID, session: SessionDep, candidate: CurrentCandidateDep, storage: MediaStorageDep
) -> SubmissionOut:
    """Deletes the recording and ends any access to it. The details read from it stay with the application.
    409 retention_hold when it has to be kept for a legal reason (it still can't be opened)."""
    return await submit.delete_recording(session, storage, candidate, application_id)


@router.post(
    "/recording-requests/{request_id}/decision", response_model=SubmissionOut, summary="Answer a recording request"
)
async def decide(
    request_id: UUID, body: AccessDecisionIn, session: SessionDep, candidate: CurrentCandidateDep
) -> SubmissionOut:
    """Approve (with `sharing_consent`, a separate agreement from the one to be recorded) or decline. Approval
    lasts a set number of days and can be taken back at any time. 422 sharing_consent_required."""
    grant = await access.decide(
        session, candidate, request_id, approve=body.approve, sharing_consent=body.sharing_consent
    )
    return await submit.view(session, candidate, grant.application_id)


@router.post(
    "/recording-requests/{request_id}/revoke", response_model=SubmissionOut, summary="Take back access to my recording"
)
async def revoke(request_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> SubmissionOut:
    """From the next request on, the recording doesn't open for the hiring team."""
    grant = await access.revoke(session, candidate, request_id)
    return await submit.view(session, candidate, grant.application_id)


@router.get("/career-profile", response_model=CareerProfileOut, summary="My career profile")
async def career_profile(session: SessionDep, candidate: CurrentCandidateDep) -> CareerProfileOut:
    """The examples confirmed in earlier applications, kept so the next one starts from them. Only the candidate
    sees it; an employer sees only what a submitted application included."""
    return await profile.get(session, candidate)


@router.put("/career-profile", response_model=CareerProfileOut, summary="Change my career profile")
async def update_career_profile(
    body: CareerProfileUpdate, session: SessionDep, candidate: CurrentCandidateDep
) -> CareerProfileOut:
    return await profile.update(session, candidate, body)


@router.delete("/career-profile", status_code=204, summary="Delete my career profile")
async def delete_career_profile(session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    """Applications already submitted keep what they included."""
    await profile.remove(session, candidate)
    return Response(status_code=204)
