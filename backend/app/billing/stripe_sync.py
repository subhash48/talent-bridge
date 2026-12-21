"""Stripe is the source of truth for paid plans. This is how its word reaches Hirvello: verified webhooks, and a
reconciliation that re-reads every customer's subscriptions (python -m app.db.billing reconcile, on a schedule).

A webhook is applied only after its signature is verified (stripe_client.verify_signature). Its event id is kept in
billing_events, so a repeated delivery is acknowledged without being applied again. The event's own copy of the
subscription is never trusted for state: the subscription is read back from Stripe at the moment of processing, so
events that arrive late or out of order can't roll a plan back to an older state. Applying is idempotent, and it
locks the account first, so two deliveries for one account apply one after the other.

What's applied: the plan (from the price's lookup_key, which only catalog prices have), the interval, Stripe's
status, the billing period, a cancellation at period end, a scheduled change (a downgrade made in the customer
portal), and when a payment started failing. Every change is a billing_history row and an audit event.

Things that are refused rather than applied, each recorded for an administrator: a price Hirvello's catalog doesn't
know, a subscription whose metadata names another account, a second live subscription for an account that already
has one (Hirvello doesn't grant it twice; an administrator refunds or cancels it in Stripe), and a live-mode event
reaching a test-mode deployment or the reverse.
"""

import logging
import re
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.billing import entitlements
from app.billing.catalog import PLANS, Category, plan_for_lookup_key
from app.billing.entitlements import LIVE_STATUSES
from app.billing.stripe_client import InvalidSignature, StripeClient, StripeError, verify_signature
from app.core.config import settings
from app.core.database import insert_if_absent
from app.models import BillingAccount, BillingEvent, BillingHistory, BillingSubscription, Company
from app.models.base import utcnow
from app.services import audit

logger = logging.getLogger(__name__)

_LOG_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")


def _log_safe(value: Any) -> str:
    """Return a single-line, control-character-safe representation for logs."""
    text = str(value)
    text = text.replace("\r", "").replace("\n", "")
    return _LOG_CONTROL_CHARS.sub("", text)

HANDLED = frozenset(
    {
        "checkout.session.completed",
        "checkout.session.expired",
        "customer.subscription.created",
        "customer.subscription.updated",
        "customer.subscription.deleted",
        "customer.subscription.paused",
        "customer.subscription.resumed",
        "customer.subscription.trial_will_end",
        "invoice.paid",
        "invoice.payment_failed",
        "invoice.payment_action_required",
    }
)
STATUSES = frozenset(
    {"trialing", "active", "past_due", "unpaid", "canceled", "incomplete", "incomplete_expired", "paused"}
)


def _time(value: Any) -> datetime | None:
    return datetime.fromtimestamp(int(value), UTC) if isinstance(value, int | float) and value > 0 else None


def _id(value: Any) -> str | None:
    """An id from a field that is either the id or the expanded object."""
    if isinstance(value, str):
        return value
    if isinstance(value, dict) and isinstance(value.get("id"), str):
        return value["id"]
    return None


def invoice_subscription_id(invoice: dict[str, Any]) -> str | None:
    """Where an invoice names its subscription: parent.subscription_details.subscription since API version 2025-03-31,
    invoice.subscription before it."""
    parent = invoice.get("parent") or {}
    details = parent.get("subscription_details") or {} if isinstance(parent, dict) else {}
    return _id(details.get("subscription")) or _id(invoice.get("subscription"))


def first_item(subscription: dict[str, Any]) -> dict[str, Any]:
    items = (subscription.get("items") or {}).get("data") or []
    return items[0] if items and isinstance(items[0], dict) else {}


def period(subscription: dict[str, Any]) -> tuple[datetime | None, datetime | None]:
    """The current billing period: on the subscription item since API version 2025-03-31, on the subscription before."""
    item = first_item(subscription)
    start = item.get("current_period_start", subscription.get("current_period_start"))
    end = item.get("current_period_end", subscription.get("current_period_end"))
    return _time(start), _time(end)


@dataclass
class Applied:
    account_id: uuid.UUID | None
    changes: list[str] = field(default_factory=list)
    refused: str | None = None


async def account_for_customer(session: AsyncSession, customer_id: str | None) -> BillingAccount | None:
    if not customer_id:
        return None
    return await session.scalar(select(BillingAccount).where(BillingAccount.stripe_customer_id == customer_id))


async def _category(session: AsyncSession, account: BillingAccount) -> Category:
    """The account's category now: a workspace's follows how it hires today."""
    if account.company_id is None:
        return Category.CANDIDATE
    company = await session.get(Company, account.company_id)
    return entitlements.category_of(company) if company is not None else Category(account.category)


async def history(
    session: AsyncSession,
    account: BillingAccount,
    kind: str,
    *,
    source: str = "stripe",
    from_plan: str | None = None,
    to_plan: str | None = None,
    from_status: str | None = None,
    to_status: str | None = None,
    event_id: str | None = None,
    actor_user_id: uuid.UUID | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    """One billing_history row. An event applied twice records its change once. A change Stripe or Hirvello's own
    processes made is also audited here (actor system); a person's change is audited by the caller, with the person."""
    if event_id is not None and await session.scalar(
        select(BillingHistory.id).where(BillingHistory.stripe_event_id == event_id, BillingHistory.kind == kind)
    ):
        return
    session.add(
        BillingHistory(
            id=uuid.uuid4(),
            account_id=account.id,
            kind=kind,
            from_plan=from_plan,
            to_plan=to_plan,
            from_status=from_status,
            to_status=to_status,
            source=source,
            stripe_event_id=event_id,
            actor_user_id=actor_user_id,
            details=details or {},
            created_at=utcnow(),
        )
    )
    if source not in ("stripe", "system"):
        return
    await audit.record(
        session,
        f"billing.{kind}",
        actor=None,
        actor_role="system",
        entity_type="billing_account",
        entity_id=account.id,
        company_id=account.company_id,
        details={"from_plan": from_plan, "to_plan": to_plan, "from_status": from_status, "to_status": to_status},
    )


async def _scheduled(
    stripe: StripeClient, subscription: dict[str, Any], now: datetime
) -> tuple[str | None, str | None, datetime | None]:
    """The plan Stripe will switch to at a future phase of the subscription's schedule (a downgrade made in the
    customer portal), or Nones."""
    schedule_id = _id(subscription.get("schedule"))
    if not schedule_id:
        return None, None, None
    try:
        schedule = await stripe.retrieve_subscription_schedule(schedule_id)
    except StripeError as exc:
        logger.warning("billing.schedule_unreadable schedule=%s error=%s", schedule_id, exc.code)
        return None, None, None
    for phase in schedule.get("phases") or []:
        starts = _time(phase.get("start_date"))
        if starts is None or starts <= now:
            continue
        items = phase.get("items") or []
        price = items[0].get("price") if items else None
        lookup = price.get("lookup_key") if isinstance(price, dict) else None
        found = plan_for_lookup_key(lookup)
        if found:
            return found[0].code, found[1].value, starts
    return None, None, None


async def apply_subscription(
    session: AsyncSession,
    stripe: StripeClient,
    account: BillingAccount,
    data: dict[str, Any],
    *,
    event_id: str | None = None,
) -> Applied:
    """Bring the account's subscription row to what Stripe says, record what changed, and commit nothing (the caller
    commits). The account is locked for the rest of the caller's transaction."""
    await session.execute(select(BillingAccount).where(BillingAccount.id == account.id).with_for_update(key_share=True))
    result = Applied(account.id)
    now = utcnow()
    subscription_id = _id(data.get("id"))
    status = data.get("status")
    if not subscription_id or status not in STATUSES:
        result.refused = "unreadable_subscription"
        return result
    metadata = data.get("metadata") or {}
    named = metadata.get("billing_account_id")
    if named and named != str(account.id):
        logger.error("billing.metadata_mismatch subscription=%s account=%s", subscription_id, account.id)
        await history(
            session, account, "refused_metadata_mismatch", event_id=event_id, details={"subscription": subscription_id}
        )
        result.refused = "metadata_mismatch"
        return result
    price = first_item(data).get("price") or {}
    found = plan_for_lookup_key(price.get("lookup_key") if isinstance(price, dict) else None)
    if found is None:
        logger.error("billing.unknown_price subscription=%s price=%s", subscription_id, _id(price))
        await history(
            session, account, "refused_unknown_price", event_id=event_id, details={"subscription": subscription_id}
        )
        result.refused = "unknown_price"
        return result
    plan, interval = found
    category = await _category(session, account)
    if plan.category != category:
        # Stored as Stripe says, but entitlements ignore a plan of another category, so it grants nothing.
        logger.error(
            "billing.category_mismatch subscription=%s plan=%s account=%s", subscription_id, plan.code, account.id
        )
        await history(session, account, "category_mismatch", to_plan=plan.code, event_id=event_id)

    row = await session.scalar(
        select(BillingSubscription)
        .where(BillingSubscription.account_id == account.id)
        .execution_options(populate_existing=True)
    )
    if row is not None and row.stripe_subscription_id != subscription_id:
        if row.status in LIVE_STATUSES and status in LIVE_STATUSES:
            # Two live subscriptions for one account (two checkouts completed at once): the first stays, and the second
            # grants nothing until an administrator cancels and refunds it in Stripe.
            logger.error(
                "billing.duplicate_subscription account=%s kept=%s other=%s",
                account.id,
                row.stripe_subscription_id,
                subscription_id,
            )
            await history(
                session,
                account,
                "duplicate_subscription",
                to_plan=plan.code,
                to_status=status,
                event_id=event_id,
                details={"kept": row.stripe_subscription_id, "duplicate": subscription_id},
            )
            result.refused = "duplicate_subscription"
            return result
        if status not in LIVE_STATUSES and row.status in LIVE_STATUSES:
            result.refused = "stale_subscription"  # an old, ended subscription; the live one stays
            return result

    start, end = period(data)
    scheduled_plan, scheduled_interval, scheduled_at = await _scheduled(stripe, data, now)
    previous = (
        {
            "plan": row.plan_code,
            "interval": row.interval,
            "status": row.status,
            "cancel": row.cancel_at_period_end,
            "scheduled": row.scheduled_plan_code,
            "same": row.stripe_subscription_id == subscription_id,
        }
        if row is not None
        else None
    )
    if row is None:
        row = BillingSubscription(
            id=uuid.uuid4(), account_id=account.id, stripe_subscription_id=subscription_id, created_at=now
        )
        session.add(row)
    elif row.stripe_subscription_id != subscription_id:
        row.stripe_subscription_id = subscription_id
        row.past_due_since = None
    row.plan_code = plan.code
    row.interval = interval.value
    row.status = status
    row.stripe_price_id = _id(price)
    row.unit_amount_cents = price.get("unit_amount") if isinstance(price.get("unit_amount"), int) else None
    row.currency = price.get("currency")
    row.current_period_start, row.current_period_end = start, end
    row.cancel_at_period_end = bool(data.get("cancel_at_period_end"))
    row.cancel_at = _time(data.get("cancel_at"))
    row.canceled_at = _time(data.get("canceled_at"))
    row.ended_at = _time(data.get("ended_at"))
    row.trial_end = _time(data.get("trial_end"))
    row.past_due_since = (row.past_due_since or now) if status == "past_due" else None
    row.scheduled_plan_code, row.scheduled_interval, row.scheduled_change_at = (
        scheduled_plan,
        scheduled_interval,
        scheduled_at,
    )
    row.synced_at = now
    row.updated_at = now
    if status in LIVE_STATUSES and account.checkout_session_id:
        account.checkout_session_id = None

    changes = _changes(previous, plan.code, interval.value, status, row.cancel_at_period_end, scheduled_plan)
    for kind in changes:
        await history(
            session,
            account,
            kind,
            from_plan=previous["plan"] if previous and previous["same"] else None,
            to_plan=scheduled_plan if kind == "downgrade_scheduled" else plan.code,
            from_status=previous["status"] if previous and previous["same"] else None,
            to_status=status,
            event_id=event_id,
            details={"interval": interval.value, "period_end": end.isoformat() if end else None},
        )
    result.changes = changes
    logger.info(
        "billing.subscription_synced account=%s status=%s plan=%s changes=%s", account.id, status, plan.code, changes
    )
    return result


def _changes(
    previous: dict[str, Any] | None, plan: str, interval: str, status: str, cancel: bool, scheduled: str | None
) -> list[str]:
    """What happened, as history kinds, from the row before and Stripe's state now."""
    if previous is None or not previous["same"]:
        if status == "trialing":
            return ["trial_started"]
        if status in ("active", "past_due"):
            return ["subscribed"]
        return [f"status_{status}"]
    kinds: list[str] = []
    old_rank, new_rank = PLANS[previous["plan"]].rank if previous["plan"] in PLANS else -1, PLANS[plan].rank
    if new_rank > old_rank:
        kinds.append("upgraded")
    elif new_rank < old_rank:
        kinds.append("downgraded")
    elif interval != previous["interval"]:
        kinds.append("interval_changed")
    old_status = previous["status"]
    if status != old_status:
        if old_status == "trialing" and status == "active":
            kinds.append("trial_converted")
        elif status == "past_due":
            kinds.append("payment_failed")
        elif old_status in ("past_due", "unpaid") and status == "active":
            kinds.append("payment_recovered")
        elif status == "canceled":
            kinds.append("canceled")
        else:
            kinds.append(f"status_{status}")
    if cancel and not previous["cancel"] and status != "canceled":
        kinds.append("cancel_scheduled")
    elif not cancel and previous["cancel"] and status in ("active", "trialing"):
        kinds.append("reactivated")
    if scheduled and scheduled != previous["scheduled"]:
        kinds.append("downgrade_scheduled")
    return kinds


# Webhooks


class WebhookRejected(Exception):
    """A request that isn't a genuine, usable Stripe event (or payments are off): answered 400, never processed."""


async def handle_webhook(
    session: AsyncSession, stripe: StripeClient | None, payload: bytes, signature: str | None
) -> str:
    """Verify, record and apply one webhook delivery. Returns what happened: processed, ignored or duplicate.
    StripeError (Stripe couldn't be read back) leaves the event failed and propagates, so the route answers 500 and
    Stripe delivers it again later."""
    if stripe is None or settings.stripe_webhook_secret is None:
        raise WebhookRejected("payments aren't configured")
    try:
        event = verify_signature(payload, signature, settings.stripe_webhook_secret.get_secret_value())
    except InvalidSignature as exc:  # never processed
        logger.warning("billing.webhook_rejected reason=%s", exc)
        raise WebhookRejected(str(exc)) from None
    event_id, kind = str(event["id"]), str(event.get("type", ""))
    obj = (event.get("data") or {}).get("object") or {}
    now = utcnow()
    await insert_if_absent(
        session,
        BillingEvent.__table__,
        {
            "id": uuid.uuid4(),
            "stripe_event_id": event_id,
            "type": kind[:100],
            "livemode": bool(event.get("livemode")),
            "stripe_created": _time(event.get("created")),
            "object_id": _id(obj.get("id")) if isinstance(obj, dict) else None,
            "status": "received",
            "attempts": 0,
            "received_at": now,
        },
    )
    row = await session.scalar(
        select(BillingEvent).where(BillingEvent.stripe_event_id == event_id).execution_options(populate_existing=True)
    )
    assert row is not None
    if row.status in ("processed", "ignored"):
        return "duplicate"
    row.attempts += 1
    await session.commit()

    expected_live = settings.stripe_mode == "live"
    if bool(event.get("livemode")) != expected_live or kind not in HANDLED or not isinstance(obj, dict):
        row.status, row.processed_at = "ignored", utcnow()
        await session.commit()
        return "ignored"
    try:
        account_id = await _process(session, stripe, kind, obj, event_id)
    except StripeError as exc:
        await session.rollback()
        row = await session.scalar(select(BillingEvent).where(BillingEvent.stripe_event_id == event_id))
        assert row is not None
        row.status, row.error = "failed", f"{exc.code or 'stripe_error'}: {str(exc)[:300]}"
        await session.commit()
        raise
    row.status = "processed" if account_id is not None else "ignored"
    row.account_id = account_id
    row.processed_at = utcnow()
    row.error = None
    await session.commit()
    return row.status


async def _process(
    session: AsyncSession, stripe: StripeClient, kind: str, obj: dict[str, Any], event_id: str
) -> uuid.UUID | None:
    customer_id = _id(obj.get("customer"))
    account = await account_for_customer(session, customer_id)
    if account is None:
        safe_kind = kind.replace("\r", "").replace("\n", "")
        logger.warning("billing.unknown_customer event=%s type=%s", event_id, safe_kind)
        return None
    if kind == "checkout.session.expired":
        if account.checkout_session_id == obj.get("id"):
            account.checkout_session_id = None
        return account.id
    if kind == "checkout.session.completed":
        subscription_id = _id(obj.get("subscription"))
        if obj.get("mode") != "subscription" or not subscription_id:
            return account.id
    elif kind.startswith("customer.subscription."):
        subscription_id = _id(obj.get("id"))
    else:
        subscription_id = invoice_subscription_id(obj)
    if not subscription_id:
        return account.id
    # Read it from the subscriptions of the customer Hirvello already has on record for this account. The event only
    # says which one: nothing from it goes into a request to Stripe, and it can't point at another customer's.
    owned = await stripe.list_subscriptions(account.stripe_customer_id or "")
    data = next((item for item in owned if item.get("id") == subscription_id), None)
    if data is None:
        logger.warning(
            "billing.subscription_not_owned event=%s type=%s account=%s",
            _log_safe(event_id),
            _log_safe(kind),
            account.id,
        )
        return account.id
    applied = await apply_subscription(session, stripe, account, data, event_id=event_id)
    if kind == "customer.subscription.trial_will_end":
        await history(
            session,
            account,
            "trial_ending",
            to_plan=None,
            event_id=event_id,
            details={"trial_end": data.get("trial_end")},
        )
    elif kind == "invoice.payment_action_required":
        await history(session, account, "payment_action_required", event_id=event_id)
    elif kind == "invoice.payment_failed" and "payment_failed" not in applied.changes:
        await history(session, account, "payment_failed", to_status=str(data.get("status")), event_id=event_id)
    elif kind == "invoice.paid" and obj.get("billing_reason") == "subscription_cycle":
        await history(session, account, "renewed", to_status=str(data.get("status")), event_id=event_id)
    return account.id


# Reconciliation


@dataclass
class Reconciled:
    accounts: int = 0
    synced: int = 0
    refused: int = 0
    failed: int = 0


async def reconcile(session: AsyncSession, stripe: StripeClient) -> Reconciled:
    """Re-read every Stripe customer's subscriptions and apply the current one: catches any webhook that never
    arrived. Safe to run at any time and as often as wanted."""
    report = Reconciled()
    accounts = list(
        await session.scalars(
            select(BillingAccount)
            .where(BillingAccount.stripe_customer_id.is_not(None))
            .order_by(BillingAccount.created_at)
        )
    )
    for account in accounts:
        report.accounts += 1
        try:
            subscriptions = await stripe.list_subscriptions(account.stripe_customer_id or "")
        except StripeError as exc:
            report.failed += 1
            logger.warning("billing.reconcile_failed account=%s error=%s", account.id, exc.code)
            continue
        if not subscriptions:
            continue
        live = [s for s in subscriptions if s.get("status") in LIVE_STATUSES]
        kept = await session.scalar(
            select(BillingSubscription.stripe_subscription_id).where(BillingSubscription.account_id == account.id)
        )
        # The one Hirvello already follows stays current while it's live; otherwise the newest live one, else the newest.
        current = next((s for s in live if s.get("id") == kept), None) or max(
            live or subscriptions, key=lambda s: int(s.get("created") or 0)
        )
        applied = await apply_subscription(session, stripe, account, current)
        for other in (s for s in live if s is not current):
            await apply_subscription(session, stripe, account, other)  # recorded as a duplicate, granting nothing
        await session.commit()
        if applied.refused:
            report.refused += 1
        else:
            report.synced += 1
    return report
