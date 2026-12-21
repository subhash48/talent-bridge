"""What one billing scope may use right now: its plan, its limits and its features.

A scope is a candidate (their users row) or a workspace (its companies row). Its plan is the best of:

    its Stripe subscription  while Stripe says it's trialing or active, or past_due within the grace period
    its grants               a trial, promotion, founding or beta access or an administrator's assignment, from
                             starts_at until ends_at (or until revoked)
    its category's default   Basic for candidates and small businesses; recruiting teams have none

and only a plan of the scope's own category counts (a workspace's category follows how it hires: Simple Hire is a
small business, the full workspace a recruiting team). Everything is read from the database; nothing the browser
sends, and nothing in a sign-in token, changes it.

Billing never grants a permission: this module is consulted only after core/dependencies.py has decided the person
may be here at all.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing.catalog import (
    DEFAULT_PLAN,
    PLANS,
    RECRUITER_CORE,
    RECRUITER_UNSUBSCRIBED,
    Category,
    Limits,
    Plan,
)
from app.core.config import settings
from app.core.database import insert_if_absent
from app.core.enums import STAFF_ROLES, JobStatus, UserRole, WorkspaceMode
from app.models import BillingAccount, BillingGrant, BillingSubscription, Company, Job, User, WorkspaceInvitation
from app.models.base import utcnow

# Stripe statuses that keep a paid plan. past_due keeps it only within the grace period.
ENTITLED_STATUSES = frozenset({"trialing", "active"})
LIVE_STATUSES = frozenset({"trialing", "active", "past_due", "unpaid", "incomplete", "paused"})


def category_of(company: Company) -> Category:
    return Category.SMALL_BUSINESS if company.workspace_mode == WorkspaceMode.SIMPLE else Category.RECRUITER


@dataclass(frozen=True)
class Scope:
    """Who pays: exactly one of a workspace or a candidate."""

    category: Category
    company: Company | None = None
    user: User | None = None

    @property
    def label(self) -> str:
        return f"company:{self.company.id}" if self.company else f"user:{self.user.id if self.user else '?'}"


def scope_for_company(company: Company) -> Scope:
    return Scope(category_of(company), company=company)


def scope_for_candidate(user: User) -> Scope:
    return Scope(Category.CANDIDATE, user=user)


async def scope_of_user(session: AsyncSession, user: User | uuid.UUID | None) -> Scope | None:
    """Whose credits an AI request by this person spends: their own as a candidate, their workspace's as staff.
    None for anyone else (no workspace, or an unknown id): such a request isn't metered."""
    if isinstance(user, uuid.UUID):
        user = await session.get(User, user)
    if user is None:
        return None
    if user.role == UserRole.CANDIDATE:
        return scope_for_candidate(user)
    if user.role in STAFF_ROLES and user.company_id is not None:
        company = await session.get(Company, user.company_id)
        return scope_for_company(company) if company is not None else None
    return None


async def find_account(session: AsyncSession, scope: Scope) -> BillingAccount | None:
    if scope.company is not None:
        query = select(BillingAccount).where(BillingAccount.company_id == scope.company.id)
    else:
        assert scope.user is not None
        query = select(BillingAccount).where(BillingAccount.user_id == scope.user.id)
    return await session.scalar(query)


async def ensure_account(session: AsyncSession, scope: Scope) -> BillingAccount:
    """The scope's billing account, made now if it has none. Safe when two requests make it at once: the loser of the
    unique key inserts nothing and reads the winner's."""
    account = await find_account(session, scope)
    if account is not None:
        return account
    now = utcnow()
    await insert_if_absent(
        session,
        BillingAccount.__table__,
        {
            "id": uuid.uuid4(),
            "category": scope.category.value,
            "company_id": scope.company.id if scope.company else None,
            "user_id": scope.user.id if scope.user else None,
            "created_at": now,
            "updated_at": now,
        },
    )
    account = await find_account(session, scope)
    assert account is not None
    return account


async def lock_account(session: AsyncSession, scope: Scope) -> BillingAccount:
    """The scope's account, locked (SELECT ... FOR NO KEY UPDATE) until the caller's transaction ends, so checks of one
    limit for one scope run one at a time on Postgres. SQLite serializes writers itself. NO KEY: a credit write's
    foreign key check (FOR KEY SHARE on this row) doesn't wait for it, so metering never deadlocks against a limit."""
    account = await ensure_account(session, scope)
    locked = await session.scalar(
        select(BillingAccount)
        .where(BillingAccount.id == account.id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    assert locked is not None
    return locked


@dataclass(frozen=True)
class Entitlement:
    category: Category
    plan: Plan | None  # None: a recruiting workspace without a plan
    # Where the plan comes from: subscription, grant, default, or none (a recruiting workspace without one)
    source: str
    # What to show: free, trialing, active, past_due, unpaid, canceled, incomplete, paused, granted or none
    status: str
    limits: Limits
    features: frozenset[str]
    account: BillingAccount | None
    subscription: BillingSubscription | None
    grant: BillingGrant | None
    grace_until: datetime | None
    enforced: bool

    @property
    def plan_code(self) -> str | None:
        return self.plan.code if self.plan else None

    def includes(self, feature: str) -> bool:
        return feature in self.features

    def allows(self, feature: str) -> bool:
        """Whether a request for this feature goes ahead: always while billing isn't enforced."""
        return not self.enforced or feature in self.features


def grace_until(subscription: BillingSubscription) -> datetime | None:
    if subscription.status != "past_due" or subscription.past_due_since is None:
        return None
    return subscription.past_due_since + timedelta(days=settings.billing_grace_days)


def subscription_entitles(subscription: BillingSubscription, now: datetime) -> bool:
    if subscription.status in ENTITLED_STATUSES:
        return True
    until = grace_until(subscription)
    return until is not None and now < until


def grant_active(grant: BillingGrant, now: datetime) -> bool:
    return grant.revoked_at is None and grant.starts_at <= now and (grant.ends_at is None or grant.ends_at > now)


async def active_grants(session: AsyncSession, account_id: uuid.UUID, now: datetime) -> list[BillingGrant]:
    grants = await session.scalars(
        select(BillingGrant)
        .where(BillingGrant.account_id == account_id, BillingGrant.revoked_at.is_(None))
        .order_by(BillingGrant.created_at)
    )
    return [grant for grant in grants if grant_active(grant, now)]


async def resolve(session: AsyncSession, scope: Scope, *, now: datetime | None = None) -> Entitlement:
    """The scope's entitlement now. Reads only; makes no account."""
    now = now or utcnow()
    account = await find_account(session, scope)
    subscription = grant = None
    candidates: list[tuple[Plan, str]] = []
    if account is not None:
        subscription = await session.scalar(
            select(BillingSubscription).where(BillingSubscription.account_id == account.id)
        )
        if subscription is not None and subscription_entitles(subscription, now):
            paid = PLANS.get(subscription.plan_code)
            if paid is not None and paid.category == scope.category:
                candidates.append((paid, "subscription"))
        grants = await active_grants(session, account.id, now)
        for item in grants:
            given = PLANS.get(item.plan_code)
            if given is not None and given.category == scope.category:
                candidates.append((given, "grant"))
                if grant is None or given.rank > PLANS[grant.plan_code].rank:
                    grant = item
    default = DEFAULT_PLAN[scope.category]
    if default is not None:
        candidates.append((PLANS[default], "default"))

    # The highest tier wins; on a tie, the paid subscription (then the grant) is the one to show.
    order = {"subscription": 0, "grant": 1, "default": 2}
    candidates.sort(key=lambda entry: (-entry[0].rank, order[entry[1]]))
    enforced = settings.billing_enforced
    if not candidates:
        return Entitlement(
            category=scope.category,
            plan=None,
            source="none",
            status=subscription.status if subscription else "none",
            limits=RECRUITER_UNSUBSCRIBED,
            features=frozenset(RECRUITER_CORE),
            account=account,
            subscription=subscription,
            grant=None,
            grace_until=grace_until(subscription) if subscription else None,
            enforced=enforced,
        )
    best, source = candidates[0]
    # The status of whatever the plan comes from. On a free plan, a subscription that stopped paying (past due beyond
    # its grace, unpaid, incomplete) still shows, so the page can say how to restore it; an ended one doesn't.
    if source == "subscription" and subscription is not None:
        status = subscription.status
    elif source == "grant" and grant is not None:
        status = "trialing" if grant.kind == "trial" else "granted"
    elif subscription is not None and subscription.status in LIVE_STATUSES:
        status = subscription.status
    else:
        status = "free"
    return Entitlement(
        category=scope.category,
        plan=best,
        source=source,
        status=status,
        limits=best.limits,
        features=frozenset(best.features),
        account=account,
        subscription=subscription,
        grant=grant if source == "grant" else None,
        grace_until=grace_until(subscription) if subscription else None,
        enforced=enforced,
    )


# Usage that limits count. Jobs synced from an employer's own applicant tracking system (Ashby) are managed there and
# don't use a slot, as with the unverified-business limit (services/publishing.py).


async def active_jobs(session: AsyncSession, company_id: uuid.UUID, *, excluding: uuid.UUID | None = None) -> int:
    query = select(func.count(Job.id)).where(
        Job.company_id == company_id, Job.status == JobStatus.OPEN, Job.external_id.is_(None)
    )
    if excluding is not None:
        query = query.where(Job.id != excluding)
    return int(await session.scalar(query) or 0)


async def seats_used(session: AsyncSession, company_id: uuid.UUID, *, now: datetime | None = None) -> tuple[int, int]:
    """(members, open invitations): staff who can sign in to the workspace, and invitations that could still add one.
    Both count against the seat limit, so inviting can't overshoot it."""
    now = now or utcnow()
    members = await session.scalar(
        select(func.count(User.id)).where(
            User.company_id == company_id, User.role.in_(STAFF_ROLES), User.disabled_at.is_(None)
        )
    )
    invitations = await session.scalar(
        select(func.count(WorkspaceInvitation.id)).where(
            WorkspaceInvitation.company_id == company_id,
            WorkspaceInvitation.accepted_at.is_(None),
            WorkspaceInvitation.revoked_at.is_(None),
            WorkspaceInvitation.expires_at > now,
        )
    )
    return int(members or 0), int(invitations or 0)
