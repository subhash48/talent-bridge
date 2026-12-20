"""Accounts people make for themselves: a candidate account, or a small business's workspace.

Signed in with Supabase Auth (which keeps the password and verifies the email), but not yet linked to
anything in Hirvello, so these take a valid access token rather than a Hirvello account.
"""

from fastapi import APIRouter, Request

from app.api.auth import current_user_read
from app.core.dependencies import ClaimsDep, SessionDep
from app.core.rate_limit import client_address
from app.schemas.accounts import AccountStatus, CandidateSignup, WorkspaceSetup
from app.schemas.user import CurrentUserRead
from app.services import signup_service

router = APIRouter(prefix="/accounts", tags=["auth"])


@router.get("/status", response_model=AccountStatus, summary="What this sign-in is in Hirvello")
async def account_status(claims: ClaimsDep, session: SessionDep) -> AccountStatus:
    """Whether the email is verified, and whether it's a candidate's or an employer's account yet."""
    return await signup_service.status(session, claims)


@router.post("/candidate", response_model=CurrentUserRead, summary="Create my candidate account")
async def create_candidate_account(body: CandidateSignup, claims: ClaimsDep, session: SessionDep) -> CurrentUserRead:
    """For a verified email (403 email_not_verified until then). Any applications already made with it are
    in the portal at once; the same request again changes nothing. 409 staff_email for an employer's
    address."""
    user = await signup_service.create_candidate(session, claims, body)
    return await current_user_read(session, user)


@router.post("/workspace", response_model=CurrentUserRead, summary="Create my small business's workspace")
async def create_workspace(
    body: WorkspaceSetup, claims: ClaimsDep, session: SessionDep, request: Request
) -> CurrentUserRead:
    """A new, empty Simple Hire workspace for a verified email, with them as its admin. Small businesses only:
    403 recruiters_by_invitation for the full recruiting workspace, which Hirvello sets up after a demo and joins by
    invitation. 409 candidate_email for a candidate's address, 422 terms_required until the posting rules are
    agreed, 429 too_many_workspaces for many from one address."""
    user = await signup_service.create_workspace(session, claims, body, client_address(request))
    return await current_user_read(session, user)
