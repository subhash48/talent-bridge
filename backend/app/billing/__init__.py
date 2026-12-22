"""Hirvello's subscriptions: what each plan costs and includes, who is entitled to what, AI credits, and Stripe.

    catalog.py       the authoritative plan catalog: prices, limits, features and AI credit costs. Nothing else in the
                     backend, the website or Stripe decides a price; they all read this (docs/billing.md)
    entitlements.py  what one billing scope (a candidate, or a workspace) may use right now, from its subscription,
                     its grants (trials, promotions, beta access) and the catalog
    limits.py        active job and team seat limits, checked under a lock so concurrent requests can't pass them
    credits.py       the monthly AI credit ledger: atomic reservations, refunds and administrative adjustments
    metering.py      the one way an AI call spends credits: reserve, call, then settle or refund
    stripe_client.py Stripe's REST API, over httpx; never sees a card
    stripe_sync.py   verified Stripe webhooks and reconciliation: Stripe is the source of truth for paid status
    service.py       the billing pages: summaries, checkout, the customer portal, trials
    admin.py         Hirvello's billing administration

Billing never grants a permission. Who may do something is still core/dependencies.py (role, workspace, approval);
billing only decides how much of it a scope may use. A plan can't open a pending or suspended workspace, verify a
business, or let a recruiter in without an invitation.
"""
