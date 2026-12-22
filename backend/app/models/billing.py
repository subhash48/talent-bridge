"""Billing (migration 030): who pays, what Stripe says they pay for, what Hirvello granted them, and their AI credits.

A billing account is one billing scope: a candidate (users.id) or a workspace (companies.id), never both. Everything
else hangs off it. Prices and limits are not stored here: they're in app/billing/catalog.py, and rows only name a
plan by its code. Card details never reach Hirvello: Stripe keeps them, and these tables keep only Stripe's ids.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, JSONType, Timestamps, UUIDPrimaryKey, utcnow


class BillingAccount(UUIDPrimaryKey, Timestamps, Base):
    """One billing scope. Made the first time it's needed (a purchase, a grant, an AI request), at most once per
    candidate and per workspace (the unique keys)."""

    __tablename__ = "billing_accounts"
    __table_args__ = (CheckConstraint("(company_id is null) <> (user_id is null)", name="billing_accounts_one_scope"),)

    # candidate, small_business or recruiter. A workspace's follows how it hires (companies.workspace_mode).
    category: Mapped[str] = mapped_column(Text)
    company_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("companies.id", ondelete="RESTRICT"), unique=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), unique=True)
    stripe_customer_id: Mapped[str | None] = mapped_column(Text, unique=True)
    # The last Checkout Session made for it, expired before another is made so two can't both complete.
    checkout_session_id: Mapped[str | None] = mapped_column(Text)


class BillingSubscription(UUIDPrimaryKey, Timestamps, Base):
    """The account's Stripe subscription, as Stripe last said it was (verified webhooks and reconciliation only).
    One per account: a new subscription after a cancelled one replaces it, and billing_history keeps the story."""

    __tablename__ = "billing_subscriptions"

    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("billing_accounts.id", ondelete="RESTRICT"), unique=True)
    stripe_subscription_id: Mapped[str] = mapped_column(Text, unique=True)
    plan_code: Mapped[str] = mapped_column(Text)
    interval: Mapped[str] = mapped_column(Text)  # month or year
    # trialing, active, past_due, unpaid, canceled, incomplete, incomplete_expired or paused (Stripe's own)
    status: Mapped[str] = mapped_column(Text)
    stripe_price_id: Mapped[str | None] = mapped_column(Text)
    unit_amount_cents: Mapped[int | None]  # what Stripe charges per interval, before discounts
    currency: Mapped[str | None] = mapped_column(Text)
    current_period_start: Mapped[datetime | None]
    current_period_end: Mapped[datetime | None]
    cancel_at_period_end: Mapped[bool] = mapped_column(default=False)
    cancel_at: Mapped[datetime | None]
    canceled_at: Mapped[datetime | None]
    ended_at: Mapped[datetime | None]
    trial_end: Mapped[datetime | None]
    # When it first went past_due; the grace period (BILLING_GRACE_DAYS) runs from here.
    past_due_since: Mapped[datetime | None]
    # A change Stripe will make at the end of the period (a downgrade from the customer portal).
    scheduled_plan_code: Mapped[str | None] = mapped_column(Text)
    scheduled_interval: Mapped[str | None] = mapped_column(Text)
    scheduled_change_at: Mapped[datetime | None]
    synced_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())


class BillingGrant(UUIDPrimaryKey, Base):
    """A plan Hirvello gives an account without a payment: a no-card trial, a promotion, founding-customer access,
    beta access, or an administrator's assignment. It ends at ends_at (null: when revoked) and never charges."""

    __tablename__ = "billing_grants"
    __table_args__ = (Index("billing_grants_account_idx", "account_id", "created_at"),)

    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("billing_accounts.id", ondelete="RESTRICT"))
    plan_code: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)  # trial, promotion, founding, beta or admin
    starts_at: Mapped[datetime] = mapped_column(default=utcnow)
    ends_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    reason: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    revoked_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())


class BillingHistory(UUIDPrimaryKey, Base):
    """What happened to an account's plan, in order: subscribed, upgraded, downgraded, cancelled, a failed payment,
    a trial, a grant. Append-only. The admin metrics count these."""

    __tablename__ = "billing_history"
    __table_args__ = (
        Index("billing_history_account_idx", "account_id", "created_at"),
        Index("billing_history_kind_idx", "kind", "created_at"),
    )

    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("billing_accounts.id", ondelete="RESTRICT"))
    kind: Mapped[str] = mapped_column(Text)
    from_plan: Mapped[str | None] = mapped_column(Text)
    to_plan: Mapped[str | None] = mapped_column(Text)
    from_status: Mapped[str | None] = mapped_column(Text)
    to_status: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str] = mapped_column(Text)  # stripe, admin, customer or system
    stripe_event_id: Mapped[str | None] = mapped_column(Text)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    details: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict)
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())


class BillingEvent(UUIDPrimaryKey, Base):
    """One Stripe webhook event, by Stripe's id: a delivery seen before is acknowledged and not applied twice. Only
    ids and the outcome are kept, never the payload (it can hold a customer's name or address)."""

    __tablename__ = "billing_events"
    __table_args__ = (Index("billing_events_status_idx", "status", "received_at"),)

    stripe_event_id: Mapped[str] = mapped_column(Text, unique=True)
    type: Mapped[str] = mapped_column(Text)
    livemode: Mapped[bool] = mapped_column(default=False)
    stripe_created: Mapped[datetime | None]
    object_id: Mapped[str | None] = mapped_column(Text)
    account_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("billing_accounts.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(Text, default="received")  # received, processed, ignored or failed
    attempts: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None] = mapped_column(Text)
    received_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())
    processed_at: Mapped[datetime | None]


class AICreditPeriod(UUIDPrimaryKey, Timestamps, Base):
    """One account's AI credits for one calendar month (UTC). A new month is a new row with the plan's allocation:
    that is the monthly reset. used only moves through atomic conditional updates (billing/credits.py)."""

    __tablename__ = "ai_credit_periods"
    __table_args__ = (
        UniqueConstraint("account_id", "period_start", name="ai_credit_periods_account_month"),
        CheckConstraint("used >= 0", name="ai_credit_periods_used_nonnegative"),
        CheckConstraint("allocation >= 0", name="ai_credit_periods_allocation_nonnegative"),
        CheckConstraint("allocation + adjustment >= 0", name="ai_credit_periods_balance_nonnegative"),
    )

    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("billing_accounts.id", ondelete="RESTRICT"))
    period_start: Mapped[datetime]
    period_end: Mapped[datetime]
    allocation: Mapped[int] = mapped_column(default=0)
    adjustment: Mapped[int] = mapped_column(default=0)  # an administrator's credits added (or removed) this month
    used: Mapped[int] = mapped_column(default=0)


class AICreditTransaction(UUIDPrimaryKey, Base):
    """Every credit movement: usage (negative), a refund for a request that failed (positive), or an administrator's
    adjustment. Append-only, so a balance can always be explained."""

    __tablename__ = "ai_credit_transactions"
    __table_args__ = (Index("ai_credit_transactions_account_idx", "account_id", "created_at"),)

    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("billing_accounts.id", ondelete="RESTRICT"))
    period_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ai_credit_periods.id", ondelete="RESTRICT"))
    kind: Mapped[str] = mapped_column(Text)  # usage, refund or adjustment
    credits: Mapped[int]
    action: Mapped[str | None] = mapped_column(Text)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(default=utcnow, server_default=func.now())
