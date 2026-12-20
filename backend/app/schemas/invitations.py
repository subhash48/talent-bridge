"""Invitations to a workspace (migration 029) and Hirvello's admin portal (api/admin.py, api/invitations.py).
Mirrors frontend/types/access.ts."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import EmailStr, Field

from app.core.enums import CompanyStatus, UserRole, WorkspaceMode
from app.schemas.common import APIModel, OptionalText, OptionalURL, Timestamp

InvitationState = Literal["open", "accepted", "expired", "revoked"]
Delivery = Literal["email", "supabase", "not_sent"]
InvitedRole = Literal["recruiter", "admin"]


class InvitationPreview(APIModel):
    """What an invitation link is for, before anyone signs in: shown on /invite/<token> to whoever holds the link."""

    organization: str
    email: str
    role: UserRole
    state: InvitationState
    expires_at: Timestamp
    organization_status: CompanyStatus


class InvitationAccept(APIModel):
    token: Annotated[str, Field(min_length=20, max_length=200)]
    full_name: OptionalText(100) = None  # their name, when they don't have a Hirvello account yet


class InvitationRead(APIModel):
    """An invitation as the people who manage a workspace see it. Never the token."""

    id: UUID
    email: str
    full_name: str
    role: UserRole
    state: InvitationState
    created_at: Timestamp
    expires_at: Timestamp
    accepted_at: Timestamp | None = None
    revoked_at: Timestamp | None = None


class InvitationCreate(APIModel):
    email: EmailStr
    full_name: OptionalText(100) = None
    role: InvitedRole = "recruiter"


class TeamInvitationCreate(APIModel):
    """A workspace admin inviting someone to their own team: always as a recruiter."""

    email: EmailStr
    full_name: OptionalText(100) = None


class InvitationCreated(APIModel):
    """A new invitation. `token` is the link's secret, shown this once so whoever made it can pass it on; only its
    hash is kept. `link` is the address on the configured site (FRONTEND_URL); `delivery` says whether it was emailed."""

    invitation: InvitationRead
    token: str
    link: str
    delivery: Delivery


class MemberRead(APIModel):
    id: UUID
    email: str
    full_name: str
    role: UserRole
    signed_in: bool  # linked to a Supabase sign-in
    disabled: bool


class OrganizationRead(APIModel):
    id: UUID
    name: str
    slug: str
    mode: WorkspaceMode
    status: CompanyStatus
    verified: bool
    members_can_invite: bool
    location: str | None = None
    website: str | None = None
    members: int = 0
    open_invitations: int = 0
    created_at: Timestamp


class OrganizationDetail(OrganizationRead):
    people: list[MemberRead] = []
    invitations: list[InvitationRead] = []


class OrganizationCreate(APIModel):
    """A recruiting organization Hirvello is onboarding after its demo. Pending while it's verified, or active."""

    name: Annotated[str, Field(min_length=1, max_length=120)]
    location: OptionalText(200) = None
    website: OptionalURL = None
    status: Literal["pending", "active"] = "pending"


class OrganizationUpdate(APIModel):
    """Only the fields sent change. Each change is in the audit trail."""

    status: CompanyStatus | None = None
    verified: bool | None = None
    members_can_invite: bool | None = None
    mode: WorkspaceMode | None = None


class MemberUpdate(APIModel):
    disabled: bool


class AuditEntry(APIModel):
    id: UUID
    action: str
    actor: str | None = None  # the person's email, for Hirvello's own staff reading the trail
    actor_role: str
    entity_type: str
    entity_id: UUID | None = None
    organization: str | None = None
    details: dict[str, object] = {}
    created_at: Timestamp


def invitation_state(
    accepted_at: datetime | None, revoked_at: datetime | None, expires_at: datetime, now: datetime
) -> InvitationState:
    if accepted_at is not None:
        return "accepted"
    if revoked_at is not None:
        return "revoked"
    return "expired" if expires_at <= now else "open"
