"""An in-memory Stripe behind the real StripeClient (an httpx MockTransport), so the tests exercise Hirvello's own
request encoding, headers and idempotency keys as well as its billing logic. Never the real Stripe: no network, and
no key that works anywhere.

Subscriptions are shaped like API version 2025-03-31.basil (periods on the item), and events are signed with the
test webhook secret exactly as Stripe signs them.
"""

import itertools
import json
import time
from collections.abc import Callable
from typing import Any
from urllib.parse import parse_qsl

import httpx

from app.billing.catalog import PLANS, Interval, plan_for_lookup_key
from app.billing.stripe_client import StripeClient, sign

SECRET_KEY = "sk_test_hirvello_fake_key"  # recognised as test mode; reaches nothing
WEBHOOK_SECRET = "whsec_hirvello_test_secret"
PORTAL_CONFIGURATIONS = {"candidate": "bpc_candidate", "small_business": "bpc_business", "recruiter": "bpc_recruiter"}
MONTH = 30 * 24 * 3600


def unflatten(pairs: list[tuple[str, str]]) -> dict[str, Any]:
    """Stripe's form encoding back into objects: a[b][0][c]=x and a[]=x, as the real API reads them."""
    root: dict[str, Any] = {}
    for key, value in pairs:
        parts = key.replace("]", "").split("[")
        node: Any = root
        for index, part in enumerate(parts):
            last = index == len(parts) - 1
            following = None if last else parts[index + 1]
            child_is_list = following is not None and (following == "" or following.isdigit())
            if isinstance(node, list):
                if part == "":
                    node.append(value if last else ([] if child_is_list else {}))
                    node = node[-1]
                    continue
                position = int(part)
                while len(node) <= position:
                    node.append([] if child_is_list else {})
                if last:
                    node[position] = value
                node = node[position]
            else:
                if last:
                    node[part] = value
                else:
                    node = node.setdefault(part, [] if child_is_list else {})
    return root


class FakeStripe:
    """Customers, prices (from the catalog), Checkout and portal sessions, subscriptions, schedules and invoices."""

    def __init__(self) -> None:
        self.ids = itertools.count(1)
        self.requests: list[dict[str, Any]] = []
        self.customers: dict[str, dict[str, Any]] = {}
        self.prices: dict[str, dict[str, Any]] = {}
        self.products: dict[str, dict[str, Any]] = {}
        self.checkout_sessions: dict[str, dict[str, Any]] = {}
        self.portal_sessions: list[dict[str, Any]] = []
        self.subscriptions: dict[str, dict[str, Any]] = {}
        self.schedules: dict[str, dict[str, Any]] = {}
        self.invoices: dict[str, list[dict[str, Any]]] = {}
        self.portal_configurations: list[dict[str, Any]] = []
        self.webhook_endpoints: list[dict[str, Any]] = []
        self.idempotent: dict[str, httpx.Response] = {}
        self.down = False  # every request fails as if Stripe were unreachable
        self.fail: Callable[[str, str], int | None] = lambda method, path: None  # HTTP status to answer instead
        for plan in PLANS.values():
            if plan.free:
                continue
            for interval in Interval:
                key = plan.lookup_key(interval)
                self.prices[key] = {
                    "id": f"price_{key}",
                    "object": "price",
                    "active": True,
                    "currency": "usd",
                    "unit_amount": plan.price_cents(interval),
                    "lookup_key": key,
                    "recurring": {"interval": interval.value, "interval_count": 1},
                    "product": f"hirvello_{plan.code}",
                }
        self.client = StripeClient(
            SECRET_KEY, api_url="https://stripe.test", transport=httpx.MockTransport(self.handle)
        )

    def _id(self, prefix: str) -> str:
        return f"{prefix}_test{next(self.ids):04d}"

    # The HTTP API

    def handle(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("Stripe is down (test)")
        method, path = request.method, request.url.path
        pairs = list(request.url.params.multi_items()) if method == "GET" else parse_qsl(request.content.decode())
        params = unflatten(pairs)
        key = request.headers.get("Idempotency-Key")
        self.requests.append({"method": method, "path": path, "params": params, "headers": dict(request.headers)})
        if status := self.fail(method, path):
            return httpx.Response(status, json={"error": {"type": "api_error", "message": "Injected failure"}})
        if key and key in self.idempotent:
            return self.idempotent[key]
        response = self._route(method, path, params)
        if key and response.status_code < 400:
            self.idempotent[key] = response
        return response

    def _route(self, method: str, path: str, params: dict[str, Any]) -> httpx.Response:
        parts = path.strip("/").split("/")[1:]  # without "v1"
        ok = lambda body: httpx.Response(200, json=body)
        missing = httpx.Response(404, json={"error": {"type": "invalid_request_error", "code": "resource_missing"}})
        match method, parts:
            case "POST", ["customers"]:
                customer = {"id": self._id("cus"), "object": "customer", **params}
                self.customers[customer["id"]] = customer
                return ok(customer)
            case "GET", ["prices"]:
                keys = params.get("lookup_keys") or []
                return ok({"data": [p for k, p in self.prices.items() if k in keys and p["active"]]})
            case "POST", ["checkout", "sessions"]:
                created = {"id": self._id("cs"), "object": "checkout.session", "status": "open", **params}
                created["url"] = f"https://checkout.stripe.com/c/pay/{created['id']}"
                self.checkout_sessions[created["id"]] = created
                return ok(created)
            case "POST", ["checkout", "sessions", session_id, "expire"]:
                found = self.checkout_sessions.get(session_id)
                if found is None:
                    return missing
                if found["status"] != "open":
                    return httpx.Response(400, json={"error": {"type": "invalid_request_error"}})
                found["status"] = "expired"
                return ok(found)
            case "POST", ["billing_portal", "sessions"]:
                created = {
                    "id": self._id("bps"),
                    **params,
                    "url": f"https://billing.stripe.com/p/session/{self._id('x')}",
                }
                self.portal_sessions.append(created)
                return ok(created)
            case "GET", ["subscriptions", subscription_id]:
                return ok(self.subscriptions[subscription_id]) if subscription_id in self.subscriptions else missing
            case "GET", ["subscriptions"]:
                return ok({"data": [s for s in self.subscriptions.values() if s["customer"] == params.get("customer")]})
            case "GET", ["subscription_schedules", schedule_id]:
                return ok(self.schedules[schedule_id]) if schedule_id in self.schedules else missing
            case "GET", ["invoices"]:
                return ok({"data": self.invoices.get(params.get("customer", ""), [])})
            case "GET", ["products", product_id]:
                return ok(self.products[product_id]) if product_id in self.products else missing
            case "POST", ["products"]:
                self.products[params["id"]] = {"object": "product", **params}
                return ok(self.products[params["id"]])
            case "POST", ["prices"]:
                price = {
                    "id": self._id("price"),
                    "object": "price",
                    "active": True,
                    **params,
                    "unit_amount": int(params["unit_amount"]),
                }
                self.prices[params["lookup_key"]] = price
                return ok(price)
            case "POST", ["billing_portal", "configurations"]:
                config = {"id": self._id("bpc"), **params}
                self.portal_configurations.append(config)
                return ok(config)
            case "POST", ["webhook_endpoints"]:
                endpoint = {"id": self._id("we"), **params, "secret": "whsec_never_printed"}
                self.webhook_endpoints.append(endpoint)
                return ok(endpoint)
        return missing

    # Making Stripe's state, as a customer's actions in Checkout or the portal would

    def subscribe(
        self,
        customer: str,
        plan: str,
        interval: str = "month",
        *,
        status: str = "active",
        metadata: dict[str, str] | None = None,
        trial_days: int | None = None,
        **fields: Any,
    ) -> dict[str, Any]:
        now = int(time.time())
        subscription = {
            "id": self._id("sub"),
            "object": "subscription",
            "customer": customer,
            "status": status,
            "created": now,
            "livemode": False,
            "metadata": metadata or {},
            "cancel_at_period_end": False,
            "cancel_at": None,
            "canceled_at": None,
            "ended_at": None,
            "trial_end": now + trial_days * 86400 if trial_days else None,
            "schedule": None,
            "items": {"data": []},
            **fields,
        }
        self.subscriptions[subscription["id"]] = subscription
        self.set_plan(subscription["id"], plan, interval)
        return subscription

    def set_plan(self, subscription_id: str, plan: str, interval: str = "month") -> dict[str, Any]:
        now = int(time.time())
        price = self.prices[PLANS[plan].lookup_key(Interval(interval))]
        subscription = self.subscriptions[subscription_id]
        subscription["items"] = {
            "data": [
                {
                    "id": f"si_{subscription_id}",
                    "price": dict(price),
                    "quantity": 1,
                    "current_period_start": now,
                    "current_period_end": now + (12 * MONTH if interval == "year" else MONTH),
                }
            ]
        }
        return subscription

    def update(self, subscription_id: str, **fields: Any) -> dict[str, Any]:
        self.subscriptions[subscription_id].update(fields)
        return self.subscriptions[subscription_id]

    def schedule_downgrade(self, subscription_id: str, plan: str, interval: str = "month") -> str:
        """What the portal does for a downgrade at the end of the period: a schedule whose next phase is the new plan."""
        subscription = self.subscriptions[subscription_id]
        item = subscription["items"]["data"][0]
        schedule_id = self._id("sub_sched")
        self.schedules[schedule_id] = {
            "id": schedule_id,
            "object": "subscription_schedule",
            "phases": [
                {"start_date": item["current_period_start"], "items": [{"price": dict(item["price"])}]},
                {
                    "start_date": item["current_period_end"],
                    "items": [{"price": dict(self.prices[PLANS[plan].lookup_key(Interval(interval))])}],
                },
            ],
        }
        subscription["schedule"] = schedule_id
        return schedule_id

    def plan_of(self, subscription_id: str) -> str:
        found = plan_for_lookup_key(self.subscriptions[subscription_id]["items"]["data"][0]["price"]["lookup_key"])
        assert found is not None
        return found[0].code

    def sent(self, method: str, path_start: str) -> list[dict[str, Any]]:
        return [r for r in self.requests if r["method"] == method and r["path"].startswith(path_start)]


def event(
    kind: str, obj: dict[str, Any], *, event_id: str | None = None, livemode: bool = False, created: int | None = None
) -> dict[str, Any]:
    return {
        "id": event_id or f"evt_test_{abs(hash((kind, json.dumps(obj, sort_keys=True), time.time_ns())))}",
        "object": "event",
        "type": kind,
        "livemode": livemode,
        "created": created or int(time.time()),
        "data": {"object": obj},
    }


def signed(
    body: dict[str, Any], secret: str = WEBHOOK_SECRET, timestamp: int | None = None
) -> tuple[bytes, dict[str, str]]:
    payload = json.dumps(body).encode()
    return payload, {"Stripe-Signature": sign(payload, secret, timestamp), "Content-Type": "application/json"}
