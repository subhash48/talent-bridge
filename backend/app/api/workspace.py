"""The signed-in recruiter's workspace: its company, and inviting its team when Hirvello allows it."""

from uuid import UUID

from fastapi import APIRouter

from app.core.dependencies import EmailProviderDep, SessionDep, SupabaseAdminDep, Workspace, WorkspaceDep
from app.core.enums import UserRole
from app.core.errors import ForbiddenError
from app.schemas.invitations import InvitationCreated, InvitationRead, TeamInvitationCreate
from app.schemas.user import WorkspaceRead, WorkspaceUpdate
from app.services import invitation_service, workspace_service

router = APIRouter(prefix="/workspace", tags=["workspace"])

INVITES_NOT_ALLOWED = (
    "Your team's invitations are sent by Hirvello. Contact Hirvello support to add someone, or ask for your admins to "
    "be allowed to invite."
)


@router.get("", response_model=WorkspaceRead, summary="Your workspace")
async def get_workspace(workspace: WorkspaceDep) -> WorkspaceRead:
    return workspace_service.present(workspace.company, workspace.user)


@router.patch("", response_model=WorkspaceRead, summary="Change your workspace")
async def update_workspace(body: WorkspaceUpdate, workspace: WorkspaceDep, session: SessionDep) -> WorkspaceRead:
    """Admins only (403 admins_only): the company's name and where it is. How it hires (the mode) is Hirvello's to
    change: a different one is refused with 403 mode_change_not_allowed."""
    return await workspace_service.update(session, workspace.company, workspace.user, body)


def _inviter(workspace: Workspace) -> None:
    """An admin of an active recruiting workspace Hirvello lets invite its team (companies.members_can_invite)."""
    if not workspace_service.can_invite(workspace.company, workspace.user):
        raise ForbiddenError(INVITES_NOT_ALLOWED, code="invites_not_allowed")


@router.get("/invitations", response_model=list[InvitationRead], summary="Your team's invitations")
async def list_invitations(workspace: WorkspaceDep, session: SessionDep) -> list[InvitationRead]:
    _inviter(workspace)
    return await invitation_service.list_for(session, workspace.company.id)


@router.post("/invitations", response_model=InvitationCreated, status_code=201, summary="Invite a recruiter")
async def invite(
    body: TeamInvitationCreate,
    workspace: WorkspaceDep,
    session: SessionDep,
    email: EmailProviderDep,
    supabase: SupabaseAdminDep,
) -> InvitationCreated:
    """Invite someone to this workspace as a recruiter. Admins are only made by Hirvello."""
    _inviter(workspace)
    created = await invitation_service.create(
        session,
        company=workspace.company,
        email=str(body.email),
        role=UserRole.RECRUITER,
        full_name=body.full_name,
        inviter=workspace.user,
        inviter_role=UserRole.ADMIN.value,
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
async def revoke(invitation_id: UUID, workspace: WorkspaceDep, session: SessionDep) -> InvitationRead:
    """Only this workspace's own: another's answers 404, as if it didn't exist (core/tenancy.py)."""
    _inviter(workspace)
    return await invitation_service.revoke(
        session, invitation_id, actor=workspace.user, actor_role=UserRole.ADMIN.value
    )
