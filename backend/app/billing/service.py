"""The billing pages: what a scope's plan is and how much of it is used, and the ways to change it.

Who may do what is decided before this module is reached (core/dependencies.py: a candidate for their own billing,
a workspace member for their workspace's, and only an active workspace opens). Here, `can_manage` adds the billing
rule: a candidate manages their own subscription; in a workspace only its admins (users.role admin) may buy, change
or cancel, and see invoices. Everyone in a workspace may see its plan and usage.

Paying never changes access: checkout for a recruiting team needs a workspace Hirvello approved and verified, and a
small business that pays is still unverified until Hirvello verifies it.

Card details never touch Hirvello: buying is Stripe Checkout, and changing plan, the payment method, cancelling and
invoices are Stripe's customer portal, each opened from here for the scope's own Stripe customer only.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import credits, entitlements
from app.billing.catalog import (
    AI_ACTIONS,
    CATALOG_VERSION,
    CURRENCY,
    PLANS,
    Category,
    Interval,
    Plan,
    plans_for,
)
from app.billing.entitlements import LIVE_STATUSES, Entitlement, Scope
from app.billing.stripe_client import StripeClient, StripeError
from app.billing.stripe_sync import _time, history
from app.core.config import settings
from app.core.enums import UserRole
from app.core.errors import AppError, BadRequestError, ConflictError, ForbiddenError, ServiceUnavailableError
from app.core.rate_limit import RateLimiter
from app.models import AICreditTransaction, BillingGrant, User
from app.models.base import utcnow
from app.schemas.billing import (
    BillingSummary,
    CreditTransactionItem,
    CreditUsage,
    GrantInfo,
    InvoiceItem,
    LimitUsage,
    Notice,
    PlanOption,
    SeatUsage,
    SubscriptionInfo,
)
from app.services import audit

logger = logging.getLogger(__name__)

# Where each category's billing page is, for Stripe to send people back to.
BILLING_PATH = {
    Category.CANDIDATE: "/candidate/billing",
    Category.SMALL_BUSINESS: "/hire/billing",
    Category.RECRUITER: "/recruiter/billing",
}
CHECKOUT_MINUTES = 60
ADMINS_ONLY = "Only your workspace's admins can change its plan or see its invoices."
PAYMENTS_OFF = "Payments aren't switched on yet. Your plan stays as it is; nothing will be charged."

# Creating Checkout and portal sessions calls Stripe: a few a minute per person is plenty.
sessions_limiter = RateLimiter(20, 600, "Too many billing requests. Try again in a few minutes.")


class PaymentsUnavailable(ServiceUnavailableError):
    code = "payments_unavailable"


@dataclass(frozen=True)
class Viewer:
    """Who is looking at which scope's billing, and whether they may manage it."""

    user: User
    scope: Scope

    @property
    def can_manage(self) -> bool:
        if self.scope.category == Category.CANDIDATE:
            return self.scope.user is not None and self.scope.user.id == self.user.id
        return self.user.role == UserRole.ADMIN

    def require_manager(self) -> None:
        if not self.can_manage:
            raise ForbiddenError(ADMINS_ONLY, code="billing_admins_only")


def _change(current: Plan | None, option: Plan, interval: str | None) -> str | None:
    if current is None:
        return None if option.free else "upgrade"
    if option.code == current.code:
        return "current"
    return "upgrade" if option.rank > current.rank else "downgrade"


async def summary(session: AsyncSession, viewer: Viewer) -> BillingSummary:
    scope = viewer.scope
    now = utcnow()
    entitlement = await entitlements.resolve(session, scope, now=now)
    account = entitlement.account
    balance = await credits.balance(session, account.id if account else None, entitlement.limits.ai_credits, now)
    jobs = seats = None
    if scope.company is not None:
        used = await entitlements.active_jobs(session, scope.company.id)
        limit = entitlement.limits.active_jobs
        jobs = LimitUsage(used=used, limit=limit, over=limit is not None and used > limit)
        members, invitations = await entitlements.seats_used(session, scope.company.id, now=now)
        seat_limit = entitlement.limits.seats
        seats = SeatUsage(
            used=members + invitations,
            limit=seat_limit,
            over=seat_limit is not None and members > seat_limit,
            members=members,
            invitations=invitations,
        )
    subscription = entitlement.subscription
    sub_info = None
    if subscription is not None and subscription.status != "incomplete_expired":
        sub_info = SubscriptionInfo(
            status=subscription.status,
            interval=subscription.interval,  # type: ignore[arg-type]
            current_period_end=subscription.current_period_end,
            cancel_at_period_end=subscription.cancel_at_period_end,
            trial_end=subscription.trial_end,
            scheduled_plan=subscription.scheduled_plan_code,
            scheduled_change_at=subscription.scheduled_change_at,
            grace_until=entitlement.grace_until,
        )
    grant = entitlement.grant
    interval = subscription.interval if subscription is not None else None
    options = [
        PlanOption(
            code=p.code,
            name=p.name,
            tier=p.tier.value,
            monthly_cents=p.monthly_cents,
            annual_cents=p.annual_cents,
            ai_credits=p.limits.ai_credits,
            active_jobs=p.limits.active_jobs,
            seats=p.limits.seats,
            change=_change(entitlement.plan, p, interval),
            free=p.free,
        )
        for p in plans_for(scope.category)
    ]
    return BillingSummary(
        category=scope.category.value,
        plan=entitlement.plan_code,
        plan_name=entitlement.plan.name if entitlement.plan else None,
        source=entitlement.source,
        status=entitlement.status,
        features=sorted(entitlement.features),
        credits=CreditUsage(
            allocation=balance.allocation,
            adjustment=balance.adjustment,
            used=balance.used,
            remaining=balance.remaining,
            resets_at=balance.period_end,
        ),
        jobs=jobs,
        seats=seats,
        subscription=sub_info,
        grant=GrantInfo(kind=grant.kind, plan=grant.plan_code, ends_at=grant.ends_at) if grant else None,
        options=options,
        notices=_notices(entitlement, balance, jobs, seats, now),
        can_manage=viewer.can_manage,
        payments_enabled=settings.stripe_enabled,
        trial_available=viewer.can_manage and await _trial_available(session, scope, entitlement),
        enforced=entitlement.enforced,
        catalog_version=CATALOG_VERSION,
    )


def _date(value: datetime) -> str:
    """20 December 2026: unambiguous in every country."""
    return f"{value.day} {value:%B %Y}"


def _notices(
    entitlement: Entitlement, balance: credits.Balance, jobs: LimitUsage | None, seats: SeatUsage | None, now: datetime
) -> list[Notice]:
    notices: list[Notice] = []
    subscription = entitlement.subscription
    if subscription is not None:
        if subscription.status == "past_due":
            until = entitlement.grace_until
            notices.append(
                Notice(
                    kind="past_due",
                    tone="danger",
                    message=(
                        "Your last payment didn't go through. Update your payment method"
                        + (
                            f" by {_date(until)} to keep your plan."
                            if until and until > now
                            else " to restore your plan."
                        )
                    ),
                )
            )
        elif subscription.status in ("unpaid", "incomplete"):
            notices.append(
                Notice(
                    kind="past_due",
                    tone="danger",
                    message="Your payment didn't go through. Update your payment method to restore your plan.",
                )
            )
        if (
            subscription.cancel_at_period_end
            and subscription.status in ("active", "trialing")
            and subscription.current_period_end
        ):
            notices.append(
                Notice(
                    kind="cancel_scheduled",
                    tone="warning",
                    message=f"Your plan ends on {_date(subscription.current_period_end)}. You can keep it from Manage subscription.",
                )
            )
        if subscription.scheduled_plan_code and subscription.scheduled_change_at:
            name = (
                PLANS[subscription.scheduled_plan_code].name
                if subscription.scheduled_plan_code in PLANS
                else "another plan"
            )
            notices.append(
                Notice(
                    kind="downgrade_scheduled",
                    message=f"Your plan changes to {name} on {_date(subscription.scheduled_change_at)}.",
                )
            )
        if (
            subscription.status == "trialing"
            and subscription.trial_end
            and subscription.trial_end - now < timedelta(days=4)
        ):
            notices.append(
                Notice(
                    kind="trial_ending",
                    tone="warning",
                    message=f"Your trial ends on {_date(subscription.trial_end)}, and billing starts then.",
                )
            )
    grant = entitlement.grant
    if grant is not None and grant.ends_at is not None and grant.ends_at - now < timedelta(days=7):
        what = "trial" if grant.kind == "trial" else "complimentary plan"
        notices.append(
            Notice(
                kind="trial_ending",
                tone="warning",
                message=f"Your {what} ends on {_date(grant.ends_at)}. Nothing is charged: choose a plan to keep these features.",
            )
        )
    if jobs is not None and jobs.over:
        notices.append(
            Notice(
                kind="over_jobs",
                tone="warning",
                message=f"{jobs.used} jobs are open and your plan allows {jobs.limit}. They stay open; close some before opening another.",
            )
        )
    if seats is not None and seats.over:
        notices.append(
            Notice(
                kind="over_seats",
                tone="warning",
                message=f"{seats.members} people are in this workspace and your plan includes {seats.limit} seats. Everyone keeps access; no one new can join until it's back under.",
            )
        )
    if balance.total > 0 and balance.remaining == 0:
        notices.append(
            Notice(
                kind="credits_out",
                tone="warning",
                message="This month's AI credits are used up. AI features give their standard answers until they renew.",
            )
        )
    elif balance.total > 0 and balance.remaining <= balance.total // 10:
        notices.append(Notice(kind="credits_low", message=f"{balance.remaining} AI credits left this month."))
    if not entitlement.enforced:
        notices.append(
            Notice(
                kind="beta",
                message="During the beta, nothing is limited or charged: this shows the plan you're on and what you've used.",
            )
        )
    return notices


# Changing plan


async def _ensure_customer(session: AsyncSession, stripe: StripeClient, viewer: Viewer) -> tuple[uuid.UUID, str]:
    """The scope's billing account and its Stripe customer, made once. The idempotency key makes a retry, or two
    requests at once, reuse one customer; the conditional update keeps the first id stored."""
    account = await entitlements.ensure_account(session, viewer.scope)
    if account.stripe_customer_id:
        return account.id, account.stripe_customer_id
    scope = viewer.scope
    name = scope.company.name if scope.company is not None else viewer.user.full_name
    email = viewer.user.email
    customer = await stripe.create_customer(
        email=email,
        name=name,
        metadata={"billing_account_id": str(account.id), "category": scope.category.value},
        idempotency_key=f"hirvello-customer-{account.id}",
    )
    await session.execute(
        update(entitlements.BillingAccount)
        .where(entitlements.BillingAccount.id == account.id, entitlements.BillingAccount.stripe_customer_id.is_(None))
        .values(stripe_customer_id=customer["id"], updated_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    stored = await entitlements.find_account(session, scope)
    assert stored is not None
    await session.refresh(stored)
    return stored.id, stored.stripe_customer_id or customer["id"]


async def _verified_price(stripe: StripeClient, plan: Plan, interval: Interval) -> str:
    """The Stripe price to charge for a plan, once it's checked against the catalog: same amount, currency and interval,
    active. The page showed the catalog's price, so a price that differs is never charged (409 price_mismatch)."""
    key = plan.lookup_key(interval)
    price = (await stripe.prices_by_lookup_key([key])).get(key)
    expected = plan.price_cents(interval)
    recurring = (price or {}).get("recurring") or {}
    if (
        price is None
        or not price.get("active", False)
        or price.get("unit_amount") != expected
        or str(price.get("currency", "")).lower() != CURRENCY
        or recurring.get("interval") != interval.value
    ):
        logger.error("billing.price_mismatch lookup_key=%s expected=%s", key, expected)
        raise ConflictError(
            "This plan's price isn't available to buy right now. Nothing was charged; contact support if it continues.",
            code="price_mismatch",
        )
    return str(price["id"])


def _plan_for(viewer: Viewer, code: str) -> Plan:
    plan = PLANS.get(code)
    if plan is None or plan.category != viewer.scope.category:
        raise BadRequestError("That plan isn't available here.", code="invalid_plan")
    return plan


def _return_url(viewer: Viewer, state: str) -> str:
    return f"{settings.frontend_url.rstrip('/')}{BILLING_PATH[viewer.scope.category]}?{state}"


def _require_payments(stripe: StripeClient | None) -> StripeClient:
    if stripe is None:
        raise PaymentsUnavailable(PAYMENTS_OFF)
    return stripe


async def checkout(
    session: AsyncSession, viewer: Viewer, stripe: StripeClient | None, plan_code: str, interval: Interval
) -> str:
    """A Stripe Checkout page for a first paid plan. A scope that already has a live subscription changes plan in the
    customer portal instead (409 already_subscribed), so nobody pays twice."""
    viewer.require_manager()
    plan = _plan_for(viewer, plan_code)
    if plan.free:
        raise BadRequestError("Basic is free: nothing to buy.", code="plan_is_free")
    scope = viewer.scope
    if scope.category == Category.RECRUITER and (scope.company is None or scope.company.verified_at is None):
        # Approval decides who has a workspace; paying never does. An unverified organization can't buy.
        raise ForbiddenError(
            "Hirvello is still verifying your organization. Plans can be bought once it's verified.",
            code="organization_not_verified",
        )
    stripe = _require_payments(stripe)
    sessions_limiter.check(str(viewer.user.id))
    entitlement = await entitlements.resolve(session, scope)
    if entitlement.subscription is not None and entitlement.subscription.status in LIVE_STATUSES:
        raise ConflictError(
            "You already have a subscription. Change plan from Manage subscription.", code="already_subscribed"
        )
    price_id = await _verified_price(stripe, plan, Interval(interval))
    try:
        account_id, customer_id = await _ensure_customer(session, stripe, viewer)
        account = await entitlements.find_account(session, scope)
        assert account is not None
        if account.checkout_session_id:
            await stripe.expire_checkout_session(account.checkout_session_id)  # only one checkout open at a time
        metadata = {"billing_account_id": str(account_id), "plan": plan.code, "category": scope.category.value}
        params = {
            "mode": "subscription",
            "customer": customer_id,
            "client_reference_id": str(account_id),
            "line_items": [{"price": price_id, "quantity": 1}],
            "success_url": _return_url(viewer, "checkout=success"),
            "cancel_url": _return_url(viewer, "checkout=cancelled"),
            "subscription_data": {"metadata": metadata},
            "metadata": metadata,
            "allow_promotion_codes": settings.billing_allow_promotion_codes,
            "automatic_tax": {"enabled": settings.stripe_automatic_tax},
            "billing_address_collection": "required" if settings.stripe_automatic_tax else "auto",
            "customer_update": {"address": "auto", "name": "auto"} if settings.stripe_automatic_tax else None,
            "expires_at": int((utcnow() + timedelta(minutes=CHECKOUT_MINUTES)).timestamp()),
        }
        created = await stripe.create_checkout_session(
            params, idempotency_key=f"hirvello-checkout-{account_id}-{uuid.uuid4()}"
        )
    except StripeError as exc:
        raise _stripe_unavailable(exc) from None
    account.checkout_session_id = str(created.get("id") or "") or None
    await audit.record(
        session,
        "billing.checkout_started",
        actor=viewer.user,
        actor_role="candidate" if scope.category == Category.CANDIDATE else None,
        entity_type="billing_account",
        entity_id=account_id,
        company_id=scope.company.id if scope.company else None,
        details={"plan": plan.code, "interval": interval},
    )
    await session.commit()
    url = created.get("url")
    if not isinstance(url, str) or not url.startswith("https://"):
        raise _stripe_unavailable(StripeError("Checkout returned no address"))
    return url


async def portal(
    session: AsyncSession,
    viewer: Viewer,
    stripe: StripeClient | None,
    flow: str,
    plan_code: str | None = None,
    interval: Interval | None = None,
) -> str:
    """A page of Stripe's customer portal for the scope's own customer: manage everything, update the payment
    method, cancel at the end of the period, or confirm a change to another plan of the same category (upgrades are
    prorated and charged at once; downgrades wait for the end of the period, as the portal configuration says)."""
    viewer.require_manager()
    stripe = _require_payments(stripe)
    sessions_limiter.check(str(viewer.user.id))
    scope = viewer.scope
    account = await entitlements.find_account(session, scope)
    if account is None or not account.stripe_customer_id:
        raise ConflictError("There's no subscription to manage yet. Choose a plan first.", code="no_subscription")
    entitlement = await entitlements.resolve(session, scope)
    subscription = entitlement.subscription
    live = subscription is not None and subscription.status in LIVE_STATUSES
    configuration = settings.stripe_portal_configurations.get(scope.category.value)
    params: dict[str, object] = {
        "customer": account.stripe_customer_id,
        "return_url": _return_url(viewer, "portal=return"),
        "configuration": configuration,
    }
    try:
        if flow == "payment_method":
            params["flow_data"] = {"type": "payment_method_update"}
        elif flow == "cancel":
            if not live or subscription is None:
                raise ConflictError("There's no subscription to cancel.", code="no_subscription")
            params["flow_data"] = {
                "type": "subscription_cancel",
                "subscription_cancel": {"subscription": subscription.stripe_subscription_id},
            }
        elif flow == "change":
            if not live or subscription is None:
                raise ConflictError("Choose a plan first.", code="no_subscription")
            if not configuration:
                # Without the category's own configuration the portal could offer another category's prices.
                raise ConflictError(
                    "Plan changes aren't set up yet. Contact support to change plan.", code="portal_not_configured"
                )
            if plan_code is None:
                raise BadRequestError("Choose the plan to change to.", code="invalid_plan")
            plan = _plan_for(viewer, plan_code)
            if plan.free:
                raise BadRequestError(
                    "To move to Basic, cancel your subscription: it ends at the end of the period.", code="plan_is_free"
                )
            chosen = Interval(interval or subscription.interval)
            if plan.code == subscription.plan_code and chosen.value == subscription.interval:
                raise ConflictError("You're on this plan already.", code="already_on_plan")
            price_id = await _verified_price(stripe, plan, chosen)
            data = await stripe.retrieve_subscription(subscription.stripe_subscription_id)
            items = (data.get("items") or {}).get("data") or []
            if len(items) != 1:
                raise ConflictError(
                    "This subscription can't be changed here. Contact support.", code="subscription_not_changeable"
                )
            params["flow_data"] = {
                "type": "subscription_update_confirm",
                "subscription_update_confirm": {
                    "subscription": subscription.stripe_subscription_id,
                    "items": [{"id": items[0]["id"], "price": price_id, "quantity": 1}],
                },
                "after_completion": {
                    "type": "redirect",
                    "redirect": {"return_url": _return_url(viewer, "change=done")},
                },
            }
        created = await stripe.create_portal_session(params)
    except StripeError as exc:
        raise _stripe_unavailable(exc) from None
    url = created.get("url")
    if not isinstance(url, str) or not url.startswith("https://"):
        raise _stripe_unavailable(StripeError("The portal returned no address"))
    return url


def _stripe_unavailable(exc: StripeError) -> AppError:
    logger.warning("billing.stripe_unavailable code=%s", exc.code)
    return PaymentsUnavailable("We couldn't reach our payment provider. Nothing was charged; try again in a moment.")


# Trials


async def _trial_available(session: AsyncSession, scope: Scope, entitlement: Entitlement) -> bool:
    if settings.billing_trial_days <= 0 or scope.category == Category.RECRUITER:
        return False
    if entitlement.source != "default":
        return False
    account = entitlement.account
    if account is None:
        return True
    if account.stripe_customer_id is not None:
        return False  # someone who has subscribed before doesn't get a trial
    used = await session.scalar(
        select(BillingGrant.id).where(BillingGrant.account_id == account.id, BillingGrant.kind == "trial")
    )
    return used is None


async def start_trial(session: AsyncSession, viewer: Viewer, plan_code: str) -> None:
    """A no-card trial of a paid plan, once per account, for BILLING_TRIAL_DAYS. It ends by itself; nothing is ever
    charged and nothing converts to a paid plan without the customer choosing one."""
    viewer.require_manager()
    plan = _plan_for(viewer, plan_code)
    if plan.free:
        raise BadRequestError("Basic is free already.", code="plan_is_free")
    entitlement = await entitlements.resolve(session, viewer.scope)
    if not await _trial_available(session, viewer.scope, entitlement):
        raise ConflictError("A trial isn't available for this account.", code="trial_unavailable")
    account = await entitlements.lock_account(session, viewer.scope)
    now = utcnow()
    grant = BillingGrant(
        id=uuid.uuid4(),
        account_id=account.id,
        plan_code=plan.code,
        kind="trial",
        starts_at=now,
        ends_at=now + timedelta(days=settings.billing_trial_days),
        reason="Self-serve trial",
        created_by=viewer.user.id,
        created_at=now,
    )
    session.add(grant)
    await history(
        session,
        account,
        "trial_started",
        source="customer",
        to_plan=plan.code,
        actor_user_id=viewer.user.id,
        details={"days": settings.billing_trial_days},
    )
    await audit.record(
        session,
        "billing.trial_started",
        actor=viewer.user,
        actor_role="candidate" if viewer.scope.category == Category.CANDIDATE else None,
        entity_type="billing_grant",
        entity_id=grant.id,
        company_id=viewer.scope.company.id if viewer.scope.company else None,
        details={"plan": plan.code, "days": settings.billing_trial_days},
    )
    await session.commit()


# Invoices and credits


async def invoices(session: AsyncSession, viewer: Viewer, stripe: StripeClient | None) -> list[InvoiceItem]:
    """The scope's own invoices, from Stripe, for its admins. Empty without payments or a customer."""
    viewer.require_manager()
    account = await entitlements.find_account(session, viewer.scope)
    if stripe is None or account is None or not account.stripe_customer_id:
        return []
    try:
        found = await stripe.list_invoices(account.stripe_customer_id)
    except StripeError as exc:
        raise _stripe_unavailable(exc) from None
    return [
        InvoiceItem(
            number=item.get("number"),
            created=_time(item.get("created")),
            status=item.get("status"),
            amount_due_cents=int(item.get("amount_due") or 0),
            amount_paid_cents=int(item.get("amount_paid") or 0),
            currency=str(item.get("currency") or CURRENCY),
            hosted_invoice_url=_https(item.get("hosted_invoice_url")),
            invoice_pdf=_https(item.get("invoice_pdf")),
        )
        for item in found
        if item.get("status") != "draft"
    ]


def _https(value: object) -> str | None:
    return value if isinstance(value, str) and value.startswith("https://") else None


async def credit_history(session: AsyncSession, scope: Scope, limit: int = 50) -> list[CreditTransactionItem]:
    account = await entitlements.find_account(session, scope)
    if account is None:
        return []
    rows = await session.scalars(
        select(AICreditTransaction)
        .where(AICreditTransaction.account_id == account.id)
        .order_by(AICreditTransaction.created_at.desc())
        .limit(limit)
    )
    return [
        CreditTransactionItem(
            id=row.id,
            kind=row.kind,
            credits=row.credits,
            action=row.action,
            action_label=AI_ACTIONS[row.action].label if row.action in AI_ACTIONS else None,
            reason=row.reason,
            created_at=row.created_at,
        )
        for row in rows
    ]
