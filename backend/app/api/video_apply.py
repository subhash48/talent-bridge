"""Applying on video to an employer's questions (services/video_apply): signed in from the candidate portal, or as a
guest from the job board. Both take the same routes for the application in progress; only who it is differs:

    /candidate/...   the signed-in candidate (require_candidate); their own drafts only
    /careers/...     a guest: the draft named in the path, opened by the X-Application-Token its start returned

Anyone else's draft, recording or question answers 404 as if it didn't exist. A recording is uploaded in parts
(PUT .../parts/{n}, the raw bytes) and read back only through GET .../media/{id}, never by a link.

Every route answers 404 job_not_found / 409 video_not_available unless the service has video applications switched
on (VIDEO_APPLICATIONS_ENABLED) and the job has questions."""

from collections.abc import Awaitable, Callable
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Header, Request, Response

from app.api.candidate_intake import _part
from app.core.dependencies import (
    CurrentCandidateDep,
    EmailProviderDep,
    SessionDep,
    SessionFactoryDep,
    SupabaseAdminDep,
    get_current_candidate,
)
from app.core.rate_limit import client_address
from app.integrations.media_storage import MediaStorageDep
from app.models import Candidate
from app.schemas.intake import MediaCreate, MediaOut
from app.schemas.video_apply import (
    DraftPatch,
    GuestStartIn,
    GuestStartOut,
    StartIn,
    SubmitIn,
    SubmitOut,
    VideoDraftOut,
    VideoState,
)
from app.services import careers
from app.services.ai.router import RouterDep
from app.services.intake import drafts, media
from app.services.video_apply import flow, guests, reading, recordings, submit

candidate_router = APIRouter(prefix="/candidate", tags=["video applications"])
guest_router = APIRouter(prefix="/careers", tags=["video applications"])


async def guest_candidate(
    draft_id: UUID,
    session: SessionDep,
    token: Annotated[str | None, Header(alias=guests.TOKEN_HEADER)] = None,
) -> Candidate:
    return await guests.candidate_for(session, draft_id, token)


def _draft_routes(router: APIRouter, who: Callable[..., Awaitable[Candidate]]) -> None:
    Who = Annotated[Candidate, Depends(who)]

    @router.get("/video-applications/{draft_id}", response_model=VideoDraftOut, summary="The application in progress")
    async def read_draft(draft_id: UUID, session: SessionDep, candidate: Who, model_router: RouterDep) -> VideoDraftOut:
        """Everything a refresh needs: each question with its recording, what was said, what was read from it, and
        what is still missing before it can be sent."""
        return await flow.read(session, model_router, candidate, draft_id)

    @router.patch("/video-applications/{draft_id}", response_model=VideoDraftOut, summary="Save changes")
    async def change_draft(
        draft_id: UUID,
        body: DraftPatch,
        background: BackgroundTasks,
        session: SessionDep,
        candidate: Who,
        model_router: RouterDep,
        storage: MediaStorageDep,
        factory: SessionFactoryDep,
    ) -> VideoDraftOut:
        """Contact details, their own wording of an answer (kept beside what they said, marked as theirs), facts
        taken out, an accommodation, or (with the written-answers accommodation) a written answer, which is then
        read. 409 stale_draft when another tab saved since `revision`."""
        view, reread = await flow.update(session, model_router, candidate, draft_id, body)
        scheduled = False
        for question_id in reread:
            attempt = await reading.claim(session, candidate, draft_id, question_id)
            if attempt is not None:
                background.add_task(reading.run, factory, model_router, storage, draft_id, question_id, attempt)
                scheduled = True
        return await flow.read(session, model_router, candidate, draft_id) if scheduled else view

    @router.post(
        "/video-applications/{draft_id}/answers/{question_id}/media",
        response_model=MediaOut,
        status_code=201,
        summary="Announce a recording of one answer",
    )
    async def announce(
        draft_id: UUID,
        question_id: str,
        body: MediaCreate,
        session: SessionDep,
        candidate: Who,
        storage: MediaStorageDep,
    ) -> MediaOut:
        """Its kind, type, size and length, checked against the answer's limit before a byte is sent. A new picture
        replaces the question's earlier take. 422 unsupported_media, media_too_large, media_too_long, media_too_short
        or recording_consent_required; 409 method_mismatch; 429 too_many_uploads."""
        media.upload_limiter.check(str(candidate.id))
        return drafts.media_out(await recordings.create(session, storage, candidate, draft_id, question_id[:8], body))

    @router.put(
        "/video-applications/{draft_id}/media/{media_id}/parts/{index}",
        response_model=MediaOut,
        summary="Send one part of a recording",
    )
    async def send_part(
        draft_id: UUID,
        media_id: UUID,
        index: int,
        request: Request,
        session: SessionDep,
        candidate: Who,
        storage: MediaStorageDep,
    ) -> MediaOut:
        await flow.own(session, candidate, draft_id)
        return drafts.media_out(
            await media.add_part(
                session, storage, candidate, draft_id, media_id, index, await _part(request), questions=True
            )
        )

    @router.post(
        "/video-applications/{draft_id}/media/{media_id}/complete",
        response_model=VideoDraftOut,
        summary="Finish a recording's upload",
    )
    async def finish(
        draft_id: UUID,
        media_id: UUID,
        background: BackgroundTasks,
        session: SessionDep,
        candidate: Who,
        storage: MediaStorageDep,
        model_router: RouterDep,
        factory: SessionFactoryDep,
    ) -> VideoDraftOut:
        """Checks the whole file against the answer's limit. Once the sound is up, it is turned into text and read
        after this answers: the answer's `processing` says how far it has got, so poll GET."""
        done, question_id = await recordings.complete(session, storage, candidate, draft_id, media_id)
        if done.kind == "audio" and question_id is not None:
            attempt = await reading.claim(session, candidate, draft_id, question_id)
            if attempt is not None:
                background.add_task(reading.run, factory, model_router, storage, draft_id, question_id, attempt)
        return await flow.read(session, model_router, candidate, draft_id)

    @router.delete(
        "/video-applications/{draft_id}/answers/{question_id}",
        response_model=VideoDraftOut,
        summary="Delete an answer's recording to record it again",
    )
    async def delete_answer(
        draft_id: UUID,
        question_id: str,
        session: SessionDep,
        candidate: Who,
        storage: MediaStorageDep,
        model_router: RouterDep,
    ) -> VideoDraftOut:
        await recordings.remove_answer(session, storage, candidate, draft_id, question_id[:8])
        return await flow.read(session, model_router, candidate, draft_id)

    @router.post(
        "/video-applications/{draft_id}/answers/{question_id}/process",
        response_model=VideoDraftOut,
        status_code=202,
        summary="Read an answer again",
    )
    async def process_answer(
        draft_id: UUID,
        question_id: str,
        background: BackgroundTasks,
        session: SessionDep,
        candidate: Who,
        storage: MediaStorageDep,
        model_router: RouterDep,
        factory: SessionFactoryDep,
    ) -> VideoDraftOut:
        """After a failure, or when no model was available: try again. Asking twice never starts it twice.
        429 too_many_requests."""
        attempt = await reading.claim(session, candidate, draft_id, question_id[:8])
        if attempt is not None:
            background.add_task(reading.run, factory, model_router, storage, draft_id, question_id[:8], attempt)
        return await flow.read(session, model_router, candidate, draft_id)

    @router.get(
        "/video-applications/{draft_id}/media/{media_id}", summary="Play back an answer", response_class=Response
    )
    async def play(
        draft_id: UUID,
        media_id: UUID,
        session: SessionDep,
        candidate: Who,
        storage: MediaStorageDep,
        byte_range: Annotated[str | None, Header(alias="Range")] = None,
    ) -> Response:
        """One of this application's own recordings, to its candidate alone, whole or by Range. Never cached."""
        draft = await flow.own(session, candidate, draft_id, open_only=False)
        row, store = await recordings.playback(session, storage, candidate, draft, media_id)
        served = await media.serve(store, row, byte_range)
        return Response(served.body, status_code=served.status, headers=served.headers, media_type=served.content_type)

    @router.post("/video-applications/{draft_id}/submit", response_model=SubmitOut, summary="Send the application")
    async def send(
        draft_id: UUID,
        body: SubmitIn,
        session: SessionDep,
        candidate: Who,
        storage: MediaStorageDep,
        admin: SupabaseAdminDep,
        mailer: EmailProviderDep,
    ) -> SubmitOut:
        """Freezes the answers as reviewed and creates the application. Sending twice makes one. 422
        confirmation_required or application_incomplete (with what is missing); 409 stale_draft, job_closed,
        video_not_available or already_applied; 429 too_many_applications."""
        careers.candidate_limiter.check(str(candidate.id))
        return await submit.submit(session, storage, candidate, draft_id, body, admin=admin, mailer=mailer)


# Signed in


@candidate_router.get(
    "/jobs/{job_id}/video-application", response_model=VideoState, summary="Can I apply to this job on video?"
)
async def candidate_state(
    job_id: UUID, session: SessionDep, candidate: CurrentCandidateDep, model_router: RouterDep
) -> VideoState:
    return await flow.state(session, model_router, candidate, job_id)


@candidate_router.post(
    "/jobs/{job_id}/video-application",
    response_model=VideoDraftOut,
    status_code=201,
    summary="Start a video application",
)
async def candidate_start(
    job_id: UUID,
    body: StartIn,
    session: SessionDep,
    candidate: CurrentCandidateDep,
    model_router: RouterDep,
    storage: MediaStorageDep,
) -> VideoDraftOut:
    """Agree to how the answers are used and to being recorded, and give a phone number. Starting again returns the
    same draft. 409 video_not_available, job_closed or already_applied; 422 processing_consent_required or
    recording_consent_required."""
    return await flow.start(session, model_router, storage, candidate, job_id, body)


_draft_routes(candidate_router, get_current_candidate)


# A guest


@guest_router.get(
    "/jobs/{job_id}/video-application", response_model=VideoState, summary="Does this job take video applications?"
)
async def guest_state(job_id: UUID, session: SessionDep) -> VideoState:
    """The questions applicants answer, shown before anything is recorded, and the limits."""
    return await flow.state(session, None, None, job_id)


@guest_router.post(
    "/jobs/{job_id}/video-application",
    response_model=GuestStartOut,
    status_code=201,
    summary="Start a video application without an account",
)
async def guest_start(
    job_id: UUID,
    body: GuestStartIn,
    request: Request,
    session: SessionDep,
    model_router: RouterDep,
    storage: MediaStorageDep,
) -> GuestStartOut:
    """Full name, email and phone, and the two consents. Returns the draft and its token (shown once). 409
    sign_in_required when the email has a Hirvello account that has been used; 422 email_not_accepted for a staff
    email; 429 too_many_applications."""
    careers.limiter.check(client_address(request))
    return await guests.start(session, model_router, storage, job_id, body)


_draft_routes(guest_router, guest_candidate)
