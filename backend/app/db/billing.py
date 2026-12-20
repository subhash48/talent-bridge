"""Billing from the command line, for Hirvello's operators (docs/billing.md).

    python -m app.db.billing catalog [--out PATH]     the plan catalog as JSON (frontend/lib/billing/catalog.json)
    python -m app.db.billing reconcile                re-read every subscription from Stripe and apply it
    python -m app.db.billing stripe-setup [--webhook-url URL]
                                                      test mode only: products, prices, portal configurations
                                                      and (with --webhook-url) the webhook endpoint
    python -m app.db.billing grant-beta --plan PLAN --days N --reason TEXT [--apply]
                                                      a beta grant for every existing customer of PLAN's category
                                                      who has no paid plan: lists them unless --apply

stripe-setup refuses a live key: live mode is set up by hand, with the owner's approval (docs/billing.md,
"Production activation"). It's safe to run again: what exists is kept, and a price that differs from the catalog is
reported, never changed. It prints no secret: the webhook's signing secret is in the Stripe Dashboard.

grant-beta is the migration policy for turning BILLING_ENFORCED on without taking access away from anyone. Run it
only when the owner has approved that policy, and without --apply first to see who it covers.
"""

import argparse
import asyncio
import json
import sys
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app.billing import entitlements
from app.billing.catalog import PLANS, Category, Interval, Plan, export_json, plans_for
from app.billing.service import BILLING_PATH
from app.billing.stripe_client import StripeClient, StripeError, get_stripe
from app.billing.stripe_sync import HANDLED, history, reconcile
from app.core.config import settings
from app.core.database import dispose_engine, get_sessionmaker
from app.core.enums import UserRole
from app.models import BillingGrant, Company, User
from app.models.base import utcnow
from app.services import audit

OPERATOR = "operator"  # the actor_role of changes made here


def catalog(out: str | None) -> int:
    text = export_json()
    if out:
        Path(out).write_text(text, encoding="utf-8")
        print(f"Wrote the catalog to {out}")
    else:
        print(text, end="")
    return 0


async def run_reconcile() -> int:
    stripe = get_stripe()
    if stripe is None:
        print("Payments aren't switched on (STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET).", file=sys.stderr)
        return 1
    async with get_sessionmaker()() as session:
        report = await reconcile(session, stripe)
        await audit.record(
            session,
            "billing.reconciled",
            actor=None,
            actor_role=OPERATOR,
            entity_type="billing",
            details={
                "accounts": report.accounts,
                "synced": report.synced,
                "refused": report.refused,
                "failed": report.failed,
            },
        )
        await session.commit()
    print(f"accounts={report.accounts} synced={report.synced} refused={report.refused} failed={report.failed}")
    return 1 if report.failed else 0


def _product_id(plan: Plan) -> str:
    return f"hirvello_{plan.code}"


def _portal_configuration(category: Category, products: list[dict[str, Any]]) -> dict[str, Any]:
    """The customer portal for one category: switch between its paid plans only (a candidate can't pick a recruiting
    plan), upgrades now and prorated, downgrades and shorter intervals at the end of the period, cancellation at the
    end of the period, payment methods and invoices."""
    return {
        "business_profile": {"headline": "Hirvello: manage your plan"},
        "default_return_url": f"{settings.frontend_url.rstrip('/')}{BILLING_PATH[category]}",
        "features": {
            "customer_update": {"enabled": True, "allowed_updates": ["email", "address", "name", "tax_id"]},
            "invoice_history": {"enabled": True},
            "payment_method_update": {"enabled": True},
            "subscription_cancel": {
                "enabled": True,
                "mode": "at_period_end",
                "cancellation_reason": {
                    "enabled": True,
                    "options": ["too_expensive", "missing_features", "switched_service", "unused", "other"],
                },
            },
            "subscription_update": {
                "enabled": True,
                "default_allowed_updates": ["price"],
                "proration_behavior": "always_invoice",
                "products": products,
                "schedule_at_period_end": {
                    "conditions": [{"type": "decreasing_item_amount"}, {"type": "shortening_interval"}]
                },
            },
        },
        "metadata": {"hirvello_category": category.value},
    }


async def stripe_setup(webhook_url: str | None) -> int:
    if settings.stripe_mode != "test" or settings.stripe_secret_key is None:
        print(
            "stripe-setup needs a Stripe test-mode key (sk_test_ or rk_test_). Live mode is set up by hand.",
            file=sys.stderr,
        )
        return 1
    stripe = StripeClient(
        settings.stripe_secret_key.get_secret_value(),
        api_url=settings.stripe_api_url,
        api_version=settings.stripe_api_version,
        timeout=settings.stripe_timeout_seconds,
    )
    paid = [p for p in PLANS.values() if not p.free]
    keys = [p.lookup_key(interval) for p in paid for interval in Interval]
    try:
        existing = await stripe.prices_by_lookup_key(keys)
        problems = 0
        prices: dict[str, str] = {}
        for plan in paid:
            product = await stripe.retrieve_product(_product_id(plan))
            if product is None:
                product = await stripe.create_product(
                    {
                        "id": _product_id(plan),
                        "name": f"Hirvello {plan.name}",
                        "metadata": {"hirvello_plan": plan.code, "hirvello_category": plan.category.value},
                    },
                    idempotency_key=f"hirvello-product-{plan.code}",
                )
                print(f"created product {product['id']}")
            for interval in Interval:
                key = plan.lookup_key(interval)
                price = existing.get(key)
                if price is not None:
                    if (
                        price.get("unit_amount") != plan.price_cents(interval)
                        or (price.get("recurring") or {}).get("interval") != interval.value
                    ):
                        print(
                            f"MISMATCH {key}: Stripe has {price.get('unit_amount')}, the catalog {plan.price_cents(interval)}. Not changed."
                        )
                        problems += 1
                    prices[key] = price["id"]
                    continue
                price = await stripe.create_price(
                    {
                        "product": product["id"],
                        "currency": "usd",
                        "unit_amount": plan.price_cents(interval),
                        "recurring": {"interval": interval.value},
                        "lookup_key": key,
                        "tax_behavior": "exclusive",
                        "metadata": {"hirvello_plan": plan.code, "hirvello_interval": interval.value},
                    },
                    idempotency_key=f"hirvello-price-{key}-{plan.price_cents(interval)}",
                )
                prices[key] = price["id"]
                print(f"created price {key}")
        configurations: dict[str, str] = {}
        for category in Category:
            products = [
                {"product": _product_id(p), "prices": [prices[p.lookup_key(i)] for i in Interval]}
                for p in plans_for(category)
                if not p.free
            ]
            if not products:
                continue
            config = await stripe.create_portal_configuration(
                _portal_configuration(category, products),
                idempotency_key=f"hirvello-portal-{category.value}-{uuid.uuid4()}",
            )
            configurations[category.value] = config["id"]
        print("\nSet STRIPE_PORTAL_CONFIGURATIONS to:")
        print(json.dumps(configurations, separators=(",", ":")))
        if webhook_url:
            endpoint = await stripe.create_webhook_endpoint(
                {
                    "url": webhook_url,
                    "enabled_events": sorted(HANDLED),
                    "api_version": settings.stripe_api_version,
                    "description": "Hirvello billing",
                },
                idempotency_key=f"hirvello-webhook-{uuid.uuid4()}",
            )
            print(f"\nCreated webhook endpoint {endpoint['id']} for {webhook_url}.")
            print(
                "Reveal its signing secret in the Stripe Dashboard (Developers > Webhooks) and set STRIPE_WEBHOOK_SECRET."
            )
    except StripeError as exc:
        print(f"Stripe refused: {exc} (code {exc.code})", file=sys.stderr)
        return 1
    return 1 if problems else 0


async def grant_beta(plan_code: str, days: int, reason: str, apply: bool) -> int:
    plan = PLANS.get(plan_code)
    if plan is None or plan.free:
        print("Name a paid plan: " + ", ".join(p.code for p in PLANS.values() if not p.free), file=sys.stderr)
        return 1
    now = utcnow()
    covered = 0
    async with get_sessionmaker()() as session:
        if plan.category == Category.CANDIDATE:
            users = await session.scalars(
                select(User).where(User.role == UserRole.CANDIDATE, User.disabled_at.is_(None))
            )
            scopes = [entitlements.scope_for_candidate(u) for u in users]
        else:
            companies = await session.scalars(select(Company).order_by(Company.created_at))
            scopes = [s for s in map(entitlements.scope_for_company, companies) if s.category == plan.category]
        for scope in scopes:
            entitlement = await entitlements.resolve(session, scope, now=now)
            if (
                entitlement.source in ("subscription", "grant")
                and entitlement.plan
                and entitlement.plan.rank >= plan.rank
            ):
                continue
            covered += 1
            name = scope.company.name if scope.company else (scope.user.email if scope.user else "?")
            print(f"{'grant' if apply else 'would grant'} {plan.code} for {days} days: {name}")
            if not apply:
                continue
            account = await entitlements.lock_account(session, scope)
            grant = BillingGrant(
                id=uuid.uuid4(),
                account_id=account.id,
                plan_code=plan.code,
                kind="beta",
                starts_at=now,
                ends_at=now + timedelta(days=days),
                reason=reason,
                created_at=now,
            )
            session.add(grant)
            await history(
                session,
                account,
                "grant_added",
                source="admin",
                to_plan=plan.code,
                details={"kind": "beta", "days": days},
            )
            await audit.record(
                session,
                "billing.grant_added",
                actor=None,
                actor_role=OPERATOR,
                entity_type="billing_grant",
                entity_id=grant.id,
                company_id=account.company_id,
                details={"plan": plan.code, "kind": "beta", "days": days, "reason": reason[:200]},
            )
        if apply:
            await session.commit()
    print(f"\n{covered} {'granted' if apply else 'would be granted (add --apply to grant)'}.")
    return 0


async def _main(args: argparse.Namespace) -> int:
    try:
        if args.command == "reconcile":
            return await run_reconcile()
        if args.command == "stripe-setup":
            return await stripe_setup(args.webhook_url)
        return await grant_beta(args.plan, args.days, args.reason, args.apply)
    finally:
        await dispose_engine()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Hirvello billing: catalog, Stripe setup, reconciliation, beta grants."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("catalog").add_argument("--out")
    commands.add_parser("reconcile")
    commands.add_parser("stripe-setup").add_argument("--webhook-url")
    beta = commands.add_parser("grant-beta")
    beta.add_argument("--plan", required=True)
    beta.add_argument("--days", type=int, required=True, choices=range(1, 366), metavar="1-365")
    beta.add_argument("--reason", required=True)
    beta.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.command == "catalog":
        sys.exit(catalog(args.out))
    sys.exit(asyncio.run(_main(args)))


if __name__ == "__main__":
    main()
