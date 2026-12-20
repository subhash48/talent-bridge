"""Active job and team seat limits, enforced where jobs open and people join.

Each check locks the workspace's billing account (SELECT ... FOR UPDATE) before it counts, and the lock lasts until
the caller commits the change it's checking. Two requests opening the last job slot at once therefore run one after
the other on Postgres, and the second sees the first's job. Nothing here ever closes a job or removes a person:
a workspace over its limit (after a downgrade) keeps everything and only can't add more until it's back under.

While BILLING_ENFORCED is off, nothing is refused.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import entitlements
from app.core.config import settings
from app.core.errors import ForbiddenError
from app.models import Company

JOB_LIMIT = "Your plan allows {limit} open job{s} at once. Close one, or upgrade your plan to open more."
NO_PLAN_JOBS = "Your workspace doesn't have a plan yet, so it can't open jobs. Choose a plan in Billing."
SEAT_LIMIT = "Your plan includes {limit} seat{s}, and they're all in use or invited. Upgrade your plan to add someone."
FEATURE = "{feature} isn't included in your plan. Upgrade in Billing to use it."


def _plural(limit: int) -> str:
    return "" if limit == 1 else "s"


async def check_can_open_job(session: AsyncSession, company_id: uuid.UUID, *, job_id: uuid.UUID | None = None) -> None:
    """Raise 403 job_limit when opening one more job would take the workspace past its plan. `job_id` is the job
    being opened, which doesn't count against itself. Locks until the caller commits."""
    if not settings.billing_enforced:
        return
    company = await session.get(Company, company_id)
    if company is None:
        return
    scope = entitlements.scope_for_company(company)
    await entitlements.lock_account(session, scope)
    entitlement = await entitlements.resolve(session, scope)
    limit = entitlement.limits.active_jobs
    if limit is None:
        return
    if await entitlements.active_jobs(session, company_id, excluding=job_id) >= limit:
        message = NO_PLAN_JOBS if entitlement.plan is None else JOB_LIMIT.format(limit=limit, s=_plural(limit))
        raise ForbiddenError(message, code="job_limit")


async def check_can_add_seat(session: AsyncSession, company: Company, *, joining: bool = False) -> None:
    """Raise 403 seat_limit when the workspace can't take one more person. Inviting counts members and open
    invitations together; `joining` (accepting an invitation, which already holds a seat) counts members only, so an
    invitation made while there was room can't push the workspace past the limit if others joined first."""
    if not settings.billing_enforced:
        return
    scope = entitlements.scope_for_company(company)
    await entitlements.lock_account(session, scope)
    entitlement = await entitlements.resolve(session, scope)
    limit = entitlement.limits.seats
    if limit is None:
        return
    members, invitations = await entitlements.seats_used(session, company.id)
    used = members if joining else members + invitations
    if used >= limit:
        raise ForbiddenError(SEAT_LIMIT.format(limit=limit, s=_plural(limit)), code="seat_limit")


async def require_feature(session: AsyncSession, company: Company, feature: str, label: str) -> None:
    """Raise 403 plan_upgrade_required when the workspace's plan doesn't include a (non-AI) feature."""
    if not settings.billing_enforced:
        return
    entitlement = await entitlements.resolve(session, entitlements.scope_for_company(company))
    if not entitlement.includes(feature):
        raise ForbiddenError(FEATURE.format(feature=label), code="plan_upgrade_required")
