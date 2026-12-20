"""Hirvello's Stripe client: Stripe's form encoding, its webhook signatures, and what each request carries."""

import json
import time

import httpx
import pytest

from app.billing.stripe_client import (
    InvalidSignature,
    StripeClient,
    StripeError,
    encode,
    sign,
    verify_signature,
)
from app.core.config import Settings
from tests.stripe_support import SECRET_KEY, WEBHOOK_SECRET, FakeStripe, unflatten

EVENT = json.dumps({"id": "evt_test_1", "type": "invoice.paid", "data": {"object": {}}}).encode()


def test_nested_parameters_use_stripes_form_encoding() -> None:
    pairs = encode(
        {
            "mode": "subscription",
            "line_items": [{"price": "price_1", "quantity": 1}],
            "subscription_data": {"metadata": {"plan": "candidate_plus"}},
            "expand": ["phases.items.price"],
            "allow_promotion_codes": True,
            "customer_update": None,
        }
    )
    assert pairs == [
        ("mode", "subscription"),
        ("line_items[0][price]", "price_1"),
        ("line_items[0][quantity]", "1"),
        ("subscription_data[metadata][plan]", "candidate_plus"),
        ("expand[]", "phases.items.price"),
        ("allow_promotion_codes", "true"),
    ]
    assert unflatten(pairs)["line_items"] == [{"price": "price_1", "quantity": "1"}]


def test_a_genuine_signature_is_accepted() -> None:
    event = verify_signature(EVENT, sign(EVENT, WEBHOOK_SECRET), WEBHOOK_SECRET)
    assert event["id"] == "evt_test_1"
    # Several v1 signatures (a secret being rolled): any one that matches is enough.
    now = int(time.time())
    header = f"t={now},v1=deadbeef,{sign(EVENT, WEBHOOK_SECRET, now).split(',')[1]}"
    assert verify_signature(EVENT, header, WEBHOOK_SECRET)["id"] == "evt_test_1"


@pytest.mark.parametrize(
    ("payload", "header"),
    [
        (EVENT, None),
        (EVENT, ""),
        (EVENT, sign(EVENT, "whsec_someone_else")),
        (EVENT.replace(b"invoice.paid", b"invoice.voided"), sign(EVENT, WEBHOOK_SECRET)),  # tampered after signing
        (EVENT, sign(EVENT, WEBHOOK_SECRET, int(time.time()) - 301)),  # replayed outside the tolerance
        (EVENT, sign(EVENT, WEBHOOK_SECRET).replace("v1=", "v0=")),  # v0 is never trusted
        (EVENT, "t=notanumber,v1=abc"),
        (b'{"id": "not_an_event"}', sign(b'{"id": "not_an_event"}', WEBHOOK_SECRET)),
        (b"not json", sign(b"not json", WEBHOOK_SECRET)),
    ],
)
def test_anything_else_is_refused(payload: bytes, header: str | None) -> None:
    with pytest.raises(InvalidSignature):
        verify_signature(payload, header, WEBHOOK_SECRET)


async def test_requests_carry_the_key_version_and_idempotency_key() -> None:
    fake = FakeStripe()
    customer = await fake.client.create_customer(
        email="a@example.com", name="A", metadata={"billing_account_id": "x"}, idempotency_key="hirvello-customer-x"
    )
    again = await fake.client.create_customer(
        email="a@example.com", name="A", metadata={"billing_account_id": "x"}, idempotency_key="hirvello-customer-x"
    )
    assert customer["id"] == again["id"] and len(fake.customers) == 1  # a retry never makes a second customer
    sent = fake.requests[0]
    assert sent["headers"]["authorization"] == f"Bearer {SECRET_KEY}"
    assert sent["headers"]["stripe-version"] == "2025-03-31.basil"
    assert sent["headers"]["idempotency-key"] == "hirvello-customer-x"
    assert sent["headers"]["content-type"] == "application/x-www-form-urlencoded"
    assert sent["params"]["metadata"] == {"billing_account_id": "x"}


@pytest.mark.parametrize(
    "bad",
    ["", "../customers", "sub_1/../../customers", "sub_1?expand[]=customer", "sub 1", "sub_1#x", "%2e%2e", "x" * 256],
)
async def test_only_plain_stripe_ids_become_part_of_a_path(bad: str) -> None:
    fake = FakeStripe()
    for call in (
        fake.client.retrieve_subscription,
        fake.client.retrieve_subscription_schedule,
        fake.client.retrieve_product,
        fake.client.expire_checkout_session,
    ):
        with pytest.raises(StripeError) as refused:
            await call(bad)
        assert refused.value.code == "invalid_id"
    assert fake.requests == []  # refused before anything was sent


async def test_stripe_errors_and_outages_become_stripe_errors() -> None:
    fake = FakeStripe()
    fake.fail = lambda method, path: 402
    with pytest.raises(StripeError) as refused:
        await fake.client.retrieve_subscription("sub_x")
    assert refused.value.status == 402
    fake.fail = lambda method, path: None
    fake.down = True
    with pytest.raises(StripeError) as unreachable:
        await fake.client.retrieve_subscription("sub_x")
    assert unreachable.value.status == 0


async def test_expiring_a_finished_checkout_is_not_an_error() -> None:
    fake = FakeStripe()
    created = await fake.client.create_checkout_session({"mode": "subscription"}, idempotency_key="k")
    await fake.client.expire_checkout_session(created["id"])
    await fake.client.expire_checkout_session(created["id"])  # already expired: 400 from Stripe, ignored
    await fake.client.expire_checkout_session("cs_missing")  # 404, ignored


def test_live_keys_are_refused_unless_the_owner_allowed_them() -> None:
    base = {"stripe_webhook_secret": WEBHOOK_SECRET, "_env_file": None}
    assert Settings(stripe_secret_key="sk_test_x", **base).stripe_enabled  # type: ignore[arg-type]
    assert Settings(stripe_secret_key="sk_test_x", **base).stripe_mode == "test"  # type: ignore[arg-type]
    live = Settings(stripe_secret_key="sk_live_x", **base)  # type: ignore[arg-type]
    assert live.stripe_mode == "live" and not live.stripe_enabled
    assert Settings(stripe_secret_key="sk_live_x", stripe_allow_live=True, **base).stripe_enabled  # type: ignore[arg-type]
    assert not Settings(stripe_secret_key="sk_test_x", _env_file=None).stripe_enabled  # no webhook secret: off
    assert not Settings(stripe_secret_key="pk_test_x", **base).stripe_enabled  # type: ignore[arg-type]


def test_the_mock_transport_is_the_only_network_here() -> None:
    client = FakeStripe().client
    assert isinstance(client._transport, httpx.MockTransport)
    assert isinstance(client, StripeClient)
