"""Invitations: the only way into a recruiting team's workspace (migration 029).

Recruiting teams don't sign themselves up. After a demo, a Hirvello platform admin verifies the organization, makes
or activates its workspace and invites its people (api/admin.py); a workspace admin may invite their own team only
when Hirvello allows it (companies.members_can_invite, api/workspace.py), and only as recruiters.

An invitation is for one workspace, one email address and one role. Its link carries a random 256-bit token; the
database keeps only the token's SHA-256, so nothing stored can be used to accept it. It works:

- once: accepting claims it with a conditional UPDATE, so two tabs (or two people) can't both use it;
- until it expires (INVITATION_TTL_HOURS, a week by default), and not after it's revoked or replaced;
- only for a sign-in that proves the same address (Supabase verified it, or Google did): signing in with Google or a
  password never gives anyone a workspace by itself, and a link forwarded to someone else is no use to them;
- only for an address that isn't already a candidate's or another workspace's.

Accepting links the sign-in to a users row with the invitation's company and role, made here. Nothing the browser
sends decides either. Every invitation made, revoked and accepted is in the audit trail.
"""

import hashlib
import logging
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import limits
from app.core.config import settings
from app.core.enums import CompanyStatus, UserRole
from app.core.errors import ConflictError, ForbiddenError, GoneError, NotFoundError
from app.core.security import TokenClaims
from app.integrations.email import EmailProvider, OutboundEmail
from app.integrations.supabase_admin import AuthUserExists, SupabaseAdmin, SupabaseAdminError
from app.models import Candidate, Company, User, WorkspaceInvitation
from app.models.base import utcnow
from app.schemas.invitations import Delivery, InvitationPreview, InvitationRead, invitation_state
from app.services import account_service, audit

logger = logging.getLogger(__name__)

NOT_FOUND = "This invitation link isn't valid. Check you opened the whole link from your email."
USED = "This invitation has already been used. Sign in with the email address it was sent to."
EXPIRED = "This invitation has expired. Ask whoever invited you to send a new one."
REVOKED = "This invitation was withdrawn. Ask whoever invited you to send a new one."
NOT_VERIFIED = "Verify your email address first: open the link we sent you, then accept the invitation."
CANDIDATE_ADDRESS = (
    "This email address has a candidate account on Hirvello. Recruiters join with their work email address."
)
OTHER_WORKSPACE = (
    "This email address already belongs to another workspace on Hirvello. Use a different work email, or contact "
    "Hirvello support."
)
LINKED_ELSEWHERE = "This email address is already linked to another sign-in. Contact Hirvello support."
ALREADY_MEMBER = "This person is already a member of this workspace."
CLOSED = "This workspace is closed, so nobody can be invited to it or join it. Contact Hirvello support."


@dataclass(frozen=True)
class CreatedInvitation:
    invitation: WorkspaceInvitation
    token: str
    link: str
    delivery: Delivery


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def present(invitation: WorkspaceInvitation) -> InvitationRead:
    return InvitationRead(
        id=invitation.id,
        email=invitation.email,
        full_name=invitation.full_name,
        role=invitation.role,
        state=invitation_state(invitation.accepted_at, invitation.revoked_at, invitation.expires_at, utcnow()),
        created_at=invitation.created_at,
        expires_at=invitation.expires_at,
        accepted_at=invitation.accepted_at,
        revoked_at=invitation.revoked_at,
    )


def invitation_link(token: str, site: str | None = None) -> str:
    return f"{(site or settings.frontend_url).rstrip('/')}/invite/{token}"


async def create(
    session: AsyncSession,
    *,
    company: Company,
    email: str,
    role: UserRole,
    full_name: str | None,
    inviter: User | None,
    inviter_role: str,
    email_provider: EmailProvider,
    supabase_admin: SupabaseAdmin | None,
) -> CreatedInvitation:
    """Invite one address to the company's workspace as `role`, replacing any open invitation it already has there,
    and try to email the link. The caller has already decided who may invite to this company, and as what role."""
    email = email.strip().lower()
    if role == UserRole.CANDIDATE:
        raise ForbiddenError("Only recruiters and admins are invited to a workspace.", code="invalid_role")
    if company.status in (CompanyStatus.SUSPENDED, CompanyStatus.REJECTED):
        raise ConflictError(CLOSED, code="workspace_closed")
    # Whether the address is already a candidate's or another workspace's must look past the inviting workspace
    # (core/tenancy.py); a refusal is all it reveals.
    if await session.scalar(
        select(Candidate.id).where(Candidate.email == email).execution_options(all_workspaces=True)
    ):
        raise ConflictError(CANDIDATE_ADDRESS, code="candidate_email")
    user = await session.scalar(select(User).where(User.email == email).execution_options(all_workspaces=True))
    if user is not None and (user.role == UserRole.CANDIDATE or user.company_id not in (None, company.id)):
        raise ConflictError(OTHER_WORKSPACE, code="account_conflict")
    if user is not None and user.company_id == company.id and user.auth_user_id is not None:
        raise ConflictError(ALREADY_MEMBER, code="already_member")
    # A seat for them, unless they already hold one (added before they had a sign-in). Counted with the open
    # invitations, under a lock, so inviting can't overshoot the plan.
    if user is None or user.company_id != company.id:
        await limits.check_can_add_seat(session, company)

    now = utcnow()
    # One open invitation per address and workspace: a new one replaces the last, whose link stops working.
    await session.execute(
        update(WorkspaceInvitation)
        .where(
            WorkspaceInvitation.company_id == company.id,
            WorkspaceInvitation.email == email,
            WorkspaceInvitation.accepted_at.is_(None),
            WorkspaceInvitation.revoked_at.is_(None),
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )
    token = secrets.token_urlsafe(32)
    invitation = WorkspaceInvitation(
        id=uuid.uuid4(),
        company_id=company.id,
        email=email,
        full_name=(full_name or "").strip(),
        role=role,
        token_hash=hash_token(token),
        invited_by=inviter.id if inviter else None,
        created_at=now,
        expires_at=now + timedelta(hours=settings.invitation_ttl_hours),
    )
    session.add(invitation)
    await audit.record(
        session,
        "invitation.created",
        actor=inviter,
        actor_role=inviter_role,
        entity_type="workspace_invitation",
        entity_id=invitation.id,
        company_id=company.id,
        details={"role": role.value, "expires_at": invitation.expires_at.isoformat()},
    )
    await session.commit()
    logger.info("invitations.created invitation=%s company=%s role=%s", invitation.id, company.id, role.value)
    delivery = await _deliver(invitation, company, token, email_provider, supabase_admin)
    return CreatedInvitation(invitation=invitation, token=token, link=invitation_link(token), delivery=delivery)


async def _deliver(
    invitation: WorkspaceInvitation,
    company: Company,
    token: str,
    email_provider: EmailProvider,
    supabase_admin: SupabaseAdmin | None,
) -> Delivery:
    """Email the link: Hirvello's own email when a provider is configured, else Supabase's invitation email (which
    also makes the sign-in, so the person only chooses a password). Neither: "not_sent", and whoever invited passes
    the link on themselves. Never raises: the invitation exists either way."""
    link = invitation_link(token)
    if email_provider.configured:
        result = await email_provider.send(
            OutboundEmail(
                to=invitation.email,
                subject=f"You're invited to {company.name} on Hirvello",
                text=(
                    f"You've been invited to join {company.name}'s hiring workspace on Hirvello as "
                    f"{'an admin' if invitation.role == UserRole.ADMIN else 'a recruiter'}.\n\n"
                    f"Accept the invitation: {link}\n\n"
                    f"Sign in with this email address ({invitation.email}) to accept it. The link works once and "
                    f"expires on {invitation.expires_at:%d %B %Y}. If you weren't expecting it, ignore this email."
                ),
                idempotency_key=f"invitation-{invitation.id}",
            )
        )
        if result.status.value == "sent":
            return "email"
        logger.warning("invitations.email_failed invitation=%s error=%s", invitation.id, result.error)
    if supabase_admin is not None:
        site = settings.frontend_url.rstrip("/")
        try:
            await supabase_admin.invite(
                invitation.email,
                redirect_to=f"{site}/auth/callback?next=/invite/{token}",
                data={"full_name": invitation.full_name, "account_type": "recruiter"},
            )
            return "supabase"
        except AuthUserExists:
            return "not_sent"  # they already have a sign-in; Supabase only invites new ones
        except SupabaseAdminError as exc:
            logger.warning("invitations.supabase_failed invitation=%s error=%s", invitation.id, exc)
    return "not_sent"


async def _find(session: AsyncSession, token: str) -> WorkspaceInvitation:
    invitation = await session.scalar(
        select(WorkspaceInvitation).where(WorkspaceInvitation.token_hash == hash_token(token.strip()))
    )
    if invitation is None:
        raise NotFoundError(NOT_FOUND, code="invitation_not_found")
    return invitation


def _usable(invitation: WorkspaceInvitation) -> None:
    state = invitation_state(invitation.accepted_at, invitation.revoked_at, invitation.expires_at, utcnow())
    if state == "accepted":
        raise GoneError(USED, code="invitation_used")
    if state == "revoked":
        raise GoneError(REVOKED, code="invitation_revoked")
    if state == "expired":
        raise GoneError(EXPIRED, code="invitation_expired")


async def preview(session: AsyncSession, token: str) -> InvitationPreview:
    invitation = await _find(session, token)
    company = await session.get(Company, invitation.company_id)
    assert company is not None
    return InvitationPreview(
        organization=company.name,
        email=invitation.email,
        role=invitation.role,
        state=invitation_state(invitation.accepted_at, invitation.revoked_at, invitation.expires_at, utcnow()),
        expires_at=invitation.expires_at,
        organization_status=company.status,
    )


async def accept(session: AsyncSession, claims: TokenClaims, token: str, full_name: str | None) -> User:
    """Join the invitation's workspace as its role, with the signed-in, verified address it was sent to."""
    invitation = await _find(session, token)
    _usable(invitation)
    account = await account_service.find_auth_account(session, auth_user_id=claims.subject)
    if account is None:
        raise ForbiddenError(NOT_VERIFIED, code="email_not_verified")
    # The address first: someone signed in with another one has nothing to verify here. The preview already shows
    # the invitation's address to whoever holds the link, so naming it tells them nothing new.
    if account.email != invitation.email:
        raise ForbiddenError(
            f"This invitation is for {invitation.email}. Sign in with that email address to accept it.",
            code="invitation_wrong_email",
        )
    if not account.email_verified:
        raise ForbiddenError(NOT_VERIFIED, code="email_not_verified")
    company = await session.get(Company, invitation.company_id)
    assert company is not None
    if company.status in (CompanyStatus.SUSPENDED, CompanyStatus.REJECTED):
        raise ForbiddenError(CLOSED, code=f"workspace_{company.status.value}")

    signed_in = await session.scalar(select(User).where(User.auth_user_id == account.id))
    by_email = await session.scalar(select(User).where(User.email == account.email))
    if signed_in is not None and by_email is not None and signed_in is not by_email:
        raise ConflictError(LINKED_ELSEWHERE, code="account_conflict")
    holder = signed_in or by_email
    if (holder is not None and holder.role == UserRole.CANDIDATE) or await session.scalar(
        select(Candidate.id).where(Candidate.email == account.email)
    ):
        raise ConflictError(CANDIDATE_ADDRESS, code="candidate_email")
    if holder is not None and holder.company_id not in (None, company.id):
        raise ConflictError(OTHER_WORKSPACE, code="account_conflict")
    if holder is not None and holder.auth_user_id not in (None, account.id):
        raise ConflictError(LINKED_ELSEWHERE, code="account_conflict")
    # Joining takes a seat: an invitation made while there was room can't take the workspace past its plan if
    # others joined first. Someone already counted as a member keeps theirs.
    if holder is None or holder.company_id != company.id:
        await limits.check_can_add_seat(session, company, joining=True)

    # Claim it: only one request can, however many arrive at once.
    now = utcnow()
    claimed = await session.execute(
        update(WorkspaceInvitation)
        .where(
            WorkspaceInvitation.id == invitation.id,
            WorkspaceInvitation.accepted_at.is_(None),
            WorkspaceInvitation.revoked_at.is_(None),
            WorkspaceInvitation.expires_at > now,
        )
        .values(accepted_at=now)
        .execution_options(synchronize_session=False)
    )
    if claimed.rowcount != 1:  # type: ignore[attr-defined]
        await session.rollback()
        raise GoneError(USED, code="invitation_used")

    if holder is None:
        name = (full_name or invitation.full_name or account.email.split("@")[0]).strip()
        holder = User(id=uuid.uuid4(), email=account.email, full_name=name, role=invitation.role)
        session.add(holder)
    elif full_name and not holder.full_name:
        holder.full_name = full_name.strip()
    holder.role = invitation.role
    holder.company_id = company.id
    holder.auth_user_id = account.id
    await session.flush()
    await session.execute(
        update(WorkspaceInvitation)
        .where(WorkspaceInvitation.id == invitation.id)
        .values(accepted_user_id=holder.id)
        .execution_options(synchronize_session=False)
    )
    await audit.record(
        session,
        "invitation.accepted",
        actor=holder,
        entity_type="workspace_invitation",
        entity_id=invitation.id,
        company_id=company.id,
        details={"role": invitation.role.value},
    )
    await session.commit()
    logger.info("invitations.accepted invitation=%s user=%s company=%s", invitation.id, holder.id, company.id)
    return holder


async def revoke(session: AsyncSession, invitation_id: uuid.UUID, *, actor: User, actor_role: str) -> InvitationRead:
    """Withdraw an open invitation; its link stops working at once. One already accepted can't be revoked: suspend
    the person instead. In a workspace's own request the session only sees that workspace's invitations."""
    invitation = await session.get(WorkspaceInvitation, invitation_id)
    if invitation is None:
        raise NotFoundError("Invitation not found.", code="invitation_not_found")
    if invitation.accepted_at is not None:
        raise ConflictError("This invitation was already accepted.", code="invitation_used")
    if invitation.revoked_at is None:
        invitation.revoked_at = utcnow()
        await audit.record(
            session,
            "invitation.revoked",
            actor=actor,
            actor_role=actor_role,
            entity_type="workspace_invitation",
            entity_id=invitation.id,
            company_id=invitation.company_id,
        )
        await session.commit()
    return present(invitation)


async def list_for(session: AsyncSession, company_id: uuid.UUID) -> list[InvitationRead]:
    invitations = await session.scalars(
        select(WorkspaceInvitation)
        .where(WorkspaceInvitation.company_id == company_id)
        .order_by(WorkspaceInvitation.created_at.desc())
    )
    return [present(invitation) for invitation in invitations]
