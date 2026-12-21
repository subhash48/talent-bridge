"""Paying for a plan, end to end through the API against the in-memory Stripe (tests/stripe_support.py): Checkout,
Stripe's signed webhooks as the only source of paid status, upgrades, downgrades at the end of the period,
cancellation, failed payments and their grace, trials, renewals, the customer portal, invoices and reconciliation.

Every webhook is delivered as Stripe would send it, signed with the test secret; nothing here reaches Stripe.
"""

from datetime import timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.core.enums import UserRole
from app.db.seed import seed_id
from app.db.seed_data import SAM
from app.models import (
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
from tests.conftest import API, link
from tests.stripe_support import FakeStripe, event, signed

ENCORD = seed_id("company", "encord")
SAMS_CAFE = seed_id("company", "sams-cafe")
WEBHOOK = f"{API}/billing/stripe/webhook"
CANDIDATE = f"{API}/candidate/billing"
WORKSPACE = f"{API}/workspace/billing"


def code(response: Any) -> str:
    return response.json()["error"]["code"]


async def deliver(http: AsyncClient, kind: str, obj: dict[str, Any], **options: Any) -> Any:
    body, headers = signed(event(kind, obj, **options))
    return await http.post(WEBHOOK, content=body, headers=headers)


async def checkout(
    client: AsyncClient, stripe: FakeStripe, plan: str, interval: str = "month", **kw: Any
) -> dict[str, Any]:
    url = CANDIDATE if plan.startswith("candidate") else WORKSPACE
    response = await client.post(f"{url}/checkout", json={"plan": plan, "interval": interval}, **kw)
    assert response.status_code == 200, response.text
    assert response.json()["url"].startswith("https://checkout.stripe.com/")
    return list(stripe.checkout_sessions.values())[-1]


async def complete(
    anonymous: AsyncClient,
    stripe: FakeStripe,
    session: dict[str, Any],
    plan: str,
    interval: str = "month",
    **fields: Any,
) -> dict[str, Any]:
    """The customer pays in Checkout: Stripe makes the subscription and says so."""
    subscription = stripe.subscribe(
        session["customer"], plan, interval, metadata=session["subscription_data"]["metadata"], **fields
    )
    session["status"] = "complete"
    done = await deliver(
        anonymous,
        "checkout.session.completed",
        {
            "id": session["id"],
            "object": "checkout.session",
            "mode": "subscription",
            "customer": session["customer"],
            "subscription": subscription["id"],
        },
    )
    assert done.status_code == 200 and done.json()["status"] == "processed", done.text
    return subscription


async def changed(
    anonymous: AsyncClient, subscription: dict[str, Any], kind: str = "customer.subscription.updated"
) -> None:
    response = await deliver(anonymous, kind, dict(subscription))
    assert response.status_code == 200, response.text


async def history(sessions: async_sessionmaker[AsyncSession]) -> list[str]:
    async with sessions() as session:
        return list(await session.scalars(select(BillingHistory.kind).order_by(BillingHistory.created_at)))


@pytest.fixture
async def ada(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    """Encord's workspace admin: who may buy Encord's plan (Alex is a recruiter there)."""
    async with sessions() as session:
        session.add(
            User(email="ada.admin@encord.example", full_name="Ada Admin", role=UserRole.ADMIN, company_id=ENCORD)
        )
        await session.commit()
    return await link(sessions, "ada.admin@encord.example")


@pytest.fixture
async def sam(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    """Sam's Cafe's owner, its workspace admin: a small business."""
    return await link(sessions, SAM["email"])


async def test_without_stripe_nothing_can_be_bought_and_nothing_breaks(client: AsyncClient) -> None:
    summary = (await client.get(CANDIDATE)).json()
    assert (summary["plan"], summary["source"], summary["status"]) == ("candidate_basic", "default", "free")
    assert summary["payments_enabled"] is False and summary["credits"]["allocation"] == 5
    refused = await client.post(f"{CANDIDATE}/checkout", json={"plan": "candidate_plus"})
    assert refused.status_code == 503 and code(refused) == "payments_unavailable"
    assert code(await client.post(f"{CANDIDATE}/portal", json={"flow": "manage"})) == "payments_unavailable"
    assert (await client.get(f"{CANDIDATE}/invoices")).json() == []
    # Stripe's webhook is refused too: with payments off there's no secret to trust it with.
    body, headers = signed(event("invoice.paid", {"customer": "cus_x"}))
    assert (await client.post(WEBHOOK, content=body, headers=headers)).status_code == 400


async def test_a_candidate_subscribes_through_checkout_and_the_webhook_activates_it(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    assert session["mode"] == "subscription" and session["line_items"] == [
        {"price": "price_hirvello_candidate_plus_monthly", "quantity": "1"}
    ]
    assert session["subscription_data"]["metadata"]["plan"] == "candidate_plus"
    assert session["success_url"].endswith("/candidate/billing?checkout=success")
    sent = stripe.sent("POST", "/v1/checkout/sessions")[0]
    assert sent["headers"]["idempotency-key"].startswith("hirvello-checkout-")
    # Card details never pass through Hirvello: Checkout is Stripe's own page.
    assert not any(word in str(sent["params"]) for word in ("card", "payment_method_data", "cvc"))
    customer = stripe.customers[session["customer"]]
    assert customer["metadata"]["category"] == "candidate"

    # Paying isn't enough on its own: only Stripe's verified event activates the plan.
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_basic"
    await complete(anonymous, stripe, session, "candidate_plus")
    summary = (await client.get(CANDIDATE)).json()
    assert (summary["plan"], summary["source"], summary["status"]) == ("candidate_plus", "subscription", "active")
    assert summary["credits"]["allocation"] == 100 and summary["subscription"]["interval"] == "month"
    assert {o["code"]: o["change"] for o in summary["options"]} == {
        "candidate_basic": "downgrade",
        "candidate_plus": "current",
        "candidate_pro": "upgrade",
    }
    assert await history(sessions) == ["subscribed"]
    async with sessions() as db:
        audit = await db.scalar(select(AuditEvent).where(AuditEvent.action == "billing.checkout_started"))
        assert audit is not None and audit.details["plan"] == "candidate_plus"


async def test_annual_plans_charge_ten_months(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_pro", "year")
    assert session["line_items"][0]["price"] == "price_hirvello_candidate_pro_annual"
    assert stripe.prices["hirvello_candidate_pro_annual"]["unit_amount"] == 19990
    await complete(anonymous, stripe, session, "candidate_pro", "year")
    summary = (await client.get(CANDIDATE)).json()
    assert (summary["plan"], summary["subscription"]["interval"]) == ("candidate_pro", "year")
    assert summary["credits"]["allocation"] == 300  # credits are monthly, whatever the billing interval
    async with sessions() as db:
        row = await db.scalar(select(BillingSubscription))
        assert row is not None and row.unit_amount_cents == 19990


async def test_checkout_only_sells_the_catalogs_plans_at_the_catalogs_price(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe
) -> None:
    for plan, expected in (
        ("recruiter_basic", "invalid_plan"),
        ("candidate_basic", "plan_is_free"),
        ("candidate_gold", "invalid_plan"),
    ):
        refused = await client.post(f"{CANDIDATE}/checkout", json={"plan": plan})
        assert refused.status_code == 400 and code(refused) == expected
    assert (
        await client.post(f"{CANDIDATE}/checkout", json={"plan": "candidate_plus", "interval": "week"})
    ).status_code == 422
    # A Stripe price that differs from what the pricing page showed is never charged.
    stripe.prices["hirvello_candidate_plus_monthly"]["unit_amount"] = 1099
    mismatch = await client.post(f"{CANDIDATE}/checkout", json={"plan": "candidate_plus"})
    assert mismatch.status_code == 409 and code(mismatch) == "price_mismatch"
    stripe.prices["hirvello_candidate_plus_monthly"]["active"] = False
    assert code(await client.post(f"{CANDIDATE}/checkout", json={"plan": "candidate_plus"})) == "price_mismatch"
    assert stripe.checkout_sessions == {}
    # Once subscribed, changes go through the portal: a second checkout would charge twice.
    session = await checkout(client, stripe, "candidate_pro")
    await complete(anonymous, stripe, session, "candidate_pro")
    again = await client.post(f"{CANDIDATE}/checkout", json={"plan": "candidate_pro"})
    assert again.status_code == 409 and code(again) == "already_subscribed"


async def test_a_new_checkout_closes_the_one_left_open(client: AsyncClient, stripe: FakeStripe) -> None:
    first = await checkout(client, stripe, "candidate_plus")
    second = await checkout(client, stripe, "candidate_pro")
    assert first["status"] == "expired" and second["status"] == "open"
    assert len(stripe.customers) == 1 and second["customer"] == first["customer"]


async def test_only_a_verified_workspaces_admins_buy_its_plan(
    client: AsyncClient, stripe: FakeStripe, ada: dict[str, str], sessions: async_sessionmaker[AsyncSession]
) -> None:
    alex = (await client.get(WORKSPACE)).json()  # a recruiter, not an admin
    assert (alex["category"], alex["plan"], alex["source"], alex["can_manage"]) == ("recruiter", None, "none", False)
    assert alex["credits"]["allocation"] == 0
    for path, body in (
        ("/checkout", {"plan": "recruiter_basic"}),
        ("/portal", {"flow": "manage"}),
        ("/trial", {"plan": "recruiter_plus"}),
    ):
        refused = await client.post(f"{WORKSPACE}{path}", json=body)
        assert refused.status_code == 403 and code(refused) == "billing_admins_only", path
    assert code(await client.get(f"{WORKSPACE}/invoices")) == "billing_admins_only"

    assert (await client.get(WORKSPACE, headers=ada)).json()["can_manage"] is True
    assert (
        code(await client.post(f"{WORKSPACE}/checkout", json={"plan": "candidate_plus"}, headers=ada)) == "invalid_plan"
    )
    # Paying never stands in for Hirvello's verification of the organization.
    async with sessions() as db:
        await db.execute(update(Company).where(Company.id == ENCORD).values(verified_at=None))
        await db.commit()
    unverified = await client.post(f"{WORKSPACE}/checkout", json={"plan": "recruiter_basic"}, headers=ada)
    assert unverified.status_code == 403 and code(unverified) == "organization_not_verified"
    assert stripe.customers == {}
    async with sessions() as db:
        await db.execute(update(Company).where(Company.id == ENCORD).values(verified_at=utcnow()))
        await db.commit()
    session = await checkout(client, stripe, "recruiter_plus", headers=ada)
    assert stripe.customers[session["customer"]]["name"] == "Encord"


async def test_a_workspace_waiting_for_approval_has_no_billing_at_all(
    client: AsyncClient, stripe: FakeStripe, ada: dict[str, str], sessions: async_sessionmaker[AsyncSession]
) -> None:
    async with sessions() as db:
        await db.execute(update(Company).where(Company.id == ENCORD).values(status="pending"))
        await db.commit()
    for response in (
        await client.get(WORKSPACE, headers=ada),
        await client.post(f"{WORKSPACE}/checkout", json={"plan": "recruiter_basic"}, headers=ada),
    ):
        assert response.status_code == 403 and code(response) == "workspace_pending"
    assert stripe.requests == []


async def test_a_small_business_buys_from_its_dashboard_and_its_limits_follow(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sam: dict[str, str]
) -> None:
    before = (await client.get(WORKSPACE, headers=sam)).json()
    assert (before["category"], before["plan"], before["can_manage"]) == (
        "small_business",
        "small_business_basic",
        True,
    )
    assert (before["jobs"]["limit"], before["seats"]["limit"], before["credits"]["allocation"]) == (1, 1, 20)
    session = await checkout(client, stripe, "small_business_plus", headers=sam)
    assert session["success_url"].endswith("/hire/billing?checkout=success")
    await complete(anonymous, stripe, session, "small_business_plus")
    after = (await client.get(WORKSPACE, headers=sam)).json()
    assert (after["plan"], after["jobs"]["limit"], after["seats"]["limit"], after["credits"]["allocation"]) == (
        "small_business_plus", 5, 3, 300,
    )  # fmt: skip


async def test_only_genuine_events_for_this_mode_are_processed(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    subscription = stripe.subscribe(
        session["customer"], "candidate_plus", metadata=session["subscription_data"]["metadata"]
    )
    payload, headers = signed(event("customer.subscription.created", subscription))
    for bad in (
        {},
        {
            "Stripe-Signature": signed(event("customer.subscription.created", subscription), secret="whsec_other")[1][
                "Stripe-Signature"
            ]
        },
        {"Stripe-Signature": signed(event("x", {}), timestamp=int(utcnow().timestamp()) - 3600)[1]["Stripe-Signature"]},
    ):
        response = await anonymous.post(WEBHOOK, content=payload, headers={"Content-Type": "application/json", **bad})
        assert response.status_code == 400 and code(response) == "webhook_rejected"
    # A live-mode event reaching a test-mode deployment changes nothing.
    live = await deliver(anonymous, "customer.subscription.created", subscription, livemode=True)
    assert live.json()["status"] == "ignored"
    unhandled = await deliver(anonymous, "customer.created", {"id": "cus_x"})
    assert unhandled.json()["status"] == "ignored"
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_basic"
    assert (await anonymous.post(WEBHOOK, content=payload, headers=headers)).json()["status"] == "processed"
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_plus"


async def test_a_redelivered_event_changes_nothing_twice(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    subscription = stripe.subscribe(
        session["customer"], "candidate_plus", metadata=session["subscription_data"]["metadata"]
    )
    payload, headers = signed(event("customer.subscription.created", subscription, event_id="evt_test_once"))
    assert (await anonymous.post(WEBHOOK, content=payload, headers=headers)).json()["status"] == "processed"
    assert (await anonymous.post(WEBHOOK, content=payload, headers=headers)).json()["status"] == "duplicate"
    assert await history(sessions) == ["subscribed"]
    async with sessions() as db:
        row = await db.scalar(select(BillingEvent).where(BillingEvent.stripe_event_id == "evt_test_once"))
        assert row is not None and (row.status, row.attempts) == ("processed", 1)


async def test_an_unknown_customers_event_is_logged_on_one_line(
    anonymous: AsyncClient, stripe: FakeStripe, caplog: pytest.LogCaptureFixture
) -> None:
    # The event id and type come from the request: line breaks in them never forge a second log line.
    forged = "evt_forged\r\nbilling.event_processed event=evt_fake"
    with caplog.at_level("WARNING", logger="app.billing.stripe_sync"):
        response = await deliver(anonymous, "invoice.paid", {"customer": "cus_nobody"}, event_id=forged)
    assert response.status_code == 200, response.text
    logged = [r.getMessage() for r in caplog.records if r.getMessage().startswith("billing.unknown_customer")]
    assert logged == ["billing.unknown_customer event=evt_forgedbilling.event_processed event=evt_fake type=invoice.paid"]


async def test_an_event_cant_hand_an_account_another_customers_subscription(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    theirs = stripe.subscribe("cus_test_someone_else", "candidate_pro")
    # An event for this account's customer that names a subscription of someone else's: Hirvello reads only the
    # account's own customer's subscriptions, finds no such one, and changes nothing.
    response = await deliver(anonymous, "customer.subscription.updated", {**theirs, "customer": session["customer"]})
    assert response.status_code == 200
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_basic"
    assert await history(sessions) == []
    assert not any(theirs["id"] in request["path"] for request in stripe.requests)  # never asked for by id


async def test_events_arriving_out_of_order_still_leave_stripes_current_state(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    subscription = await complete(anonymous, stripe, session, "candidate_plus")
    older = dict(stripe.subscriptions[subscription["id"]])  # the snapshot an old event carries
    stripe.set_plan(subscription["id"], "candidate_pro")
    await changed(anonymous, stripe.subscriptions[subscription["id"]])
    # The older event arrives late: Hirvello reads the subscription back from Stripe, so it stays on Pro.
    await changed(anonymous, older)
    summary = (await client.get(CANDIDATE)).json()
    assert summary["plan"] == "candidate_pro"
    assert await history(sessions) == ["subscribed", "upgraded"]


async def test_an_upgrade_applies_at_once_with_its_credits(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    subscription = await complete(anonymous, stripe, session, "candidate_plus")
    portal = await client.post(f"{CANDIDATE}/portal", json={"flow": "change", "plan": "candidate_pro"})
    assert portal.status_code == 200 and portal.json()["url"].startswith("https://billing.stripe.com/")
    sent = stripe.portal_sessions[-1]
    assert sent["configuration"] == "bpc_candidate"  # only candidate prices can be picked there
    flow = sent["flow_data"]
    assert flow["type"] == "subscription_update_confirm"
    assert flow["subscription_update_confirm"]["items"] == [
        {"id": f"si_{subscription['id']}", "price": "price_hirvello_candidate_pro_monthly", "quantity": "1"}
    ]
    stripe.set_plan(subscription["id"], "candidate_pro")  # the customer confirms in the portal
    await changed(anonymous, stripe.subscriptions[subscription["id"]])
    summary = (await client.get(CANDIDATE)).json()
    assert (summary["plan"], summary["credits"]["allocation"]) == ("candidate_pro", 300)


async def test_a_downgrade_waits_for_the_end_of_the_period(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_pro")
    subscription = await complete(anonymous, stripe, session, "candidate_pro")
    stripe.schedule_downgrade(subscription["id"], "candidate_plus")
    await changed(anonymous, stripe.subscriptions[subscription["id"]])
    summary = (await client.get(CANDIDATE)).json()
    assert summary["plan"] == "candidate_pro" and summary["subscription"]["scheduled_plan"] == "candidate_plus"
    assert "downgrade_scheduled" in [n["kind"] for n in summary["notices"]]
    # The period ends and Stripe moves the subscription to the new plan.
    stripe.set_plan(subscription["id"], "candidate_plus")
    stripe.update(subscription["id"], schedule=None)
    await changed(anonymous, stripe.subscriptions[subscription["id"]])
    after = (await client.get(CANDIDATE)).json()
    assert (after["plan"], after["subscription"]["scheduled_plan"]) == ("candidate_plus", None)
    assert await history(sessions) == ["subscribed", "downgrade_scheduled", "downgraded"]


async def test_a_cancellation_keeps_the_plan_to_the_end_and_never_deletes_anything(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    applications = len((await client.get(f"{API}/candidate/applications")).json())
    session = await checkout(client, stripe, "candidate_plus")
    subscription = await complete(anonymous, stripe, session, "candidate_plus")
    cancel = await client.post(f"{CANDIDATE}/portal", json={"flow": "cancel"})
    assert cancel.status_code == 200
    assert stripe.portal_sessions[-1]["flow_data"] == {
        "type": "subscription_cancel",
        "subscription_cancel": {"subscription": subscription["id"]},
    }
    stripe.update(subscription["id"], cancel_at_period_end=True)
    await changed(anonymous, stripe.subscriptions[subscription["id"]])
    summary = (await client.get(CANDIDATE)).json()
    assert summary["plan"] == "candidate_plus" and "cancel_scheduled" in [n["kind"] for n in summary["notices"]]
    stripe.update(subscription["id"], status="canceled", ended_at=int(utcnow().timestamp()))
    await changed(anonymous, stripe.subscriptions[subscription["id"]], "customer.subscription.deleted")
    after = (await client.get(CANDIDATE)).json()
    assert (after["plan"], after["source"], after["status"]) == ("candidate_basic", "default", "free")
    assert len((await client.get(f"{API}/candidate/applications")).json()) == applications
    assert await history(sessions) == ["subscribed", "cancel_scheduled", "canceled"]
    # Canceled, they buy again through Checkout.
    assert (await client.post(f"{CANDIDATE}/checkout", json={"plan": "candidate_plus"})).status_code == 200


async def test_a_failed_payment_keeps_the_plan_through_the_grace_period(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    subscription = await complete(anonymous, stripe, session, "candidate_plus")
    stripe.update(subscription["id"], status="past_due")
    failed = await deliver(
        anonymous,
        "invoice.payment_failed",
        {
            "id": "in_1",
            "customer": session["customer"],
            "parent": {"subscription_details": {"subscription": subscription["id"]}},
        },
    )
    assert failed.json()["status"] == "processed"
    summary = (await client.get(CANDIDATE)).json()
    assert (summary["plan"], summary["status"]) == ("candidate_plus", "past_due")
    assert summary["subscription"]["grace_until"] is not None
    assert [n["kind"] for n in summary["notices"] if n["tone"] == "danger"] == ["past_due"]
    async with sessions() as db:  # the grace period runs out
        await db.execute(
            update(BillingSubscription).values(
                past_due_since=utcnow() - timedelta(days=settings.billing_grace_days + 1)
            )
        )
        await db.commit()
    lapsed = (await client.get(CANDIDATE)).json()
    assert (lapsed["plan"], lapsed["status"]) == ("candidate_basic", "past_due")
    # The card is updated and Stripe's retry succeeds: the plan comes back.
    stripe.update(subscription["id"], status="active")
    paid = await deliver(
        anonymous,
        "invoice.paid",
        {
            "id": "in_1",
            "customer": session["customer"],
            "billing_reason": "subscription_cycle",
            "subscription": subscription["id"],
        },
    )
    assert paid.json()["status"] == "processed"
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_plus"
    assert await history(sessions) == ["subscribed", "payment_failed", "payment_recovered", "renewed"]


async def test_a_stripe_trial_converts_and_renews(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    subscription = await complete(anonymous, stripe, session, "candidate_plus", status="trialing", trial_days=3)
    summary = (await client.get(CANDIDATE)).json()
    assert (summary["plan"], summary["status"]) == ("candidate_plus", "trialing")
    assert "trial_ending" in [n["kind"] for n in summary["notices"]]
    await changed(anonymous, stripe.subscriptions[subscription["id"]], "customer.subscription.trial_will_end")
    stripe.update(subscription["id"], status="active", trial_end=None)
    await changed(anonymous, stripe.subscriptions[subscription["id"]])
    assert await history(sessions) == ["trial_started", "trial_ending", "trial_converted"]


async def test_subscriptions_that_dont_add_up_grant_nothing(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    customer = session["customer"]
    # A price Hirvello doesn't sell (made by hand in the Dashboard): refused.
    odd = stripe.subscribe(customer, "candidate_pro")
    odd["items"]["data"][0]["price"]["lookup_key"] = "someone_elses_price"
    await changed(anonymous, odd, "customer.subscription.created")
    # Metadata naming another billing account: refused.
    other = stripe.subscribe(
        customer, "candidate_pro", metadata={"billing_account_id": "00000000-0000-0000-0000-000000000000"}
    )
    await changed(anonymous, other, "customer.subscription.created")
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_basic"
    kinds = await history(sessions)
    assert kinds == ["refused_unknown_price", "refused_metadata_mismatch"]
    for sub in (odd, other):
        stripe.update(sub["id"], status="canceled")
    # Two live subscriptions for one account (two checkouts completed at once): the first is kept, the second refused.
    first = stripe.subscribe(customer, "candidate_plus")
    await changed(anonymous, first, "customer.subscription.created")
    second = stripe.subscribe(customer, "candidate_pro")
    await changed(anonymous, second, "customer.subscription.created")
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_plus"
    assert (await history(sessions))[-2:] == ["subscribed", "duplicate_subscription"]


async def test_a_category_mismatch_is_stored_but_grants_nothing(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sam: dict[str, str]
) -> None:
    session = await checkout(client, stripe, "small_business_plus", headers=sam)
    wrong = stripe.subscribe(session["customer"], "recruiter_pro")
    await changed(anonymous, wrong, "customer.subscription.created")
    summary = (await client.get(WORKSPACE, headers=sam)).json()
    assert summary["plan"] == "small_business_basic" and summary["credits"]["allocation"] == 20


async def test_an_event_that_cant_be_read_back_is_retried_later(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    subscription = stripe.subscribe(
        session["customer"], "candidate_plus", metadata=session["subscription_data"]["metadata"]
    )
    payload, headers = signed(event("customer.subscription.created", subscription, event_id="evt_test_retry"))
    stripe.down = True
    failed = await anonymous.post(WEBHOOK, content=payload, headers=headers)
    assert failed.status_code == 500 and code(failed) == "webhook_failed"  # Stripe will deliver it again
    async with sessions() as db:
        row = await db.scalar(select(BillingEvent).where(BillingEvent.stripe_event_id == "evt_test_retry"))
        assert row is not None and row.status == "failed"
    stripe.down = False
    assert (await anonymous.post(WEBHOOK, content=payload, headers=headers)).json()["status"] == "processed"
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_plus"


async def test_the_portal_opens_only_for_a_customer_and_only_sensible_changes(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert code(await client.post(f"{CANDIDATE}/portal", json={"flow": "manage"})) == "no_subscription"
    session = await checkout(client, stripe, "candidate_plus")
    assert (await client.post(f"{CANDIDATE}/portal", json={"flow": "manage"})).status_code == 200
    assert stripe.portal_sessions[-1]["return_url"].endswith("/candidate/billing?portal=return")
    assert (await client.post(f"{CANDIDATE}/portal", json={"flow": "payment_method"})).status_code == 200
    assert stripe.portal_sessions[-1]["flow_data"] == {"type": "payment_method_update"}
    assert code(await client.post(f"{CANDIDATE}/portal", json={"flow": "cancel"})) == "no_subscription"
    await complete(anonymous, stripe, session, "candidate_plus")
    same = await client.post(f"{CANDIDATE}/portal", json={"flow": "change", "plan": "candidate_plus"})
    assert same.status_code == 409 and code(same) == "already_on_plan"
    yearly = await client.post(
        f"{CANDIDATE}/portal", json={"flow": "change", "plan": "candidate_plus", "interval": "year"}
    )
    assert yearly.status_code == 200
    assert stripe.portal_sessions[-1]["flow_data"]["subscription_update_confirm"]["items"][0]["price"] == (
        "price_hirvello_candidate_plus_annual"
    )
    assert (
        code(await client.post(f"{CANDIDATE}/portal", json={"flow": "change", "plan": "candidate_basic"}))
        == "plan_is_free"
    )
    assert (
        code(await client.post(f"{CANDIDATE}/portal", json={"flow": "change", "plan": "recruiter_pro"}))
        == "invalid_plan"
    )
    monkeypatch.setattr(settings, "stripe_portal_configurations", {})
    unset = await client.post(f"{CANDIDATE}/portal", json={"flow": "change", "plan": "candidate_pro"})
    assert unset.status_code == 409 and code(unset) == "portal_not_configured"


async def test_invoices_are_the_customers_own_and_only_stripes_https_links(
    client: AsyncClient, stripe: FakeStripe, ada: dict[str, str], sam: dict[str, str]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    stripe.invoices[session["customer"]] = [
        {"id": "in_paid", "status": "paid", "number": "HIR-0001", "amount_due": 999, "amount_paid": 999, "currency": "usd",
         "created": 1766000000, "hosted_invoice_url": "https://invoice.stripe.com/i/in_paid", "invoice_pdf": "https://pay.stripe.com/in_paid.pdf"},
        {"id": "in_draft", "status": "draft", "number": "HIR-DRAFT", "amount_due": 999, "currency": "usd", "created": 1766000001},
        {"id": "in_odd", "status": "open", "number": "HIR-0002", "amount_due": 999, "currency": "usd", "created": 1766000002,
         "hosted_invoice_url": "http://example.com/phish", "invoice_pdf": "javascript:alert(1)"},
    ]  # fmt: skip
    items = (await client.get(f"{CANDIDATE}/invoices")).json()
    assert [i["number"] for i in items] == ["HIR-0001", "HIR-0002"]  # drafts aren't invoices yet
    assert (items[0]["amount_paid_cents"], items[0]["hosted_invoice_url"]) == (
        999,
        "https://invoice.stripe.com/i/in_paid",
    )
    assert (items[1]["hosted_invoice_url"], items[1]["invoice_pdf"]) == (None, None)  # only Stripe's https links
    # Another workspace never sees them, nor this candidate's account at all.
    assert (await client.get(f"{WORKSPACE}/invoices", headers=sam)).json() == []
    assert (await client.get(f"{WORKSPACE}/invoices", headers=ada)).json() == []


async def test_reconciliation_applies_what_the_webhooks_missed(
    client: AsyncClient, stripe: FakeStripe, sessions: async_sessionmaker[AsyncSession]
) -> None:
    session = await checkout(client, stripe, "candidate_plus")
    stripe.subscribe(session["customer"], "candidate_pro", metadata=session["subscription_data"]["metadata"])
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_basic"  # no webhook arrived
    async with sessions() as db:
        db.add(User(email="ops@hirvello.example", full_name="Olu Ops", role=UserRole.ADMIN, is_platform_admin=True))
        await db.commit()
    ops = await link(sessions, "ops@hirvello.example")
    report = await client.post(f"{API}/admin/billing/reconcile", headers=ops)
    assert report.json() == {"accounts": 1, "synced": 1, "refused": 0, "failed": 0}
    assert (await client.get(CANDIDATE)).json()["plan"] == "candidate_pro"
    again = await client.post(f"{API}/admin/billing/reconcile", headers=ops)  # safe to run any time
    assert again.json()["synced"] == 1 and await history(sessions) == ["subscribed"]


async def test_a_no_card_trial_is_offered_once_and_ends_by_itself(
    client: AsyncClient, stripe: FakeStripe, ada: dict[str, str], sam: dict[str, str], monkeypatch: pytest.MonkeyPatch,
    sessions: async_sessionmaker[AsyncSession],
) -> None:  # fmt: skip
    assert (await client.get(CANDIDATE)).json()["trial_available"] is False  # off unless BILLING_TRIAL_DAYS is set
    monkeypatch.setattr(settings, "billing_trial_days", 14)
    assert (await client.get(CANDIDATE)).json()["trial_available"] is True
    started = await client.post(f"{CANDIDATE}/trial", json={"plan": "candidate_pro"})
    assert started.status_code == 200, started.text
    summary = started.json()
    assert (summary["plan"], summary["source"], summary["status"]) == ("candidate_pro", "grant", "trialing")
    assert summary["grant"]["kind"] == "trial" and summary["trial_available"] is False
    assert stripe.requests == []  # no card, no customer, nothing in Stripe
    again = await client.post(f"{CANDIDATE}/trial", json={"plan": "candidate_plus"})
    assert again.status_code == 409 and code(again) == "trial_unavailable"
    # Recruiting teams buy after their demo and approval: no self-serve trial.
    assert (
        code(await client.post(f"{WORKSPACE}/trial", json={"plan": "recruiter_plus"}, headers=ada))
        == "trial_unavailable"
    )
    assert (
        await client.post(f"{WORKSPACE}/trial", json={"plan": "small_business_plus"}, headers=sam)
    ).status_code == 200
    # When it ends, they're back on Basic: nothing converts to a paid plan by itself.
    async with sessions() as db:
        account = await db.scalar(select(BillingAccount).where(BillingAccount.user_id.is_not(None)))
        assert account is not None and account.stripe_customer_id is None
        await db.execute(
            update(BillingGrant)
            .where(BillingGrant.account_id == account.id)
            .values(ends_at=utcnow() - timedelta(minutes=1))
        )
        await db.commit()
    after = (await client.get(CANDIDATE)).json()
    assert (after["plan"], after["status"], after["trial_available"]) == ("candidate_basic", "free", False)
