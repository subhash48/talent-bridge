"""Hirvello's billing administration (/admin/billing): platform admins only, figures from verified data, grants and
credit adjustments that are audited, and no billing detail ever reaching a recruiter's view of a candidate."""

import json
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.enums import UserRole
from app.db.seed import seed_id
from app.db.seed_data import SAM
from app.models import AuditEvent, User
from tests.conftest import API, SOPHIA_EMAIL, application_id, link
from tests.stripe_support import FakeStripe
from tests.test_billing_stripe import checkout, complete

ADMIN = f"{API}/admin/billing"
ENCORD = seed_id("company", "encord")
SAMS_CAFE = seed_id("company", "sams-cafe")


@pytest.fixture
async def ops(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    async with sessions() as session:
        session.add(
            User(email="ops@hirvello.example", full_name="Olu Ops", role=UserRole.ADMIN, is_platform_admin=True)
        )
        await session.commit()
    return await link(sessions, "ops@hirvello.example")


@pytest.fixture
async def sam(sessions: async_sessionmaker[AsyncSession]) -> dict[str, str]:
    return await link(sessions, SAM["email"])


def code(response: Any) -> str:
    return response.json()["error"]["code"]


async def test_only_platform_admins_see_billing_administration(client: AsyncClient, sam: dict[str, str]) -> None:
    for headers in ({}, sam):  # a recruiter, a workspace's own admin
        for path in ("/overview", "/customers", "/events", "/audit", "/payment-problems"):
            assert (await client.get(f"{ADMIN}{path}", headers=headers)).status_code == 403, path
        grant = await client.post(
            f"{ADMIN}/grants",
            json={"company_id": str(ENCORD), "plan": "recruiter_pro", "kind": "admin", "reason": "me"},
            headers=headers,
        )
        assert grant.status_code == 403
    assert (await client.get(f"{API}/candidate/billing/../../admin/billing/overview")).status_code in (403, 404)


async def test_revenue_comes_from_verified_subscriptions_only(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe, ops: dict[str, str], sam: dict[str, str]
) -> None:
    empty = (await client.get(f"{ADMIN}/overview", headers=ops)).json()
    assert (empty["mrr_cents"], empty["active_subscriptions"], empty["payments_enabled"], empty["stripe_mode"]) == (
        0,
        0,
        True,
        "test",
    )
    # A checkout nobody finished is not revenue.
    abandoned = await checkout(client, stripe, "small_business_pro", headers=sam)
    await complete(anonymous, stripe, await checkout(client, stripe, "candidate_plus"), "candidate_plus")
    await complete(
        anonymous,
        stripe,
        await checkout(client, stripe, "small_business_plus", "year", headers=sam),
        "small_business_plus",
        "year",
    )
    assert abandoned["status"] == "expired"
    overview = (await client.get(f"{ADMIN}/overview", headers=ops)).json()
    assert overview["active_subscriptions"] == 2
    assert overview["mrr_cents"] == 999 + round(29000 / 12)  # list price per month, annual spread over twelve
    assert overview["arr_cents"] == overview["mrr_cents"] * 12
    by = {row["category"]: row for row in overview["by_category"]}
    assert (by["candidate"]["paying"], by["small_business"]["paying"], by["recruiter"]["paying"]) == (1, 1, 0)
    plans = {row["plan"]: row["subscriptions"] for row in overview["plans"]}
    assert (plans["candidate_plus"], plans["small_business_plus"], plans["small_business_pro"]) == (1, 1, 0)
    assert overview["enforced"] is False and overview["currency"] == "usd"


async def test_a_grant_gives_a_plan_without_payment_and_is_audited(
    client: AsyncClient, ops: dict[str, str], sessions: async_sessionmaker[AsyncSession]
) -> None:
    body = {
        "email": SOPHIA_EMAIL,
        "plan": "candidate_pro",
        "kind": "founding",
        "days": 30,
        "reason": "Founding customer",
    }
    created = await client.post(f"{ADMIN}/grants", json=body, headers=ops)
    assert created.status_code == 201, created.text
    summary = (await client.get(f"{API}/candidate/billing")).json()
    assert (summary["plan"], summary["source"], summary["status"]) == ("candidate_pro", "grant", "granted")
    assert summary["grant"]["kind"] == "founding" and summary["grant"]["ends_at"] is not None
    async with sessions() as session:
        event = await session.scalar(select(AuditEvent).where(AuditEvent.action == "billing.grant_added"))
        assert event is not None and event.actor_role == "platform_admin" and event.details["plan"] == "candidate_pro"
    revoked = await client.post(f"{ADMIN}/grants/{created.json()['id']}/revoke", headers=ops)
    assert revoked.json()["active"] is False
    assert (await client.get(f"{API}/candidate/billing")).json()["plan"] == "candidate_basic"
    assert code(await client.post(f"{ADMIN}/grants/{created.json()['id']}/revoke", headers=ops)) == "grant_revoked"
    actions = [row["action"] for row in (await client.get(f"{ADMIN}/audit", headers=ops)).json()]
    assert actions[:2] == ["billing.grant_revoked", "billing.grant_added"]


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({"company_id": str(ENCORD), "plan": "candidate_pro"}, "invalid_plan"),  # another category's plan
        ({"company_id": str(SAMS_CAFE), "plan": "small_business_basic"}, "plan_is_free"),
        ({"company_id": str(ENCORD), "email": SOPHIA_EMAIL, "plan": "recruiter_pro"}, "invalid_customer"),
        ({"plan": "recruiter_pro"}, "invalid_customer"),
        ({"email": SAM["email"], "plan": "candidate_pro"}, "customer_not_found"),  # staff aren't candidates
        ({"company_id": str(ENCORD), "plan": "recruiter_gold"}, "invalid_plan"),
    ],
)
async def test_grants_only_fit_their_customer(
    client: AsyncClient, ops: dict[str, str], body: dict[str, str], expected: str
) -> None:
    response = await client.post(f"{ADMIN}/grants", json={**body, "kind": "promotion", "reason": "test"}, headers=ops)
    assert code(response) == expected


async def test_credit_adjustments_are_audited_and_bounded(
    client: AsyncClient, ops: dict[str, str], sam: dict[str, str]
) -> None:
    grant = await client.post(
        f"{ADMIN}/grants",
        json={"company_id": str(SAMS_CAFE), "plan": "small_business_plus", "kind": "beta", "reason": "Beta"},
        headers=ops,
    )
    customers = (await client.get(f"{ADMIN}/customers", params={"category": "small_business"}, headers=ops)).json()
    sams = next(row for row in customers if row["company_id"] == str(SAMS_CAFE))
    assert (sams["plan"], sams["source"], sams["credits_total"]) == ("small_business_plus", "grant", 300)
    account = sams["account_id"]
    added = await client.post(
        f"{ADMIN}/customers/{account}/credits", json={"credits": 50, "reason": "Launch week"}, headers=ops
    )
    assert added.json()["credits_total"] == 350
    too_low = await client.post(
        f"{ADMIN}/customers/{account}/credits", json={"credits": -400, "reason": "oops"}, headers=ops
    )
    assert too_low.status_code == 409 and code(too_low) == "adjustment_too_low"
    assert (
        await client.post(f"{ADMIN}/customers/{account}/credits", json={"credits": 10**6, "reason": "x"}, headers=ops)
    ).status_code == 422
    detail = (await client.get(f"{ADMIN}/customers/{account}", headers=ops)).json()
    assert [t["credits"] for t in detail["transactions"]] == [50]
    assert [h["kind"] for h in detail["history"]] == ["credits_adjusted", "grant_added"]
    assert detail["grants"][0]["id"] == grant.json()["id"]
    # The workspace sees its own credit history; nobody else's.
    own = (await client.get(f"{API}/workspace/billing/credits", headers=sam)).json()
    assert [t["credits"] for t in own] == [50]
    assert (await client.get(f"{API}/workspace/billing/credits")).json() == []  # Encord's (Alex)
    assert (await client.get(f"{API}/candidate/billing/credits")).json() == []  # Sophia's


async def test_a_recruiter_never_sees_what_a_candidate_pays_for(
    client: AsyncClient, anonymous: AsyncClient, stripe: FakeStripe
) -> None:
    """Paid candidates get no preferential treatment: nothing about their plan reaches a hiring team."""
    await complete(anonymous, stripe, await checkout(client, stripe, "candidate_pro"), "candidate_pro")
    assert (await client.get(f"{API}/candidate/billing")).json()["plan"] == "candidate_pro"
    seen = [
        (await client.get(f"{API}/applications")).json(),
        (await client.get(f"{API}/applications/{application_id('sophia-martinez')}")).json(),
        (await client.get(f"{API}/candidates")).json(),
        (await client.get(f"{API}/dashboard")).json(),
    ]
    text = json.dumps(seen).lower()
    for word in ("candidate_pro", "subscription", "billing", "ai_credits", "stripe", "cus_test"):
        assert word not in text, word
