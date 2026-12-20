"""What the billing pages and Hirvello's billing administration send and receive.

No card details, no Stripe secrets and no other customer's anything: a summary is about the caller's own scope, and
invoices come straight from Stripe for that scope's customer only.
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Interval = Literal["month", "year"]
Change = Literal["current", "upgrade", "downgrade", "switch_interval"]
PortalFlow = Literal["manage", "payment_method", "cancel", "change"]


class PlanOption(BaseModel):
    code: str
    name: str
    tier: str
    monthly_cents: int
    annual_cents: int
    ai_credits: int
    active_jobs: int | None
    seats: int | None
    change: Change | None  # how choosing it relates to the current plan
    free: bool


class CreditUsage(BaseModel):
    allocation: int
    adjustment: int
    used: int
    remaining: int
    resets_at: datetime


class LimitUsage(BaseModel):
    used: int
    limit: int | None
    over: bool  # above the plan's limit (after a downgrade): nothing more can be added until it's back under


class SeatUsage(LimitUsage):
    members: int
    invitations: int


class SubscriptionInfo(BaseModel):
    status: str
    interval: Interval
    current_period_end: datetime | None
    cancel_at_period_end: bool
    trial_end: datetime | None
    scheduled_plan: str | None
    scheduled_change_at: datetime | None
    grace_until: datetime | None


class GrantInfo(BaseModel):
    kind: str
    plan: str
    ends_at: datetime | None


class Notice(BaseModel):
    kind: str  # past_due, trial_ending, cancel_scheduled, over_jobs, over_seats, credits_low, credits_out, beta
    message: str
    tone: Literal["info", "warning", "danger"] = "info"


class BillingSummary(BaseModel):
    category: str
    plan: str | None  # the plan code, or None for a recruiting team without a plan
    plan_name: str | None
    source: str  # subscription, grant, default or none
    status: str
    features: list[str]
    credits: CreditUsage
    jobs: LimitUsage | None
    seats: SeatUsage | None
    subscription: SubscriptionInfo | None
    grant: GrantInfo | None
    options: list[PlanOption]
    notices: list[Notice]
    can_manage: bool  # the caller may buy, change or cancel (a candidate; a workspace's admin)
    payments_enabled: bool  # Stripe is set up on this deployment
    trial_available: bool  # a no-card trial the caller may start now
    enforced: bool  # limits are enforced (BILLING_ENFORCED)
    catalog_version: str


class CheckoutRequest(BaseModel):
    plan: str = Field(min_length=3, max_length=60, pattern=r"^[a-z_]+$")
    interval: Interval = "month"


class PortalRequest(BaseModel):
    flow: PortalFlow = "manage"
    plan: str | None = Field(default=None, min_length=3, max_length=60, pattern=r"^[a-z_]+$")
    interval: Interval | None = None


class TrialRequest(BaseModel):
    plan: str = Field(min_length=3, max_length=60, pattern=r"^[a-z_]+$")


class RedirectUrl(BaseModel):
    url: str


class InvoiceItem(BaseModel):
    number: str | None
    created: datetime | None
    status: str | None
    amount_due_cents: int
    amount_paid_cents: int
    currency: str
    hosted_invoice_url: str | None
    invoice_pdf: str | None


class CreditTransactionItem(BaseModel):
    id: uuid.UUID
    kind: str
    credits: int
    action: str | None
    action_label: str | None
    reason: str  # an administrator's adjustment or a refund says why; empty for usage
    created_at: datetime


# Hirvello's billing administration


class CategoryMetrics(BaseModel):
    category: str
    customers: int
    paying: int
    trialing: int
    granted: int
    free: int
    mrr_cents: int


class PlanCount(BaseModel):
    plan: str
    subscriptions: int
    grants: int


class AIUsageRow(BaseModel):
    account_id: uuid.UUID | None
    name: str
    category: str | None
    requests: int
    credits: int
    input_tokens: int
    output_tokens: int
    cost_micros: int


class BillingOverview(BaseModel):
    """Every figure is counted from Hirvello's records of verified Stripe data and its own grants: nothing estimated
    except AI cost (from the providers' list prices). MRR is list price before discounts and taxes."""

    customers: int
    active_subscriptions: int
    trialing: int
    free_accounts: int
    granted_accounts: int
    past_due: int
    mrr_cents: int
    arr_cents: int
    by_category: list[CategoryMetrics]
    plans: list[PlanCount]
    upgrades_30d: int
    downgrades_30d: int
    cancellations_30d: int
    failed_payments_30d: int
    trial_conversions_30d: int
    trials_started_30d: int
    failed_events: int
    ai_usage: list[AIUsageRow]
    ai_cost_micros_month: int
    payments_enabled: bool
    stripe_mode: str | None
    enforced: bool
    currency: str


class CustomerRow(BaseModel):
    account_id: uuid.UUID | None
    company_id: uuid.UUID | None
    user_id: uuid.UUID | None
    name: str
    category: str
    plan: str | None
    source: str
    status: str
    credits_used: int
    credits_total: int
    period_end: datetime | None
    has_stripe_customer: bool


class HistoryItem(BaseModel):
    kind: str
    from_plan: str | None
    to_plan: str | None
    from_status: str | None
    to_status: str | None
    source: str
    created_at: datetime


class GrantItem(BaseModel):
    id: uuid.UUID
    plan: str
    kind: str
    starts_at: datetime
    ends_at: datetime | None
    revoked_at: datetime | None
    reason: str
    active: bool


class CustomerDetail(BaseModel):
    customer: CustomerRow
    summary: BillingSummary
    grants: list[GrantItem]
    history: list[HistoryItem]
    transactions: list[CreditTransactionItem]


class GrantCreate(BaseModel):
    """A plan without payment. Exactly one of company_id and email names the customer (a candidate's email)."""

    company_id: uuid.UUID | None = None
    email: str | None = Field(default=None, max_length=320)
    plan: str = Field(min_length=3, max_length=60, pattern=r"^[a-z_]+$")
    kind: Literal["trial", "promotion", "founding", "beta", "admin"]
    days: int | None = Field(default=None, ge=1, le=730)  # None: until revoked
    reason: str = Field(min_length=3, max_length=500)


class CreditAdjustment(BaseModel):
    credits: int = Field(ge=-100_000, le=100_000)
    reason: str = Field(min_length=3, max_length=500)


class BillingEventItem(BaseModel):
    stripe_event_id: str
    type: str
    status: str
    attempts: int
    error: str | None
    received_at: datetime
    account_id: uuid.UUID | None


class AuditItem(BaseModel):
    action: str
    actor_role: str
    company_id: uuid.UUID | None
    entity_id: uuid.UUID | None
    details: dict[str, object]
    created_at: datetime


class ReconcileResult(BaseModel):
    accounts: int
    synced: int
    refused: int
    failed: int
