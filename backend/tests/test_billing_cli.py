"""`python -m app.db.billing`: Stripe set up in test mode only and safely re-runnable, and the beta grants that let
enforcement start without taking anything away from anyone."""

import pytest
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.billing.catalog import PLANS
from app.billing.stripe_sync import HANDLED
from app.core.config import settings
from app.db import billing as cli
from app.models import AuditEvent, BillingGrant
from tests.stripe_support import SECRET_KEY, FakeStripe


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeStripe:
    stripe = FakeStripe()
    stripe.prices.clear()  # a new Stripe account: nothing set up yet
    monkeypatch.setattr(cli, "StripeClient", lambda *args, **kwargs: stripe.client)
    monkeypatch.setattr(settings, "stripe_secret_key", SecretStr(SECRET_KEY))
    return stripe


async def test_stripe_setup_refuses_live_keys(fake: FakeStripe, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "stripe_secret_key", SecretStr("sk_live_not_a_real_key"))
    assert await cli.stripe_setup(None) == 1
    monkeypatch.setattr(settings, "stripe_secret_key", None)
    assert await cli.stripe_setup(None) == 1
    assert fake.requests == []


async def test_stripe_setup_makes_the_catalogs_prices_once(
    fake: FakeStripe, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await cli.stripe_setup("https://api.staging.example/api/v1/billing/stripe/webhook") == 0
    paid = [p for p in PLANS.values() if not p.free]
    assert len(fake.products) == len(paid) == 7
    assert len(fake.prices) == 14
    for plan in paid:
        assert fake.prices[f"hirvello_{plan.code}_monthly"]["unit_amount"] == plan.monthly_cents
        assert fake.prices[f"hirvello_{plan.code}_annual"]["unit_amount"] == plan.monthly_cents * 10
    configs = {c["metadata"]["hirvello_category"]: c for c in fake.portal_configurations}
    assert set(configs) == {"candidate", "small_business", "recruiter"}
    candidate = configs["candidate"]["features"]["subscription_update"]
    assert {p["product"] for p in candidate["products"]} == {"hirvello_candidate_plus", "hirvello_candidate_pro"}
    assert candidate["proration_behavior"] == "always_invoice"
    assert candidate["schedule_at_period_end"]["conditions"] == [
        {"type": "decreasing_item_amount"},
        {"type": "shortening_interval"},
    ]
    assert configs["recruiter"]["features"]["subscription_cancel"]["mode"] == "at_period_end"
    [endpoint] = fake.webhook_endpoints
    assert set(endpoint["enabled_events"]) == HANDLED and endpoint["api_version"] == settings.stripe_api_version
    printed = capsys.readouterr().out
    assert "whsec_" not in printed and SECRET_KEY not in printed  # no secret is ever printed
    assert '"candidate":"bpc_' in printed

    # Again: what exists is kept.
    created = len(fake.sent("POST", "/v1/prices"))
    assert await cli.stripe_setup(None) == 0
    assert len(fake.sent("POST", "/v1/prices")) == created and len(fake.sent("POST", "/v1/products")) == 7
    # A price that differs from the catalog is reported, never changed.
    fake.prices["hirvello_recruiter_pro_monthly"]["unit_amount"] = 19900
    assert await cli.stripe_setup(None) == 1
    assert "MISMATCH hirvello_recruiter_pro_monthly" in capsys.readouterr().out
    assert fake.prices["hirvello_recruiter_pro_monthly"]["unit_amount"] == 19900


async def test_beta_grants_cover_everyone_without_a_plan_and_only_with_apply(
    sessions: async_sessionmaker[AsyncSession], monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(cli, "get_sessionmaker", lambda: sessions)
    assert await cli.grant_beta("recruiter_basic", 90, "Beta customers keep their access", apply=False) == 0
    assert "6 would be granted" in capsys.readouterr().out  # the six seeded recruiting teams
    async with sessions() as session:
        assert (await session.scalars(select(BillingGrant))).all() == []
    assert await cli.grant_beta("recruiter_basic", 90, "Beta customers keep their access", apply=True) == 0
    async with sessions() as session:
        grants = (await session.scalars(select(BillingGrant))).all()
        assert len(grants) == 6 and {(g.kind, g.plan_code) for g in grants} == {("beta", "recruiter_basic")}
        audits = (await session.scalars(select(AuditEvent).where(AuditEvent.action == "billing.grant_added"))).all()
        assert len(audits) == 6 and {a.actor_role for a in audits} == {"operator"}
    capsys.readouterr()
    assert await cli.grant_beta("recruiter_basic", 90, "again", apply=True) == 0
    assert "0 granted" in capsys.readouterr().out  # already covered: nothing twice
    assert await cli.grant_beta("candidate_basic", 90, "free plans need no grant", apply=True) == 1
