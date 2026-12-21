import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Index, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.enums import UserRole
from app.models.base import Base, UUIDPrimaryKey, db_enum, utcnow


class WorkspaceInvitation(UUIDPrimaryKey, Base):
    """An invitation to join one workspace, as one role, with one email address (migration 029).

    The only way into a recruiting team's workspace: Hirvello invites the people of an organization it approved, and
    a workspace admin may invite their own team when Hirvello allows it (companies.members_can_invite). The link's
    token is shown once, when the invitation is made; only its SHA-256 is kept, so the table can't be used to accept
    anything. It works once, until it expires, and only for a sign-in that proves the same email address
    (services/invitation_service.py). A workspace sees only its own (core/tenancy.py)."""

    __tablename__ = "workspace_invitations"
    __table_args__ = (Index("workspace_invitations_company_idx", "company_id", "created_at"),)

    company_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("companies.id", ondelete="CASCADE"))
    email: Mapped[str] = mapped_column(Text)  # lower case
    full_name: Mapped[str] = mapped_column(Text, default="")  # as the inviter wrote it; the person can change it
    role: Mapped[UserRole] = mapped_column(db_enum(UserRole, "user_role"), default=UserRole.RECRUITER)
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    invited_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    expires_at: Mapped[datetime]
    accepted_at: Mapped[datetime | None]
    accepted_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    revoked_at: Mapped[datetime | None]
