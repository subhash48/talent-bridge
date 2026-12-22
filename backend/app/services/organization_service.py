"""Hirvello's admin portal (api/admin.py): the organizations that hire with Hirvello, and who may use them.

For platform admins only (users.is_platform_admin, granted from the command line). Recruiting organizations are
onboarded here after their demo: made pending while Hirvello verifies them, approved (active), then their people are
invited (services/invitation_service.py). Small businesses set themselves up; here they can be verified (lifting the
open-job limit in services/publishing.py) or suspended. Every change is recorded in the audit trail with the admin
who made it, so who approved, suspended, verified or invited is always known.

These run outside any workspace's scope: they see every company.
"""

import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import limits
from app.core.enums import CompanyStatus, UserRole, WorkspaceMode
from app.core.errors import ConflictError, ForbiddenError, NotFoundError
from app.models import AuditEvent, Company, User, WorkspaceInvitation
from app.models.base import utcnow
from app.schemas.invitations import (
    AuditEntry,
    MemberRead,
    OrganizationCreate,
    OrganizationDetail,
    OrganizationRead,
    OrganizationUpdate,
)
from app.services import audit, invitation_service
from app.services.signup_service import _unique_slug

PLATFORM_ADMIN = "platform_admin"  # the actor_role their changes are recorded with
AUDIT_ACTIONS = ("organization.", "invitation.", "member.", "workspace.created", "platform.")


async def _counts(session: AsyncSession) -> tuple[dict[uuid.UUID, int], dict[uuid.UUID, int]]:
    members = dict(
        (
            await session.execute(
                select(User.company_id, func.count(User.id))
                .where(User.company_id.is_not(None))
                .group_by(User.company_id)
            )
        ).all()
    )
    now = utcnow()
    invitations = dict(
        (
            await session.execute(
                select(WorkspaceInvitation.company_id, func.count(WorkspaceInvitation.id))
                .where(
                    WorkspaceInvitation.accepted_at.is_(None),
                    WorkspaceInvitation.revoked_at.is_(None),
                    WorkspaceInvitation.expires_at > now,
                )
                .group_by(WorkspaceInvitation.company_id)
            )
        ).all()
    )
    return members, invitations  # type: ignore[return-value]


def _read(company: Company, members: int = 0, open_invitations: int = 0) -> OrganizationRead:
    return OrganizationRead(
        id=company.id,
        name=company.name,
        slug=company.slug,
        mode=company.workspace_mode,
        status=company.status,
        verified=company.verified_at is not None,
        members_can_invite=company.members_can_invite,
        location=company.locations[0] if company.locations else None,
        website=company.website,
        members=members,
        open_invitations=open_invitations,
        created_at=company.created_at,
    )


async def list_organizations(session: AsyncSession) -> list[OrganizationRead]:
    """Every workspace: those waiting for approval first, then by name."""
    members, invitations = await _counts(session)
    companies = (await session.scalars(select(Company).order_by(Company.name))).all()
    order = {CompanyStatus.PENDING: 0, CompanyStatus.ACTIVE: 1, CompanyStatus.SUSPENDED: 2, CompanyStatus.REJECTED: 3}
    companies = sorted(companies, key=lambda company: order[company.status])
    return [_read(c, members.get(c.id, 0), invitations.get(c.id, 0)) for c in companies]


async def get_company(session: AsyncSession, company_id: uuid.UUID) -> Company:
    company = await session.get(Company, company_id)
    if company is None:
        raise NotFoundError("Organization not found.", code="organization_not_found")
    return company


async def detail(session: AsyncSession, company_id: uuid.UUID) -> OrganizationDetail:
    company = await get_company(session, company_id)
    members, invitations = await _counts(session)
    people = await session.scalars(select(User).where(User.company_id == company.id).order_by(User.email))
    return OrganizationDetail(
        **_read(company, members.get(company.id, 0), invitations.get(company.id, 0)).model_dump(),
        people=[
            MemberRead(
                id=user.id,
                email=user.email,
                full_name=user.full_name,
                role=user.role,
                signed_in=user.auth_user_id is not None,
                disabled=user.disabled_at is not None,
            )
            for user in people
        ],
        invitations=await invitation_service.list_for(session, company.id),
    )


async def create(
    session: AsyncSession, admin: User | None, data: OrganizationCreate, *, actor_role: str = PLATFORM_ADMIN
) -> OrganizationRead:
    """A recruiting organization's workspace, empty, in the full recruiting workspace. Active means Hirvello has
    verified it; pending means it's still being verified, and its people can't open it yet."""
    active = data.status == "active"
    company = Company(
        id=uuid.uuid4(),
        slug=await _unique_slug(session, data.name),
        name=data.name,
        workspace_mode=WorkspaceMode.FULL,
        status=CompanyStatus.ACTIVE if active else CompanyStatus.PENDING,
        verified_at=utcnow() if active else None,
        locations=[data.location] if data.location else [],
        website=data.website,
        source="Set up by Hirvello after a demo",
    )
    session.add(company)
    await session.flush()
    await audit.record(
        session,
        "organization.created",
        actor=admin,
        actor_role=actor_role,
        entity_type="company",
        entity_id=company.id,
        company_id=company.id,
        details={"status": company.status.value, "mode": WorkspaceMode.FULL.value},
    )
    await session.commit()
    return _read(company)


async def update(
    session: AsyncSession,
    admin: User | None,
    company_id: uuid.UUID,
    data: OrganizationUpdate,
    *,
    actor_role: str = PLATFORM_ADMIN,
) -> OrganizationRead:
    """Approve, suspend, reject or reopen an organization; verify a business; let its admins invite their team; or
    change how it hires. Approving a recruiting organization also verifies it."""
    company = await get_company(session, company_id)
    changes = data.model_dump(exclude_unset=True)

    async def record(action: str, **details: object) -> None:
        await audit.record(
            session,
            action,
            actor=admin,
            actor_role=actor_role,
            entity_type="company",
            entity_id=company.id,
            company_id=company.id,
            details=details,
        )

    status = changes.get("status")
    if status is not None and status != company.status:
        await record("organization.status_changed", **{"from": company.status.value, "to": status.value})
        company.status = status
        if (
            status == CompanyStatus.ACTIVE
            and company.workspace_mode == WorkspaceMode.FULL
            and company.verified_at is None
        ):
            company.verified_at = utcnow()
            await record("organization.verified")
    if changes.get("verified") is not None and changes["verified"] != (company.verified_at is not None):
        company.verified_at = utcnow() if changes["verified"] else None
        await record("organization.verified" if changes["verified"] else "organization.unverified")
    if changes.get("members_can_invite") is not None and changes["members_can_invite"] != company.members_can_invite:
        company.members_can_invite = changes["members_can_invite"]
        await record("organization.team_invites_" + ("allowed" if company.members_can_invite else "stopped"))
    mode = changes.get("mode")
    if mode is not None and mode != company.workspace_mode:
        await record("organization.mode_changed", **{"from": company.workspace_mode.value, "to": mode.value})
        company.workspace_mode = mode
    await session.commit()
    members, invitations = await _counts(session)
    return _read(company, members.get(company.id, 0), invitations.get(company.id, 0))


async def set_member_disabled(session: AsyncSession, admin: User, user_id: uuid.UUID, disabled: bool) -> MemberRead:
    """Suspend someone's access at once (users.disabled_at), or restore it. Their sign-in still exists in Supabase,
    but every request is refused (core/dependencies.py). Not for a platform admin's own account."""
    user = await session.get(User, user_id)
    if user is None or user.role == UserRole.CANDIDATE:
        raise NotFoundError("Person not found.", code="member_not_found")
    if user.id == admin.id:
        raise ForbiddenError("You can't suspend your own account.", code="own_account")
    if user.is_platform_admin and disabled:
        raise ConflictError("Remove their platform admin access first.", code="platform_admin")
    if disabled != (user.disabled_at is not None):
        if not disabled and user.company_id is not None:
            # Restoring someone takes a seat again.
            company = await session.get(Company, user.company_id)
            if company is not None:
                await limits.check_can_add_seat(session, company, joining=True)
        user.disabled_at = utcnow() if disabled else None
        await audit.record(
            session,
            "member.suspended" if disabled else "member.restored",
            actor=admin,
            actor_role=PLATFORM_ADMIN,
            entity_type="user",
            entity_id=user.id,
            company_id=user.company_id,
        )
        await session.commit()
    return MemberRead(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        signed_in=user.auth_user_id is not None,
        disabled=user.disabled_at is not None,
    )


async def audit_trail(session: AsyncSession, limit: int = 100) -> list[AuditEntry]:
    """The latest administrative events across every workspace: onboarding, approvals, invitations, suspensions."""
    events = (
        await session.scalars(
            select(AuditEvent)
            .where(or_(*(AuditEvent.action.startswith(prefix) for prefix in AUDIT_ACTIONS)))
            .order_by(AuditEvent.created_at.desc())
            .limit(limit)
        )
    ).all()
    actor_ids = {event.actor_user_id for event in events if event.actor_user_id}
    company_ids = {event.company_id for event in events if event.company_id}
    actors = (
        dict((await session.execute(select(User.id, User.email).where(User.id.in_(actor_ids)))).all())
        if actor_ids
        else {}
    )
    names = (
        dict((await session.execute(select(Company.id, Company.name).where(Company.id.in_(company_ids)))).all())
        if company_ids
        else {}
    )
    return [
        AuditEntry(
            id=event.id,
            action=event.action,
            actor=actors.get(event.actor_user_id) if event.actor_user_id else None,
            actor_role=event.actor_role,
            entity_type=event.entity_type,
            entity_id=event.entity_id,
            organization=names.get(event.company_id) if event.company_id else None,
            details=event.details or {},
            created_at=event.created_at,
        )
        for event in events
    ]
