from typing import Annotated
from uuid import UUID

from pydantic import Field

from app.core.enums import CompanyStatus, UserRole, WorkspaceMode
from app.schemas.common import APIModel, OptionalText, Timestamp


class UserRead(APIModel):
    id: UUID
    email: str
    full_name: str
    role: UserRole
    created_at: Timestamp


class WorkspaceRead(APIModel):
    """The company a recruiter or admin hires for, and how it hires. Mirrors frontend/types/workspace.ts."""

    id: UUID
    name: str
    mode: WorkspaceMode  # full: the recruiting workspace; simple: Simple Hire
    location: str | None = None  # where the business is: Simple Hire's new jobs start there
    can_manage: bool = False  # an admin, who may change the name and the location
    # Set by Hirvello, never by the workspace (migration 029). Only an active workspace opens.
    status: CompanyStatus = CompanyStatus.ACTIVE
    verified: bool = True  # Hirvello verified the business; an unverified small business has a limit on open jobs
    can_invite: bool = False  # an admin of an active recruiting workspace whose team Hirvello lets them invite


class WorkspaceUpdate(APIModel):
    """PATCH /workspace, admins only. Only the fields sent change. How the workspace hires (mode) is Hirvello's to
    change: sending a different one is refused (403 mode_change_not_allowed); sending the current one changes nothing."""

    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    mode: WorkspaceMode | None = None
    location: OptionalText(200) = None


class CurrentUserRead(UserRead):
    organization: str
    candidate_id: UUID | None = None  # the candidate's own record; null for staff
    workspace: WorkspaceRead | None = None  # staff only: where they work, and so which interface opens
    is_platform_admin: bool = False  # a Hirvello employee who may open the admin portal
