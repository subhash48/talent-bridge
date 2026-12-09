"""Hirvello Gigs: public discovery (no sign-in), and everything a signed-in person does with their own candidate
account: post requests, respond, talk, choose someone, report and block. Posting is never needed to apply for
jobs, and gigs never give anyone access to an employer's workspace.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response

from app.core.dependencies import AIProviderDep, CurrentCandidateDep, SessionDep
from app.schemas.gigs import (
    CATEGORY_LABELS,
    BlockIn,
    BlockOut,
    CloseIn,
    GigCreate,
    GigDetail,
    GigDraft,
    GigDraftRequest,
    GigPage,
    GigQuery,
    GigSummary,
    GigUpdate,
    MessageIn,
    ReportIn,
    ResponseCreate,
    ResponseOut,
    ResponseStatusIn,
    Thread,
)
from app.services.gigs import drafts, service

public = APIRouter(prefix="/gigs", tags=["gigs"])
router = APIRouter(prefix="/candidate", tags=["candidate gigs"])


@public.get("/categories", summary="Gig categories")
async def categories() -> list[dict[str, str]]:
    return [{"value": value, "label": label} for value, label in CATEGORY_LABELS.items()]


@public.get("", response_model=GigPage, summary="Find gigs")
async def find(query: Annotated[GigQuery, Query()], session: SessionDep) -> GigPage:
    """Listed requests, newest first. People are shown by first name and last initial; never contact details."""
    return await service.search(session, query)


@public.get("/{gig_id}", response_model=GigDetail, summary="A gig")
async def one(gig_id: UUID, session: SessionDep) -> GigDetail:
    """404 gig_not_found unless it's listed."""
    return await service.detail(session, gig_id)


# Signed in: the routes with fixed paths come before /gigs/{gig_id}.


@router.get("/gigs/browse", response_model=GigPage, summary="Find gigs, signed in")
async def browse(query: Annotated[GigQuery, Query()], session: SessionDep, candidate: CurrentCandidateDep) -> GigPage:
    """Like GET /gigs, without requests from people you've blocked or who blocked you."""
    return await service.search(session, query, candidate)


@router.post("/gigs/draft", response_model=GigDraft, summary="Draft a request from your own words")
async def draft(
    body: GigDraftRequest, session: SessionDep, candidate: CurrentCandidateDep, provider: AIProviderDep
) -> GigDraft:
    """A draft to review and edit; nothing is posted. problems says why it couldn't be posted as it is."""
    result = await drafts.draft(session, provider, body.text, candidate.user_id)
    await session.commit()
    return result


@router.get("/gigs", response_model=list[GigDetail], summary="My requests")
async def mine(session: SessionDep, candidate: CurrentCandidateDep) -> list[GigDetail]:
    return await service.my_gigs(session, candidate)


@router.post("/gigs", response_model=GigDetail, status_code=201, summary="Create a request")
async def create(body: GigCreate, session: SessionDep, candidate: CurrentCandidateDep) -> GigDetail:
    """Saved as a draft. 422 gig_not_allowed with the reasons (services for children, restricted services, contact
    details in the text, shouting); 429 after ten a day."""
    return await service.create(session, candidate, body)


@router.get("/gigs/{gig_id}", response_model=GigDetail, summary="A gig, signed in")
async def view(gig_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> GigDetail:
    """Listed requests, and any of your own in any state (with its response count and any moderation note)."""
    return await service.detail(session, gig_id, candidate)


@router.patch("/gigs/{gig_id}", response_model=GigDetail, summary="Edit my request")
async def edit(gig_id: UUID, body: GigUpdate, session: SessionDep, candidate: CurrentCandidateDep) -> GigDetail:
    return await service.update(session, candidate, gig_id, body)


@router.post("/gigs/{gig_id}/publish", response_model=GigDetail, summary="Publish my request")
async def publish(gig_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> GigDetail:
    """Listed at once, or held for review when its budget is unusual. 409 duplicate_gig for the same request twice."""
    return await service.publish(session, candidate, gig_id)


@router.post("/gigs/{gig_id}/close", response_model=GigDetail, summary="Close my request")
async def close(gig_id: UUID, body: CloseIn, session: SessionDep, candidate: CurrentCandidateDep) -> GigDetail:
    return await service.close(session, candidate, gig_id, body)


@router.get("/gigs/{gig_id}/responses", response_model=list[ResponseOut], summary="Responses to my request")
async def responses(gig_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> list[ResponseOut]:
    return await service.responses_to(session, candidate, gig_id)


@router.post("/gigs/{gig_id}/responses", response_model=ResponseOut, status_code=201, summary="Respond to a request")
async def respond(
    gig_id: UUID, body: ResponseCreate, session: SessionDep, candidate: CurrentCandidateDep
) -> ResponseOut:
    """409 already_responded or own_gig; 422 contact_details; 429 after twenty an hour."""
    return await service.respond(session, candidate, gig_id, body)


@router.get("/gig-responses", response_model=list[ResponseOut], summary="My responses")
async def my_responses(session: SessionDep, candidate: CurrentCandidateDep) -> list[ResponseOut]:
    return await service.my_responses(session, candidate)


@router.patch("/gig-responses/{response_id}", response_model=ResponseOut, summary="Shortlist, select or decline")
async def set_status(
    response_id: UUID, body: ResponseStatusIn, session: SessionDep, candidate: CurrentCandidateDep
) -> ResponseOut:
    """The request's owner only."""
    return await service.set_status(session, candidate, response_id, body)


@router.post("/gig-responses/{response_id}/withdraw", response_model=ResponseOut, summary="Withdraw my response")
async def withdraw(response_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> ResponseOut:
    return await service.withdraw(session, candidate, response_id)


@router.get("/gig-responses/{response_id}/messages", response_model=Thread, summary="The conversation")
async def thread(response_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Thread:
    """Only the requester and the responder can read it."""
    return await service.thread(session, candidate, response_id)


@router.post("/gig-responses/{response_id}/messages", response_model=Thread, status_code=201, summary="Send a message")
async def send(response_id: UUID, body: MessageIn, session: SessionDep, candidate: CurrentCandidateDep) -> Thread:
    """409 messages_off when either has blocked the other or the conversation is closed."""
    return await service.send(session, candidate, response_id, body)


@router.post("/gig-reports", summary="Report a request or a response")
async def report(body: ReportIn, session: SessionDep, candidate: CurrentCandidateDep) -> dict[str, str]:
    return await service.report(session, candidate, body)


@router.get("/gig-blocks", response_model=list[BlockOut], summary="People I've blocked")
async def blocks(session: SessionDep, candidate: CurrentCandidateDep) -> list[BlockOut]:
    return await service.blocks(session, candidate)


@router.post("/gig-blocks", response_model=list[BlockOut], status_code=201, summary="Block the other person")
async def block(body: BlockIn, session: SessionDep, candidate: CurrentCandidateDep) -> list[BlockOut]:
    return await service.block(session, candidate, body.response_id)


@router.delete("/gig-blocks/{block_id}", response_model=list[BlockOut], summary="Unblock")
async def unblock(block_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> list[BlockOut]:
    return await service.unblock(session, candidate, block_id)


@router.get("/saved-gigs", response_model=list[GigSummary], summary="My saved requests")
async def saved(session: SessionDep, candidate: CurrentCandidateDep) -> list[GigSummary]:
    return await service.saved(session, candidate)


@router.put("/saved-gigs/{gig_id}", status_code=204, summary="Save a request")
async def save(gig_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await service.save(session, candidate, gig_id)
    return Response(status_code=204)


@router.delete("/saved-gigs/{gig_id}", status_code=204, summary="Unsave a request")
async def unsave(gig_id: UUID, session: SessionDep, candidate: CurrentCandidateDep) -> Response:
    await service.unsave(session, candidate, gig_id)
    return Response(status_code=204)
