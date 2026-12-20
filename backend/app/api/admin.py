"""Hirvello's admin portal: organizations, their approval and their invitations. Platform admins only
(users.is_platform_admin), enforced for every route here by router.py. See services/organization_service.py."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from app.core.dependencies import EmailProviderDep, PlatformAdminDep, SessionDep, SupabaseAdminDep
from app.core.enums import UserRole
from app.schemas.invitations import (
    AuditEntry,
    InvitationCreate,
    InvitationCreated,
    InvitationRead,
    MemberRead,
    MemberUpdate,
    OrganizationCreate,
    OrganizationDetail,
    OrganizationRead,
    OrganizationUpdate,
)
from app.services import invitation_service, organization_service
from app.services.organization_service import PLATFORM_ADMIN

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/organizations", response_model=list[OrganizationRead], summary="Every organization")
async def list_organizations(session: SessionDep) -> list[OrganizationRead]:
    return await organization_service.list_organizations(session)


@router.post("/organizations", response_model=OrganizationRead, status_code=201, summary="Onboard an organization")
async def create_organization(
    body: OrganizationCreate, admin: PlatformAdminDep, session: SessionDep
) -> OrganizationRead:
    """A recruiting organization's workspace after its demo: pending while it's verified, or active."""
    return await organization_service.create(session, admin, body)


@router.get("/organizations/{company_id}", response_model=OrganizationDetail, summary="One organization")
async def get_organization(company_id: UUID, session: SessionDep) -> OrganizationDetail:
    return await organization_service.detail(session, company_id)


@router.patch("/organizations/{company_id}", response_model=OrganizationRead, summary="Approve, suspend or verify")
async def update_organization(
    company_id: UUID, body: OrganizationUpdate, admin: PlatformAdminDep, session: SessionDep
) -> OrganizationRead:
    return await organization_service.update(session, admin, company_id, body)


@router.post(
    "/organizations/{company_id}/invitations",
    response_model=InvitationCreated,
    status_code=201,
    summary="Invite someone to an organization",
)
async def invite(
    company_id: UUID,
    body: InvitationCreate,
    admin: PlatformAdminDep,
    session: SessionDep,
    email: EmailProviderDep,
    supabase: SupabaseAdminDep,
) -> InvitationCreated:
    """An invitation to join as a recruiter or an admin. The token comes back this once, to pass on if it couldn't be
    emailed (delivery: not_sent)."""
    company = await organization_service.get_company(session, company_id)
    created = await invitation_service.create(
        session,
        company=company,
        email=str(body.email),
        role=UserRole(body.role),
        full_name=body.full_name,
        inviter=admin,
        inviter_role=PLATFORM_ADMIN,
        email_provider=email,
        supabase_admin=supabase,
    )
    return InvitationCreated(
        invitation=invitation_service.present(created.invitation),
        token=created.token,
        link=created.link,
        delivery=created.delivery,
    )


@router.post("/invitations/{invitation_id}/revoke", response_model=InvitationRead, summary="Withdraw an invitation")
async def revoke_invitation(invitation_id: UUID, admin: PlatformAdminDep, session: SessionDep) -> InvitationRead:
    return await invitation_service.revoke(session, invitation_id, actor=admin, actor_role=PLATFORM_ADMIN)


@router.patch("/members/{user_id}", response_model=MemberRead, summary="Suspend or restore someone's access")
async def update_member(user_id: UUID, body: MemberUpdate, admin: PlatformAdminDep, session: SessionDep) -> MemberRead:
    return await organization_service.set_member_disabled(session, admin, user_id, body.disabled)


@router.get("/audit", response_model=list[AuditEntry], summary="Administrative events")
async def audit_trail(session: SessionDep, limit: Annotated[int, Query(ge=1, le=500)] = 100) -> list[AuditEntry]:
    return await organization_service.audit_trail(session, limit)
