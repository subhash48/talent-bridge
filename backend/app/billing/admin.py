"""Hirvello's billing administration (/admin, platform admins only).

Every figure is counted from Hirvello's own records: subscriptions as verified Stripe events and reconciliation left
them, Hirvello's grants, and its AI metadata. Nothing is invented: MRR is each live paid subscription's Stripe price
(per month, before discounts and tax), and AI cost is the providers' list prices applied to the tokens they
reported, labelled as an estimate. No payment details exist here to expose: Stripe keeps them.

Administrators can give a plan without payment (a trial, promotion, founding-customer or beta access), revoke one,
and add or remove this month's AI credits. Each is audited with the administrator as the actor. Prices, Stripe
prices and plan limits are not editable here: they're the catalog's (app/billing/catalog.py), changed by a reviewed
pull request.
"""

import uuid
from collections import Counter
from collections.abc import Iterable
from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import credits, entitlements
from app.billing.catalog import CURRENCY, PLANS, Category
from app.billing.catalog import plan as plan_named
from app.billing.entitlements import Scope, grant_active, subscription_entitles
from app.billing.service import Viewer, credit_history, summary
from app.billing.stripe_client import StripeClient
from app.billing.stripe_sync import Reconciled, history, reconcile
from app.core.config import settings
from app.core.enums import UserRole
from app.core.errors import BadRequestError, ConflictError, NotFoundError
from app.models import (
    AIGeneration,
    AuditEvent,
    BillingAccount,
    BillingEvent,
    BillingGrant,
    BillingHistory,
    BillingSubscription,
    Company,
    User,
)
from app.models.base import utcnow
from app.schemas.billing import (
    AIUsageRow,
    AuditItem,
    BillingEventItem,
    BillingOverview,
    CategoryMetrics,
    CreditAdjustment,
    CustomerDetail,
    CustomerRow,
    GrantCreate,
    GrantItem,
    HistoryItem,
    PlanCount,
)
from app.services import audit
from app.services.organization_service import PLATFORM_ADMIN

PAID_STATUSES = frozenset({"active", "past_due"})


def _monthly_cents(subscription: BillingSubscription) -> int:
    amount = subscription.unit_amount_cents
    if amount is None:
        found = PLANS.get(subscription.plan_code)
        amount = found.price_cents(subscription.interval) if found else 0  # type: ignore[arg-type]
    return round(amount / 12) if subscription.interval == "year" else amount


async def overview(session: AsyncSession) -> BillingOverview:
    now = utcnow()
    month_start, _ = credits.month_bounds(now)
    since = now - timedelta(days=30)
    companies = list(await session.scalars(select(Company)))
    candidates = int(
        await session.scalar(
            select(func.count(User.id)).where(User.role == UserRole.CANDIDATE, User.disabled_at.is_(None))
        )
        or 0
    )
    accounts = {a.id: a for a in await session.scalars(select(BillingAccount))}
    subscriptions = list(await session.scalars(select(BillingSubscription)))
    grants = [
        g
        for g in await session.scalars(select(BillingGrant).where(BillingGrant.revoked_at.is_(None)))
        if grant_active(g, now)
    ]

    category_of_account: dict[uuid.UUID, str] = {}
    company_category = {c.id: entitlements.category_of(c).value for c in companies}
    for account in accounts.values():
        category_of_account[account.id] = (
            company_category.get(account.company_id, account.category) if account.company_id else "candidate"
        )

    customers = Counter({Category.CANDIDATE.value: candidates})
    for value in company_category.values():
        customers[value] += 1
    paying: Counter[str] = Counter()
    trialing: Counter[str] = Counter()
    mrr: Counter[str] = Counter()
    past_due = 0
    plan_subscriptions: Counter[str] = Counter()
    entitled_accounts: set[uuid.UUID] = set()
    for sub in subscriptions:
        category = category_of_account.get(sub.account_id, "unknown")
        if sub.status == "trialing":
            trialing[category] += 1
        if sub.status in PAID_STATUSES:
            paying[category] += 1
            mrr[category] += _monthly_cents(sub)
        if sub.status == "past_due":
            past_due += 1
        if subscription_entitles(sub, now):
            plan_subscriptions[sub.plan_code] += 1
            entitled_accounts.add(sub.account_id)
    granted: Counter[str] = Counter()
    plan_grants: Counter[str] = Counter()
    for grant in grants:
        plan_grants[grant.plan_code] += 1
        if grant.account_id not in entitled_accounts:
            category = category_of_account.get(grant.account_id, "unknown")
            if grant.kind == "trial":
                trialing[category] += 1
            else:
                granted[category] += 1
            entitled_accounts.add(grant.account_id)

    by_category = []
    for category in Category:
        key = category.value
        free = max(customers[key] - paying[key] - trialing[key] - granted[key], 0)
        by_category.append(
            CategoryMetrics(
                category=key,
                customers=customers[key],
                paying=paying[key],
                trialing=trialing[key],
                granted=granted[key],
                free=free,
                mrr_cents=mrr[key],
            )
        )

    counted = await session.execute(
        select(BillingHistory.kind, func.count(BillingHistory.id))
        .where(BillingHistory.created_at >= since)
        .group_by(BillingHistory.kind)
    )
    kinds: Counter[str] = Counter({kind: int(count) for kind, count in counted})
    failed_events = int(
        await session.scalar(select(func.count(BillingEvent.id)).where(BillingEvent.status == "failed")) or 0
    )

    usage_rows = await session.execute(
        select(
            AIGeneration.account_id,
            func.count(AIGeneration.id),
            func.coalesce(func.sum(AIGeneration.credits), 0),
            func.coalesce(func.sum(AIGeneration.input_tokens), 0),
            func.coalesce(func.sum(AIGeneration.output_tokens), 0),
            func.coalesce(func.sum(AIGeneration.cost_micros), 0),
        )
        .where(AIGeneration.created_at >= month_start)
        .group_by(AIGeneration.account_id)
    )
    names = await _names(session, accounts.values())
    ai_usage = [
        AIUsageRow(
            account_id=account_id,
            name=names.get(account_id, "Not linked to an account") if account_id else "Not linked to an account",
            category=category_of_account.get(account_id) if account_id else None,
            requests=int(requests),
            credits=int(spent),
            input_tokens=int(tokens_in),
            output_tokens=int(tokens_out),
            cost_micros=int(cost),
        )
        for account_id, requests, spent, tokens_in, tokens_out, cost in usage_rows
    ]
    ai_usage.sort(key=lambda row: (-row.cost_micros, -row.requests))
    total_mrr = sum(mrr.values())
    total_customers = sum(customers.values())
    total_paying = sum(paying.values())
    total_trialing = sum(trialing.values())
    total_granted = sum(granted.values())
    return BillingOverview(
        customers=total_customers,
        active_subscriptions=total_paying,
        trialing=total_trialing,
        free_accounts=max(total_customers - total_paying - total_trialing - total_granted, 0),
        granted_accounts=total_granted,
        past_due=past_due,
        mrr_cents=total_mrr,
        arr_cents=total_mrr * 12,
        by_category=by_category,
        plans=[
            PlanCount(plan=code, subscriptions=plan_subscriptions[code], grants=plan_grants[code]) for code in PLANS
        ],
        upgrades_30d=kinds["upgraded"],
        downgrades_30d=kinds["downgraded"] + kinds["downgrade_scheduled"],
        cancellations_30d=kinds["canceled"] + kinds["cancel_scheduled"],
        failed_payments_30d=kinds["payment_failed"],
        trial_conversions_30d=kinds["trial_converted"],
        trials_started_30d=kinds["trial_started"],
        failed_events=failed_events,
        ai_usage=ai_usage[:50],
        ai_cost_micros_month=sum(row.cost_micros for row in ai_usage),
        payments_enabled=settings.stripe_enabled,
        stripe_mode=settings.stripe_mode,
        enforced=settings.billing_enforced,
        currency=CURRENCY,
    )


async def _names(session: AsyncSession, accounts: Iterable[BillingAccount]) -> dict[uuid.UUID, str]:
    """Each account's customer, by its workspace's name or the candidate's name: nothing more about them."""
    rows = list(accounts)
    company_ids = [a.company_id for a in rows if a.company_id]
    user_ids = [a.user_id for a in rows if a.user_id]
    companies = (
        {c.id: c.name for c in await session.scalars(select(Company).where(Company.id.in_(company_ids)))}
        if company_ids
        else {}
    )
    users = (
        {u.id: u.full_name for u in await session.scalars(select(User).where(User.id.in_(user_ids)))}
        if user_ids
        else {}
    )
    return {a.id: companies.get(a.company_id) or users.get(a.user_id) or "Unknown" for a in rows}


async def _scope_of_account(session: AsyncSession, account: BillingAccount) -> Scope:
    if account.company_id is not None:
        company = await session.get(Company, account.company_id)
        if company is None:
            raise NotFoundError("Customer not found.", code="customer_not_found")
        return entitlements.scope_for_company(company)
    user = await session.get(User, account.user_id)
    if user is None:
        raise NotFoundError("Customer not found.", code="customer_not_found")
    return entitlements.scope_for_candidate(user)


async def _row(session: AsyncSession, scope: Scope) -> CustomerRow:
    entitlement = await entitlements.resolve(session, scope)
    account = entitlement.account
    balance = await credits.balance(session, account.id if account else None, entitlement.limits.ai_credits)
    sub = entitlement.subscription
    return CustomerRow(
        account_id=account.id if account else None,
        company_id=scope.company.id if scope.company else None,
        user_id=scope.user.id if scope.user else None,
        name=scope.company.name if scope.company else (scope.user.full_name if scope.user else "Unknown"),
        category=scope.category.value,
        plan=entitlement.plan_code,
        source=entitlement.source,
        status=entitlement.status,
        credits_used=balance.used,
        credits_total=balance.total,
        period_end=sub.current_period_end if sub else None,
        has_stripe_customer=bool(account and account.stripe_customer_id),
    )


async def customers(
    session: AsyncSession, *, query: str = "", category: str | None = None, limit: int = 100
) -> list[CustomerRow]:
    """Every workspace, and the candidates who have a billing account (or match the search), newest first."""
    rows: list[CustomerRow] = []
    text = query.strip().lower()
    if category in (None, "small_business", "recruiter"):
        company_query = select(Company).order_by(Company.created_at.desc()).limit(limit)
        if text:
            company_query = company_query.where(func.lower(Company.name).contains(text))
        for company in await session.scalars(company_query):
            scope = entitlements.scope_for_company(company)
            if category is None or scope.category.value == category:
                rows.append(await _row(session, scope))
    if category in (None, "candidate"):
        user_query = select(User).where(User.role == UserRole.CANDIDATE).order_by(User.created_at.desc()).limit(limit)
        if text:
            user_query = user_query.where(
                or_(func.lower(User.email).contains(text), func.lower(User.full_name).contains(text))
            )
        else:
            # Without a search, only candidates billing knows about: thousands of free accounts aren't a list.
            user_query = user_query.where(
                User.id.in_(select(BillingAccount.user_id).where(BillingAccount.user_id.is_not(None)))
            )
        for user in await session.scalars(user_query):
            rows.append(await _row(session, entitlements.scope_for_candidate(user)))
    return rows[:limit]


async def _account(session: AsyncSession, account_id: uuid.UUID) -> BillingAccount:
    account = await session.get(BillingAccount, account_id)
    if account is None:
        raise NotFoundError("Customer not found.", code="customer_not_found")
    return account


async def detail(session: AsyncSession, admin: User, account_id: uuid.UUID) -> CustomerDetail:
    account = await _account(session, account_id)
    scope = await _scope_of_account(session, account)
    now = utcnow()
    grants = list(
        await session.scalars(
            select(BillingGrant).where(BillingGrant.account_id == account.id).order_by(BillingGrant.created_at.desc())
        )
    )
    events = list(
        await session.scalars(
            select(BillingHistory)
            .where(BillingHistory.account_id == account.id)
            .order_by(BillingHistory.created_at.desc())
            .limit(100)
        )
    )
    return CustomerDetail(
        customer=await _row(session, scope),
        summary=await summary(session, Viewer(admin, scope)),
        grants=[
            GrantItem(
                id=g.id,
                plan=g.plan_code,
                kind=g.kind,
                starts_at=g.starts_at,
                ends_at=g.ends_at,
                revoked_at=g.revoked_at,
                reason=g.reason,
                active=grant_active(g, now),
            )
            for g in grants
        ],
        history=[
            HistoryItem(
                kind=h.kind,
                from_plan=h.from_plan,
                to_plan=h.to_plan,
                from_status=h.from_status,
                to_status=h.to_status,
                source=h.source,
                created_at=h.created_at,
            )
            for h in events
        ],
        transactions=await credit_history(session, scope),
    )


async def _scope_for_grant(session: AsyncSession, data: GrantCreate) -> Scope:
    if (data.company_id is None) == (data.email is None):
        raise BadRequestError(
            "Name exactly one customer: a workspace, or a candidate's email.", code="invalid_customer"
        )
    if data.company_id is not None:
        company = await session.get(Company, data.company_id)
        if company is None:
            raise NotFoundError("Workspace not found.", code="customer_not_found")
        return entitlements.scope_for_company(company)
    user = await session.scalar(select(User).where(User.email == (data.email or "").strip().lower()))
    if user is None or user.role != UserRole.CANDIDATE:
        raise NotFoundError("No candidate has that email.", code="customer_not_found")
    return entitlements.scope_for_candidate(user)


async def create_grant(session: AsyncSession, admin: User, data: GrantCreate) -> GrantItem:
    """Give a plan without payment, until `days` from now (or until revoked). It never charges, and when it ends the
    customer is back on what they pay for (or their free plan)."""
    scope = await _scope_for_grant(session, data)
    try:
        given = plan_named(data.plan)
    except KeyError:
        raise BadRequestError("Unknown plan.", code="invalid_plan") from None
    if given.category != scope.category:
        raise BadRequestError(
            f"That's a {given.category.value.replace('_', ' ')} plan; this customer is a {scope.category.value.replace('_', ' ')}.",
            code="invalid_plan",
        )
    if given.free:
        raise BadRequestError("Basic is free already: there's nothing to give.", code="plan_is_free")
    account = await entitlements.lock_account(session, scope)
    now = utcnow()
    grant = BillingGrant(
        id=uuid.uuid4(),
        account_id=account.id,
        plan_code=given.code,
        kind=data.kind,
        starts_at=now,
        ends_at=now + timedelta(days=data.days) if data.days else None,
        reason=data.reason.strip(),
        created_by=admin.id,
        created_at=now,
    )
    session.add(grant)
    await history(
        session,
        account,
        "grant_added",
        source="admin",
        to_plan=given.code,
        actor_user_id=admin.id,
        details={"kind": data.kind, "days": data.days},
    )
    await audit.record(
        session,
        "billing.grant_added",
        actor=admin,
        actor_role=PLATFORM_ADMIN,
        entity_type="billing_grant",
        entity_id=grant.id,
        company_id=account.company_id,
        details={"plan": given.code, "kind": data.kind, "days": data.days, "reason": data.reason[:200]},
    )
    await session.commit()
    return GrantItem(
        id=grant.id,
        plan=grant.plan_code,
        kind=grant.kind,
        starts_at=grant.starts_at,
        ends_at=grant.ends_at,
        revoked_at=None,
        reason=grant.reason,
        active=grant_active(grant, utcnow()),
    )


async def revoke_grant(session: AsyncSession, admin: User, grant_id: uuid.UUID) -> GrantItem:
    grant = await session.get(BillingGrant, grant_id)
    if grant is None:
        raise NotFoundError("Grant not found.", code="grant_not_found")
    if grant.revoked_at is not None:
        raise ConflictError("This grant was already revoked.", code="grant_revoked")
    account = await _account(session, grant.account_id)
    now = utcnow()
    grant.revoked_at, grant.revoked_by = now, admin.id
    await history(
        session,
        account,
        "grant_revoked",
        source="admin",
        from_plan=grant.plan_code,
        actor_user_id=admin.id,
        details={"kind": grant.kind},
    )
    await audit.record(
        session,
        "billing.grant_revoked",
        actor=admin,
        actor_role=PLATFORM_ADMIN,
        entity_type="billing_grant",
        entity_id=grant.id,
        company_id=account.company_id,
        details={"plan": grant.plan_code, "kind": grant.kind},
    )
    await session.commit()
    return GrantItem(
        id=grant.id,
        plan=grant.plan_code,
        kind=grant.kind,
        starts_at=grant.starts_at,
        ends_at=grant.ends_at,
        revoked_at=grant.revoked_at,
        reason=grant.reason,
        active=False,
    )


async def adjust_credits(
    session: AsyncSession, admin: User, account_id: uuid.UUID, data: CreditAdjustment
) -> CustomerRow:
    """Add (or remove) AI credits for this month only; never below what's already been used."""
    account = await _account(session, account_id)
    scope = await _scope_of_account(session, account)
    entitlement = await entitlements.resolve(session, scope)
    await credits.adjust(
        session,
        account.id,
        data.credits,
        allocation=entitlement.limits.ai_credits,
        actor_user_id=admin.id,
        reason=data.reason.strip(),
    )
    await history(
        session, account, "credits_adjusted", source="admin", actor_user_id=admin.id, details={"credits": data.credits}
    )
    await audit.record(
        session,
        "billing.credits_adjusted",
        actor=admin,
        actor_role=PLATFORM_ADMIN,
        entity_type="billing_account",
        entity_id=account.id,
        company_id=account.company_id,
        details={"credits": data.credits, "reason": data.reason[:200]},
    )
    await session.commit()
    return await _row(session, scope)


async def failed_events(session: AsyncSession, limit: int = 50) -> list[BillingEventItem]:
    rows = await session.scalars(
        select(BillingEvent)
        .where(BillingEvent.status == "failed")
        .order_by(BillingEvent.received_at.desc())
        .limit(limit)
    )
    return [
        BillingEventItem(
            stripe_event_id=r.stripe_event_id,
            type=r.type,
            status=r.status,
            attempts=r.attempts,
            error=r.error,
            received_at=r.received_at,
            account_id=r.account_id,
        )
        for r in rows
    ]


async def payment_problems(session: AsyncSession, limit: int = 50) -> list[CustomerRow]:
    """Customers whose subscription is past due, unpaid or incomplete: the failed payments to follow up."""
    subs = await session.scalars(
        select(BillingSubscription)
        .where(BillingSubscription.status.in_(("past_due", "unpaid", "incomplete")))
        .order_by(BillingSubscription.updated_at.desc())
        .limit(limit)
    )
    rows = []
    for sub in subs:
        account = await _account(session, sub.account_id)
        rows.append(await _row(session, await _scope_of_account(session, account)))
    return rows


async def audit_trail(session: AsyncSession, limit: int = 100) -> list[AuditItem]:
    rows = await session.scalars(
        select(AuditEvent)
        .where(AuditEvent.action.like("billing.%"))
        .order_by(AuditEvent.created_at.desc())
        .limit(limit)
    )
    return [
        AuditItem(
            action=r.action,
            actor_role=r.actor_role,
            company_id=r.company_id,
            entity_id=r.entity_id,
            details=dict(r.details or {}),
            created_at=r.created_at,
        )
        for r in rows
    ]


async def run_reconcile(session: AsyncSession, admin: User, stripe: StripeClient) -> Reconciled:
    report = await reconcile(session, stripe)
    await audit.record(
        session,
        "billing.reconciled",
        actor=admin,
        actor_role=PLATFORM_ADMIN,
        entity_type="billing",
        details={
            "accounts": report.accounts,
            "synced": report.synced,
            "refused": report.refused,
            "failed": report.failed,
        },
    )
    await session.commit()
    return report
