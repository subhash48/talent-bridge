"""Plans, subscriptions and AI credits (app/billing).

Four routers, each guarded in router.py:
  public     GET /billing/catalog: the plans and prices the pricing page shows (the same catalog checkout charges);
             POST /billing/stripe/webhook: Stripe's events, verified by Stripe's signature instead of a sign-in.
  candidate  /candidate/billing: the signed-in candidate's own plan.
  workspace  /workspace/billing: the signed-in staff member's workspace plan. Every member sees it; only the
             workspace's admins change it or see its invoices (403 billing_admins_only).
  admin      /admin/billing: Hirvello's platform admins.

Money only moves on Stripe's pages (Checkout and the customer portal): these routes hand out their URLs. Nothing here
takes card details, and nothing a browser sends decides a price or a plan's limits.
"""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request

from app.billing import admin as billing_admin
from app.billing import catalog, service
from app.billing.entitlements import scope_for_candidate, scope_for_company
from app.billing.service import Viewer
from app.billing.stripe_client import StripeClient, StripeError, get_stripe
from app.billing.stripe_sync import WebhookRejected, handle_webhook
from app.core.dependencies import PlatformAdminDep, SessionDep, Workspace, WorkspaceDep, require_candidate
from app.core.errors import AppError, BadRequestError, ServiceUnavailableError
from app.models import User
from app.schemas.billing import (
    AuditItem,
    BillingEventItem,
    BillingOverview,
    BillingSummary,
    CheckoutRequest,
    CreditAdjustment,
    CreditTransactionItem,
    CustomerDetail,
    CustomerRow,
    GrantCreate,
    GrantItem,
    InvoiceItem,
    PortalRequest,
    ReconcileResult,
    RedirectUrl,
    TrialRequest,
)

StripeDep = Annotated[StripeClient | None, Depends(get_stripe)]
CandidateUserDep = Annotated[User, Depends(require_candidate)]

public = APIRouter(prefix="/billing", tags=["billing"])
candidate = APIRouter(prefix="/candidate/billing", tags=["billing"])
workspace = APIRouter(prefix="/workspace/billing", tags=["billing"])
admin = APIRouter(prefix="/admin/billing", tags=["admin billing"])


class WebhookFailed(AppError):
    """Stripe couldn't be read back: 500, so Stripe delivers the event again later."""

    status_code = 500
    code = "webhook_failed"


@public.get("/catalog", summary="Plans and prices")
async def get_catalog() -> dict[str, Any]:
    """Every plan, its price in cents (monthly, and annual at 10 months), limits, features and what is still planned.
    The pricing page shows these; checkout charges them (it refuses a Stripe price that differs)."""
    return catalog.export()


@public.post("/stripe/webhook", summary="Stripe webhook receiver")
async def stripe_webhook(
    request: Request,
    session: SessionDep,
    stripe: StripeDep,
    stripe_signature: Annotated[str | None, Header(alias="Stripe-Signature")] = None,
) -> dict[str, str]:
    """400 for anything that isn't a genuine event for this account's mode (and while payments are off), 500 when
    Stripe couldn't be read back, so it retries. A duplicate delivery answers 200 and changes nothing."""
    try:
        status = await handle_webhook(session, stripe, await request.body(), stripe_signature)
    except WebhookRejected as exc:
        raise BadRequestError("Webhook rejected.", code="webhook_rejected") from exc
    except StripeError as exc:
        raise WebhookFailed("Couldn't process the event yet.") from exc
    return {"status": status}


def _candidate(user: User) -> Viewer:
    return Viewer(user, scope_for_candidate(user))


def _workspace(ws: Workspace) -> Viewer:
    return Viewer(ws.user, scope_for_company(ws.company))


async def _summary(session: SessionDep, viewer: Viewer) -> BillingSummary:
    return await service.summary(session, viewer)


# The candidate's own plan.


@candidate.get("", response_model=BillingSummary, summary="My plan, usage and options")
async def candidate_summary(user: CandidateUserDep, session: SessionDep) -> BillingSummary:
    return await _summary(session, _candidate(user))


@candidate.get("/invoices", response_model=list[InvoiceItem], summary="My invoices")
async def candidate_invoices(user: CandidateUserDep, session: SessionDep, stripe: StripeDep) -> list[InvoiceItem]:
    return await service.invoices(session, _candidate(user), stripe)


@candidate.get("/credits", response_model=list[CreditTransactionItem], summary="My AI credit history")
async def candidate_credits(user: CandidateUserDep, session: SessionDep) -> list[CreditTransactionItem]:
    return await service.credit_history(session, _candidate(user).scope)


@candidate.post("/checkout", response_model=RedirectUrl, summary="Start paying for a plan")
async def candidate_checkout(
    body: CheckoutRequest, user: CandidateUserDep, session: SessionDep, stripe: StripeDep
) -> RedirectUrl:
    return RedirectUrl(url=await service.checkout(session, _candidate(user), stripe, body.plan, body.interval))


@candidate.post("/portal", response_model=RedirectUrl, summary="Change, cancel or update payment")
async def candidate_portal(
    body: PortalRequest, user: CandidateUserDep, session: SessionDep, stripe: StripeDep
) -> RedirectUrl:
    return RedirectUrl(url=await service.portal(session, _candidate(user), stripe, body.flow, body.plan, body.interval))


@candidate.post("/trial", response_model=BillingSummary, summary="Start a free trial (no card)")
async def candidate_trial(body: TrialRequest, user: CandidateUserDep, session: SessionDep) -> BillingSummary:
    viewer = _candidate(user)
    await service.start_trial(session, viewer, body.plan)
    return await _summary(session, viewer)


# The workspace's plan: every member sees it, its admins manage it.


@workspace.get("", response_model=BillingSummary, summary="The workspace's plan, usage and options")
async def workspace_summary(ws: WorkspaceDep, session: SessionDep) -> BillingSummary:
    return await _summary(session, _workspace(ws))


@workspace.get("/invoices", response_model=list[InvoiceItem], summary="The workspace's invoices (admins)")
async def workspace_invoices(ws: WorkspaceDep, session: SessionDep, stripe: StripeDep) -> list[InvoiceItem]:
    return await service.invoices(session, _workspace(ws), stripe)


@workspace.get("/credits", response_model=list[CreditTransactionItem], summary="The workspace's AI credit history")
async def workspace_credits(ws: WorkspaceDep, session: SessionDep) -> list[CreditTransactionItem]:
    return await service.credit_history(session, _workspace(ws).scope)


@workspace.post("/checkout", response_model=RedirectUrl, summary="Start paying for a plan (admins)")
async def workspace_checkout(
    body: CheckoutRequest, ws: WorkspaceDep, session: SessionDep, stripe: StripeDep
) -> RedirectUrl:
    return RedirectUrl(url=await service.checkout(session, _workspace(ws), stripe, body.plan, body.interval))


@workspace.post("/portal", response_model=RedirectUrl, summary="Change, cancel or update payment (admins)")
async def workspace_portal(
    body: PortalRequest, ws: WorkspaceDep, session: SessionDep, stripe: StripeDep
) -> RedirectUrl:
    return RedirectUrl(url=await service.portal(session, _workspace(ws), stripe, body.flow, body.plan, body.interval))


@workspace.post("/trial", response_model=BillingSummary, summary="Start a free trial, no card (admins)")
async def workspace_trial(body: TrialRequest, ws: WorkspaceDep, session: SessionDep) -> BillingSummary:
    viewer = _workspace(ws)
    await service.start_trial(session, viewer, body.plan)
    return await _summary(session, viewer)


# Hirvello's billing administration.


@admin.get("/overview", response_model=BillingOverview, summary="Subscriptions, revenue and AI usage")
async def admin_overview(session: SessionDep) -> BillingOverview:
    return await billing_admin.overview(session)


@admin.get("/customers", response_model=list[CustomerRow], summary="Customers and their plans")
async def admin_customers(
    session: SessionDep,
    q: Annotated[str, Query(max_length=200)] = "",
    category: Annotated[str | None, Query(pattern=r"^(candidate|small_business|recruiter)$")] = None,
) -> list[CustomerRow]:
    return await billing_admin.customers(session, query=q, category=category)


@admin.get("/customers/{account_id}", response_model=CustomerDetail, summary="One customer's billing")
async def admin_customer(account_id: UUID, admin_user: PlatformAdminDep, session: SessionDep) -> CustomerDetail:
    return await billing_admin.detail(session, admin_user, account_id)


@admin.post("/customers/{account_id}/credits", response_model=CustomerRow, summary="Adjust this month's AI credits")
async def admin_adjust_credits(
    account_id: UUID, body: CreditAdjustment, admin_user: PlatformAdminDep, session: SessionDep
) -> CustomerRow:
    return await billing_admin.adjust_credits(session, admin_user, account_id, body)


@admin.post("/grants", response_model=GrantItem, status_code=201, summary="Give a plan without payment")
async def admin_create_grant(body: GrantCreate, admin_user: PlatformAdminDep, session: SessionDep) -> GrantItem:
    return await billing_admin.create_grant(session, admin_user, body)


@admin.post("/grants/{grant_id}/revoke", response_model=GrantItem, summary="End a grant now")
async def admin_revoke_grant(grant_id: UUID, admin_user: PlatformAdminDep, session: SessionDep) -> GrantItem:
    return await billing_admin.revoke_grant(session, admin_user, grant_id)


@admin.get("/payment-problems", response_model=list[CustomerRow], summary="Past due, unpaid and incomplete")
async def admin_payment_problems(session: SessionDep) -> list[CustomerRow]:
    return await billing_admin.payment_problems(session)


@admin.get("/events", response_model=list[BillingEventItem], summary="Stripe events that failed to apply")
async def admin_failed_events(session: SessionDep) -> list[BillingEventItem]:
    return await billing_admin.failed_events(session)


@admin.get("/audit", response_model=list[AuditItem], summary="Billing's audit trail")
async def admin_audit(session: SessionDep) -> list[AuditItem]:
    return await billing_admin.audit_trail(session)


@admin.post("/reconcile", response_model=ReconcileResult, summary="Re-read every subscription from Stripe")
async def admin_reconcile(admin_user: PlatformAdminDep, session: SessionDep, stripe: StripeDep) -> ReconcileResult:
    if stripe is None:
        raise ServiceUnavailableError(service.PAYMENTS_OFF, code="payments_unavailable")
    report = await billing_admin.run_reconcile(session, admin_user, stripe)
    return ReconcileResult(accounts=report.accounts, synced=report.synced, refused=report.refused, failed=report.failed)
