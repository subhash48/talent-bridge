"""Invitation links (/invite/<token> on the website): what one is for, and accepting it.

The preview needs no sign-in, only the link's token (a 256-bit secret), and is limited per address so nobody can
try tokens. Accepting needs a sign-in that proves the invited address; it then joins the workspace as the
invitation's role (services/invitation_service.py).
"""

from fastapi import APIRouter, Request

from app.api.auth import current_user_read
from app.core.dependencies import ClaimsDep, SessionDep
from app.core.rate_limit import RateLimiter, client_address
from app.schemas.invitations import InvitationAccept, InvitationPreview
from app.schemas.user import CurrentUserRead
from app.services import invitation_service

router = APIRouter(prefix="/invitations", tags=["auth"])

lookups = RateLimiter(30, 60, "Too many invitation links tried from here. Wait a minute, then try again.")


@router.get("/{token}", response_model=InvitationPreview, summary="What an invitation link is for")
async def preview_invitation(token: str, session: SessionDep, request: Request) -> InvitationPreview:
    """The organization, the address and the role, and whether it can still be used (open, accepted, expired or
    revoked). 404 invitation_not_found for a token that was never issued."""
    lookups.check(client_address(request))
    return await invitation_service.preview(session, token)


@router.post("/accept", response_model=CurrentUserRead, summary="Accept an invitation")
async def accept_invitation(
    body: InvitationAccept, claims: ClaimsDep, session: SessionDep, request: Request
) -> CurrentUserRead:
    """Join the workspace with the signed-in, verified address the invitation was sent to. 410 invitation_used,
    invitation_expired or invitation_revoked; 403 invitation_wrong_email or email_not_verified; 409 when the address
    is a candidate's or another workspace's."""
    lookups.check(client_address(request))
    user = await invitation_service.accept(session, claims, body.token, body.full_name)
    return await current_user_read(session, user)
