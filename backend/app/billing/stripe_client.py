"""Stripe's REST API, over httpx, for the few calls Hirvello makes. Cards never pass through here: customers enter
them on Stripe's own pages (Checkout and the customer portal), and Hirvello keeps only Stripe's ids.

Every request pins STRIPE_API_VERSION, so responses keep the shape the code reads, and every create sends an
idempotency key, so a retried request can't make a second customer or checkout. The secret key goes only in the
Authorization header and is never logged; errors carry Stripe's code and message, never the request.

Webhook signatures are checked here too (verify_signature), as Stripe documents: HMAC-SHA256 of
"{timestamp}.{raw body}" with the endpoint's signing secret, compared in constant time against every v1 signature
in the Stripe-Signature header, with the timestamp no more than five minutes old.
"""

import hashlib
import hmac
import json
import logging
import re
import time
from functools import cache
from typing import Any
from urllib.parse import urlencode

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

SIGNATURE_TOLERANCE_SECONDS = 300


class StripeError(Exception):
    """Stripe refused a request, or couldn't be reached."""

    def __init__(self, message: str, *, status: int = 0, code: str | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


# A Stripe object id (cus_..., sub_..., cs_test_..., hirvello_candidate_plus): the only thing ever put into a request's
# path, so no value can change which endpoint a request reaches.
STRIPE_ID = re.compile(r"[A-Za-z0-9_]{3,255}")


def path_id(value: str) -> str:
    """The id, checked to be a plain Stripe id before it becomes part of a URL."""
    if not isinstance(value, str) or not STRIPE_ID.fullmatch(value):
        raise StripeError("That isn't a Stripe id.", code="invalid_id")
    return value


class InvalidSignature(Exception):
    """A webhook whose Stripe-Signature doesn't prove it came from Stripe."""


def encode(params: dict[str, Any], prefix: str = "") -> list[tuple[str, str]]:
    """Stripe's form encoding: nested objects as a[b][c], lists as a[0][b] (or a[] for scalars), booleans as
    true/false. None values are left out."""
    pairs: list[tuple[str, str]] = []
    for key, value in params.items():
        name = f"{prefix}[{key}]" if prefix else str(key)
        pairs.extend(_encode_value(name, value))
    return pairs


def _encode_value(name: str, value: Any) -> list[tuple[str, str]]:
    if value is None:
        return []
    if isinstance(value, bool):
        return [(name, "true" if value else "false")]
    if isinstance(value, dict):
        return encode(value, name)
    if isinstance(value, list | tuple):
        pairs: list[tuple[str, str]] = []
        for index, item in enumerate(value):
            if isinstance(item, dict):
                pairs.extend(encode(item, f"{name}[{index}]"))
            else:
                pairs.extend(_encode_value(f"{name}[]", item))
        return pairs
    return [(name, str(value))]


def verify_signature(payload: bytes, header: str | None, secret: str, *, now: float | None = None) -> dict[str, Any]:
    """The event in a webhook body, once its signature proves Stripe sent it; InvalidSignature otherwise."""
    if not header:
        raise InvalidSignature("no Stripe-Signature header")
    timestamp: int | None = None
    signatures: list[str] = []
    for part in header.split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            try:
                timestamp = int(value)
            except ValueError:
                raise InvalidSignature("unreadable timestamp") from None
        elif key == "v1":  # v0 and anything else are ignored: only v1 is a signature to trust
            signatures.append(value)
    if timestamp is None or not signatures:
        raise InvalidSignature("no timestamp or v1 signature")
    expected = hmac.new(secret.encode(), f"{timestamp}.".encode() + payload, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, signature) for signature in signatures):
        raise InvalidSignature("signature doesn't match")
    if abs((now if now is not None else time.time()) - timestamp) > SIGNATURE_TOLERANCE_SECONDS:
        raise InvalidSignature("timestamp outside the tolerance")
    try:
        event = json.loads(payload)
    except ValueError:
        raise InvalidSignature("body isn't JSON") from None
    if not isinstance(event, dict) or not str(event.get("id", "")).startswith("evt_"):
        raise InvalidSignature("not a Stripe event")
    return event


def sign(payload: bytes, secret: str, timestamp: int | None = None) -> str:
    """A Stripe-Signature header for a payload: for tests and the local webhook replay tool."""
    timestamp = int(time.time()) if timestamp is None else timestamp
    signature = hmac.new(secret.encode(), f"{timestamp}.".encode() + payload, hashlib.sha256).hexdigest()
    return f"t={timestamp},v1={signature}"


class StripeClient:
    """The calls Hirvello makes, each one request. Tests replace the client with tests/stripe_support.FakeStripe."""

    def __init__(
        self,
        api_key: str,
        *,
        api_url: str = "https://api.stripe.com",
        api_version: str = "2025-03-31.basil",
        timeout: float = 20.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._key = api_key
        self._url = api_url.rstrip("/")
        self._version = api_version
        self._timeout = timeout
        self._transport = transport

    async def _request(
        self,
        method: str,
        path: str,
        params: dict[str, Any] | None = None,
        *,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {self._key}", "Stripe-Version": self._version}
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        data = encode(params or {})
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                if method == "GET":
                    response = await client.get(f"{self._url}{path}", headers=headers, params=data)
                else:
                    headers["Content-Type"] = "application/x-www-form-urlencoded"
                    response = await client.request(
                        method, f"{self._url}{path}", headers=headers, content=urlencode(data)
                    )
        except httpx.HTTPError as exc:
            raise StripeError(f"Stripe couldn't be reached ({exc.__class__.__name__})") from exc
        try:
            body = response.json()
        except ValueError:
            body = {}
        if response.status_code >= 400:
            error = body.get("error", {}) if isinstance(body, dict) else {}
            logger.warning(
                "stripe.error %s %s status=%s code=%s", method, path, response.status_code, error.get("code")
            )
            raise StripeError(
                str(error.get("message") or f"Stripe answered HTTP {response.status_code}"),
                status=response.status_code,
                code=error.get("code") or error.get("type"),
            )
        return body if isinstance(body, dict) else {}

    # Customers

    async def create_customer(
        self, *, email: str, name: str, metadata: dict[str, str], idempotency_key: str
    ) -> dict[str, Any]:
        return await self._request(
            "POST",
            "/v1/customers",
            {"email": email, "name": name, "metadata": metadata},
            idempotency_key=idempotency_key,
        )

    # Prices

    async def prices_by_lookup_key(self, lookup_keys: list[str]) -> dict[str, dict[str, Any]]:
        """Active prices by their lookup_key (Stripe takes up to 10 keys a request)."""
        found: dict[str, dict[str, Any]] = {}
        for start in range(0, len(lookup_keys), 10):
            chunk = lookup_keys[start : start + 10]
            page = await self._request("GET", "/v1/prices", {"lookup_keys": chunk, "active": True, "limit": 100})
            for price in page.get("data", []):
                if price.get("lookup_key"):
                    found[price["lookup_key"]] = price
        return found

    # Checkout and the customer portal

    async def create_checkout_session(self, params: dict[str, Any], *, idempotency_key: str) -> dict[str, Any]:
        return await self._request("POST", "/v1/checkout/sessions", params, idempotency_key=idempotency_key)

    async def expire_checkout_session(self, session_id: str) -> None:
        try:
            await self._request("POST", f"/v1/checkout/sessions/{path_id(session_id)}/expire")
        except StripeError as exc:
            # Only an open session can be expired; a completed or already expired one is fine to leave.
            if exc.status not in (400, 404):
                raise

    async def create_portal_session(self, params: dict[str, Any]) -> dict[str, Any]:
        return await self._request("POST", "/v1/billing_portal/sessions", params)

    # Subscriptions and invoices

    async def retrieve_subscription(self, subscription_id: str) -> dict[str, Any]:
        return await self._request("GET", f"/v1/subscriptions/{path_id(subscription_id)}")

    async def list_subscriptions(self, customer_id: str) -> list[dict[str, Any]]:
        """The customer's subscriptions in every status, newest first (Stripe's maximum page: one customer is one
        Hirvello account, which has one subscription at a time)."""
        page = await self._request("GET", "/v1/subscriptions", {"customer": customer_id, "status": "all", "limit": 100})
        return list(page.get("data", []))

    async def retrieve_subscription_schedule(self, schedule_id: str) -> dict[str, Any]:
        """With each phase's price expanded: its lookup_key says which plan a future phase is."""
        return await self._request(
            "GET", f"/v1/subscription_schedules/{path_id(schedule_id)}", {"expand": ["phases.items.price"]}
        )

    async def list_invoices(self, customer_id: str, limit: int = 24) -> list[dict[str, Any]]:
        page = await self._request("GET", "/v1/invoices", {"customer": customer_id, "limit": limit})
        return list(page.get("data", []))

    # Setting Stripe up (python -m app.db.billing stripe-setup, test mode)

    async def create_product(self, params: dict[str, Any], *, idempotency_key: str) -> dict[str, Any]:
        return await self._request("POST", "/v1/products", params, idempotency_key=idempotency_key)

    async def create_price(self, params: dict[str, Any], *, idempotency_key: str) -> dict[str, Any]:
        return await self._request("POST", "/v1/prices", params, idempotency_key=idempotency_key)

    async def retrieve_product(self, product_id: str) -> dict[str, Any] | None:
        try:
            return await self._request("GET", f"/v1/products/{path_id(product_id)}")
        except StripeError as exc:
            if exc.status == 404:
                return None
            raise

    async def create_portal_configuration(self, params: dict[str, Any], *, idempotency_key: str) -> dict[str, Any]:
        return await self._request("POST", "/v1/billing_portal/configurations", params, idempotency_key=idempotency_key)

    async def create_webhook_endpoint(self, params: dict[str, Any], *, idempotency_key: str) -> dict[str, Any]:
        return await self._request("POST", "/v1/webhook_endpoints", params, idempotency_key=idempotency_key)


@cache
def _client(key: str, url: str, version: str, timeout: float) -> StripeClient:
    return StripeClient(key, api_url=url, api_version=version, timeout=timeout)


def get_stripe() -> StripeClient | None:
    """The Stripe client, or None while payments aren't switched on (no key, a refused live key, no webhook secret)."""
    if not settings.stripe_enabled or settings.stripe_secret_key is None:
        return None
    return _client(
        settings.stripe_secret_key.get_secret_value(),
        settings.stripe_api_url,
        settings.stripe_api_version,
        settings.stripe_timeout_seconds,
    )
