"""A company's workspace: what its staff see of it, and an admin's changes to its name and location.

The mode only changes the interface (the full recruiting workspace or Simple Hire), but it is also what separates a
small business from a recruiting team Hirvello approved. So only Hirvello changes it (a platform admin, in
services/organization_service.py): a workspace admin who sends a different mode is refused, whatever the request
says, and a small business can never make itself a recruiting team's workspace.
"""

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import CompanyStatus, UserRole, WorkspaceMode
from app.core.errors import ForbiddenError
from app.models import Company, User
from app.schemas.user import WorkspaceRead, WorkspaceUpdate

ADMINS_ONLY = "Only an admin can change your workspace's settings."
MODE_BY_HIRVELLO = "How your workspace hires is set up with Hirvello. Book a demo or contact support to change it."


def can_invite(company: Company, user: User) -> bool:
    """An admin of an active recruiting workspace whose team Hirvello lets them invite (companies.members_can_invite)."""
    return (
        user.role == UserRole.ADMIN
        and company.members_can_invite
        and company.workspace_mode == WorkspaceMode.FULL
        and company.status == CompanyStatus.ACTIVE
    )


def present(company: Company, user: User) -> WorkspaceRead:
    return WorkspaceRead(
        id=company.id,
        name=company.name,
        mode=company.workspace_mode,
        location=company.locations[0] if company.locations else None,
        can_manage=user.role == UserRole.ADMIN,
        status=company.status,
        verified=company.verified_at is not None,
        can_invite=can_invite(company, user),
    )


async def update(session: AsyncSession, company: Company, user: User, data: WorkspaceUpdate) -> WorkspaceRead:
    if user.role != UserRole.ADMIN:
        raise ForbiddenError(ADMINS_ONLY, code="admins_only")
    changes = data.model_dump(exclude_unset=True)
    if changes.get("mode") and changes["mode"] != company.workspace_mode:
        raise ForbiddenError(MODE_BY_HIRVELLO, code="mode_change_not_allowed")
    if changes.get("name"):
        company.name = changes["name"]
    if "location" in changes:  # the first of the company's locations is where the business is
        rest = (company.locations or [])[1:]
        company.locations = [changes["location"], *rest] if changes["location"] else rest
    await session.commit()
    return present(company, user)
