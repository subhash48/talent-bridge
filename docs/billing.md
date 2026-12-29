# Plans, billing and AI credits

How Hirvello sells its plans and what each one allows. Covers what is built, how it is tested, and what has to happen
before anyone is charged. Code: `backend/app/billing/`, `backend/app/api/billing.py`, `frontend/lib/billing/`,
`frontend/components/billing/`, `frontend/components/site/pricing/`, `frontend/components/admin/AdminBilling.tsx`.
Schema: `supabase/migrations/030_billing.sql`.

**Status (2026-12-20):** built and tested locally with Stripe faked, with Stripe in test mode as the only mode
allowed. Nothing runs anywhere yet:
- No Stripe account is connected, and staging doesn't exist yet.
- `BILLING_ENFORCED` is off: every plan, limit and credit is computed and shown, and nothing is blocked.
- Production billing, live mode and tax collection need the owner's approval ([Activation](#activation-checklist)).

## Rules that don't bend

- **Candidates never pay to find or apply for jobs.** Job discovery and applications are on every candidate plan,
  Basic included, and a test fails if either is removed (`test_billing_catalog.py`).
- **Paying never changes how a candidate is evaluated.** No ranking, scoring, ordering or recruiter view reads a
  candidate's plan. Recruiter views never show a candidate's plan, and a test checks that (`test_billing_admin.py`).
  No plan description may promise priority, a boost or visibility to employers: the catalog test greps for it.
- **Billing grants no permissions.** Entitlements are consulted only after `core/dependencies.py` has decided the person
  may be there at all. A plan only adds limits and AI features to what a role and membership already allow.
- **Paying never bypasses approval.**
  - Recruiting teams still go demo → verification → admin approval → workspace → invitation → activation.
  - Checkout refuses a recruiting team whose organization isn't verified (403 `organization_not_verified`).
  - Small-business verification stays independent of payment.
- **Stripe holds every card.** Hirvello never sees, receives or stores card numbers:
  - Checkout, the Customer Portal and invoices are Stripe-hosted pages.
  - The browser only ever gets a Stripe `https://*.stripe.com` address, and the dashboard refuses to follow any other
    (`isStripeUrl`).
- **Webhooks are the truth.** A paid plan starts, changes or ends only when a signed Stripe event says so. Hirvello
  then re-reads the subscription from Stripe. The redirect back from Checkout changes nothing.
- **Free plans need no card and no Stripe subscription.**
- **Prices live in one place**, `backend/app/billing/catalog.py`:
  - The website reads a generated copy (`frontend/lib/billing/catalog.json`), and a backend test fails if the two differ.
  - Checkout refuses a Stripe price whose amount, currency or interval doesn't match the catalog (409 `price_mismatch`).
  - The Marketing Studio edits the pricing page's words only, never prices, plans, limits or credits. Its schema
    rejects text that looks like a price.

## Plans

Prices in USD. Annual billing costs ten monthly payments (two months free, 17% off).

| | Basic | Plus | Pro |
| --- | --- | --- | --- |
| **Candidates** | Free | $9.99 / mo · $99.90 / yr | $19.99 / mo · $199.90 / yr |
| **Small businesses** | Free | $29 / mo · $290 / yr | $79 / mo · $790 / yr |
| **Recruiting teams** | $49 / mo · $490 / yr | $149 / mo · $1,490 / yr | $299 / mo · $2,990 / yr |

### Limits

| | AI credits / month | Active jobs | Seats |
| --- | --- | --- | --- |
| Candidate Basic / Plus / Pro | 5 / 100 / 300 | – | – |
| Small business Basic / Plus / Pro | 20 / 300 / 1,000 | 1 / 5 / 20 | 1 / 3 / 10 |
| Recruiting Basic / Plus / Pro | 500 / 2,500 / 10,000 | 5 / 25 / 100 | 2 / 5 / 15 |
| Recruiting team with no plan | 0 | 0 new | 1 |

- **Active jobs** are open jobs. Drafts and closed jobs don't count. Publishing or reopening a job past the limit is
  refused (403 `job_limit`). Jobs already open stay open.
- **Seats** count active members plus open invitations. An invitation past the limit is refused (403 `seat_limit`).
  Nobody is ever removed.
- **Credits** reset on the first of each month (UTC). Unused credits don't carry over.

### Feature availability

Audited against the code on 2026-12-20. **Planned** features show on the pricing page as "Coming soon" and are never
listed as included. Flip one in `catalog.py` only once it is built, tested and secured.

| Category | Available today | Planned |
| --- | --- | --- |
| Candidates | profile, job discovery, applications, tracking, interview notifications, Basic Career Copilot, AI résumé analysis, AI interview preparation, personalized application assistance, AI mock interviews, career guidance | résumé tailoring, job match insights, Advanced Career Copilot, advanced résumé analysis, advanced interview feedback |
| Small businesses | applicant management, messaging, Basic Bobby, interview scheduling | advanced Bobby, AI applicant summaries, multiple locations, advanced analytics, advanced workflows |
| Recruiting teams | dashboard, candidate management, pipelines, interviews, AI-assisted screening, recruitment analytics, integrations (Ashby, set up with Hirvello) | custom workflows, advanced reporting, advanced team permissions |
| Everyone | – | priority support |

"AI-assisted candidate evaluation" from the brief is sold as **AI-assisted screening**. The feature finds the evidence for
a recruiter's criteria; people make every decision, and nothing ranks or scores a candidate. "Evaluation" would
overstate it, and could bring it under automated-employment-decision rules.

### AI credits

Each AI action costs a fixed number of credits (`AI_ACTIONS` in `catalog.py`):

| Action | Credits |
| --- | --- |
| Candidate assistant question, recruiter question, message draft, assistant request, voice request, gig draft, screening evidence (per application) | 1 |
| Résumé analysis, application drafts, practice-answer coaching, mock interview feedback, job posting draft | 2 |
| Interview preparation, interview questions, career project plans | 3 |
| Anything not listed | 1 |

How credits are spent (`app/billing/credits.py`, `metering.py`):
- **Atomic and never negative.** Credits are spent with one conditional `UPDATE … WHERE used + cost <= allowance`, so
  concurrent requests can't overspend. A Postgres test runs 12 at once.
- **Refunded on failure.** A request that fails, or falls back to the rule-based answer, gets its credits back.
- **The mock provider is free.**
- **When credits run out**, features that have a rule-based fallback give that answer with a note. Voice requests and
  plan-only features are refused (403 `ai_credits_exhausted` / `plan_upgrade_required`).
- **Usage is recorded** in `ai_generations`: account, credits, tokens and estimated cost. Admins see it per account,
  per month.

Which model answers, and what Hirvello pays a provider for it, is the model router's business
([ai-router.md](ai-router.md)). What it means for plans:
- **For AI, a plan buys credits and nothing else.** `AI_MODEL_CLASSES` in `catalog.py` names the model classes a
  plan's own AI features may use, and every plan has the same one (`standard`). A higher plan has more credits, not
  a better model.
- **The AI behind an application is free for candidates.** The four `application.*` actions (recordings to text,
  details from an answer, follow-up questions, questions read aloud) are marked `payer="platform"` in `AI_ACTIONS`:
  they spend nobody's credits, check nobody's plan and never appear in a plan's feature list. Hirvello pays for them
  from its own monthly budget, `AI_PLATFORM_BUDGET_USD`. With that unset, the default, none of it is sent and the
  form works as always. Their credit numbers in the catalog only size the work; they are never taken from an
  allowance.
- **Evidence standards don't depend on a plan.** The model for applicant evidence (`application.*` and
  `screening.suggestions`) is chosen the same way for every employer and every candidate.
- **Dollar limits are not prices.** `AI_PLATFORM_BUDGET_USD` and `AI_SPEND_CAP_USD` cap what Hirvello spends with
  providers in a month. They charge nobody and change no plan.

## Architecture

```
catalog.py      plans, prices, limits, features, AI actions (authoritative; exported to the website)
entitlements    resolve(scope) → plan + limits + features + status, from the database only
limits          job and seat checks (row-locked on Postgres), used by job/invitation/organization services
credits         monthly allowance, atomic spend and refund, adjustments
metering        wraps every AI call: price the action, spend, run, refund on failure, record usage
stripe_client   a small httpx client: test-mode only unless STRIPE_ALLOW_LIVE, pinned API version, signatures
stripe_sync     webhook handling and reconcile: verify, record once, fetch the subscription, apply
service         summary, checkout, portal, trial, invoices, credit history (what the API calls)
admin           overview metrics, customers, grants, credit adjustments, failed events, audit
```

**Scopes.** A billing scope is a candidate or a workspace (a `companies` row):
- A Simple Hire workspace is a small business. A full recruiting workspace is a recruiting team.
- Only a plan of the scope's own category counts.
- Everyone in a workspace sees its plan. Only its admins (`billing_admins_only`) buy, change or cancel it.

**Which plan applies.** The best of these:
1. A Stripe subscription that is trialing or active. A past-due one keeps its plan for `BILLING_GRACE_DAYS`, 7 by
   default.
2. A live grant: a trial, promotion, founding, beta or admin assignment.
3. The category default: Basic for candidates and small businesses, nothing for recruiting teams.

Nothing from the browser or the sign-in token affects the result.

**Tables** (all with row-level security on, and no policies for `anon` or `authenticated`: only the API reads them):

| Table | Holds |
| --- | --- |
| `billing_accounts` | One per scope: the Stripe customer id, the open checkout session, and the monthly credit counters |
| `billing_subscriptions` | Stripe's view of the subscription: status, plan, interval, price, period, cancel-at-period-end, the scheduled change, trial end |
| `billing_grants` | Plans without payment, with kind, dates, reason and who granted them |
| `billing_events` | Every webhook received, by Stripe event id (idempotency), with status, attempts and error |
| `billing_history` | Plan changes: started, upgraded, downgraded, scheduled, canceled, payment failed, trial started, granted, revoked |
| `credit_transactions` | Allowance, spends, refunds and adjustments, with the action and reason |
| `ai_generations` (extended) | Plus account, credits, tokens and estimated cost |

Every billing change also goes to `audit_events` (`billing.*`).

## API

| Route | Who | |
| --- | --- | --- |
| `GET /billing/catalog` | anyone | the plans, as the website shows them |
| `POST /billing/stripe/webhook` | Stripe | signature checked; 400 `webhook_rejected` if it isn't Stripe's, 500 if processing failed (Stripe retries) |
| `GET /candidate/billing`, `…/invoices`, `…/credits` | the candidate | the summary, Stripe invoices (paid and open), credit history |
| `POST /candidate/billing/checkout`, `…/portal`, `…/trial` | the candidate | Checkout for a first paid plan; the Customer Portal (manage, change plan, cancel, update card); a no-card trial |
| `/workspace/billing/…` | the workspace (admins to change) | the same six |
| `/admin/billing/…` | platform admins | overview, customers, customer detail, grants and revocations, credit adjustments, payment problems, failed events, audit, reconcile |

## The subscription lifecycle

- **Subscribe.**
  - Checkout runs in `subscription` mode for the catalog's price (looked up by `lookup_key`, then verified).
  - It uses one Stripe customer per scope (idempotency key `hirvello-customer-<account>`) and keeps only one open
    session per scope. Promotion codes are allowed; tax only with `STRIPE_AUTOMATIC_TAX`.
  - `checkout.session.completed` links the subscription. The plan follows from `customer.subscription.*`.
- **Upgrade.** Through the Portal, applied at once and prorated (`proration_behavior: always_invoice`).
- **Downgrade, or annual → monthly.** Scheduled for the end of the period (the Portal's
  `schedule_at_period_end` conditions). The dashboard shows the scheduled change.
- **Cancel.** At the end of the period. The scope then falls back to Basic, or to "no plan" for a recruiting team.
  Nothing is deleted.
- **Failed payment.**
  - `invoice.payment_failed` → `past_due`. The plan holds for the grace period while Stripe retries, and the dashboard
    asks for a new card.
  - When the subscription becomes `unpaid` or `canceled`, the plan ends.
- **Trials.**
  - *No-card trials* are Hirvello-side grants: once per account, for `BILLING_TRIAL_DAYS` (0, meaning off, by default),
    never for recruiting teams. They end by themselves and nothing converts to paid without a Checkout the person
    completes.
  - *Admin grants* (founding customers, beta, promotions) work the same way, from the admin page or the CLI.
  - Checkout never adds a Stripe trial. A Stripe trial set up in Stripe by hand is handled like any other
    subscription (`trialing` keeps the plan).
- **Out of order, duplicated or missed events.**
  - Each event id is processed once.
  - The handler ignores the payload's copy of the subscription. It reads the current one from Stripe, from the
    subscriptions of the customer Hirvello has on record for the account. An old event therefore can't overwrite a
    newer state, and an event can't point at another customer's subscription. Nothing from an event goes into a request
    to Stripe, and the client only puts plain Stripe ids into a URL path.
  - Events for the other mode (live vs test) are ignored.
  - `python -m app.db.billing reconcile`, or *Reconcile with Stripe* on the admin page, re-reads every account's
    subscriptions.

## Configuration

API (`backend/.env`, Railway). All server-side:

| Variable | Default | |
| --- | --- | --- |
| `BILLING_ENFORCED` | `false` | Off: limits and credits are counted and shown, nothing is refused. On: limits are enforced. |
| `STRIPE_SECRET_KEY` | – | `sk_test_…` or a restricted `rk_test_…`. A live key is refused unless `STRIPE_ALLOW_LIVE=true`. |
| `STRIPE_WEBHOOK_SECRET` | – | `whsec_…` of the endpoint. Payments stay off without it. |
| `STRIPE_ALLOW_LIVE` | `false` | Only with the owner's approval. |
| `STRIPE_PORTAL_CONFIGURATIONS` | `{}` | JSON `{"candidate": "bpc_…", "small_business": "bpc_…", "recruiter": "bpc_…"}` from `stripe-setup` |
| `STRIPE_AUTOMATIC_TAX` | `false` | Only with the owner's approval and tax registrations in place. |
| `BILLING_ALLOW_PROMOTION_CODES` | `true` | Promotion codes on Checkout |
| `BILLING_GRACE_DAYS` | `7` | How long past-due keeps the plan |
| `BILLING_TRIAL_DAYS` | `0` | Self-serve no-card trial length; 0 = off |
| `STRIPE_API_VERSION` | `2025-03-31.basil` | Pinned; the webhook endpoint uses the same |

Website: `NEXT_PUBLIC_PAYMENTS_LIVE=true` removes the pricing page's beta notice. Leave it unset until payments are
switched on. No Stripe key of any kind reaches the website: it never talks to Stripe directly.

## Setting up Stripe (test mode)

1. In a Stripe account, in **test mode**, create a restricted key with write access to Customers, Checkout Sessions,
   Customer Portal, Subscriptions, Subscription Schedules, Invoices (read), Products, Prices and Webhook Endpoints. Set
   it as `STRIPE_SECRET_KEY` for the environment (staging's API, or `backend/.env` locally).
2. `python -m app.db.billing stripe-setup --webhook-url https://<api>/api/v1/billing/stripe/webhook`. It refuses
   anything but a test key.
   - Products: `hirvello_<plan>`. Prices: lookup keys `hirvello_<plan>_<interval>`, tax behavior exclusive.
   - An existing price whose amount differs is reported as a MISMATCH, never changed.
   - Three Customer Portal configurations, each switching only between its own category's prices.
   - The webhook endpoint with exactly the events Hirvello handles.
   - It prints `STRIPE_PORTAL_CONFIGURATIONS`. The webhook signing secret is never printed: copy it from Stripe's
     dashboard into `STRIPE_WEBHOOK_SECRET`.
3. Restart the API, open a billing page, and pay with Stripe's test card `4242 4242 4242 4242`.
4. Locally, `stripe listen --forward-to localhost:8000/api/v1/billing/stripe/webhook` gives a webhook secret for the
   CLI session.

Events handled:
- `checkout.session.completed`, `checkout.session.expired`
- `customer.subscription.created`, `.updated`, `.deleted`, `.paused`, `.resumed`, `.trial_will_end`
- `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`

## Existing users and the beta

Nobody's access changes on deploy:
- With `BILLING_ENFORCED=false`, every existing workspace keeps working as it does today. That includes recruiting
  teams, which have no plan and would otherwise be limited to 0 new jobs and 0 credits.
- Before enforcement is turned on, the owner chooses a migration policy. For example, a founding grant for every
  existing workspace: `python -m app.db.billing grant-beta --plan recruiter_plus --days 180 --reason "Founding
  customer" --apply`. It is a dry run without `--apply`, skips anyone already on an equal or higher plan, and audits
  every grant.
- Nobody is ever moved to a paid subscription without completing Checkout themselves.

## Admin

`/admin/billing` (platform admins only) shows:
- **Overview:** MRR and annual run rate from verified subscriptions (list price, annual ÷ 12, before discounts and tax),
  paying, trialing, granted, free and past-due counts, 30-day upgrades, downgrades, cancellations, failed payments and
  trials, plus each category.
- **AI use:** this month's AI use and estimated provider cost per account.
- **Customers:** search, and per customer the plan, grants, credit history and plan history. Grant or revoke a plan
  without payment, and adjust credits (audited, with a reason).
- **Problems:** payment problems and Stripe events that failed to process.
- **Reconcile and audit:** reconcile with Stripe, and the billing audit trail.

Nothing there charges or refunds anyone. Refunds and invoice edits are done in Stripe's dashboard.

## AI cost and profitability (estimates)

Estimated cost per request, assuming a typical request of about 4,000 input and 1,000 output tokens (the heavy
3-credit actions about 6,000 and 2,000). The default model is Groq's `openai/gpt-oss-120b`, at the list prices in
`app/services/ai/usage.py`: $0.33 per million input tokens and $0.71 per million output, as read on 2026-12-28 from
console.groq.com/docs/models (this table used $0.15 and $0.60 before, so its Groq figures were about half of these).

| Model | 1-credit request | 3-credit request | per credit |
| --- | --- | --- | --- |
| Groq gpt-oss-120b (default) | ≈ $0.0020 | ≈ $0.0034 | ≈ $0.002 |
| Gemini 2.5 Flash | ≈ $0.0037 | ≈ $0.0068 | ≈ $0.003 |
| Gemini 2.5 Pro | ≈ $0.015 | ≈ $0.028 | ≈ $0.012 |

Worst case: every credit used, every month.

| Plan | Price / mo | AI at ≈$0.002/credit | AI at ≈$0.012/credit | Stripe fees (≈2.9% + 30¢ + 0.7% Billing) |
| --- | --- | --- | --- | --- |
| Candidate Basic (free) | $0 | $0.01 | $0.06 | – |
| Candidate Plus | $9.99 | $0.20 | $1.20 | ≈ $0.66 |
| Candidate Pro | $19.99 | $0.60 | $3.60 | ≈ $1.02 |
| Small business Basic (free) | $0 | $0.04 | $0.24 | – |
| Small business Plus | $29 | $0.60 | $3.60 | ≈ $1.34 |
| Small business Pro | $79 | $2.00 | $12.00 | ≈ $3.14 |
| Recruiting Basic | $49 | $1.00 | $6.00 | ≈ $2.06 |
| Recruiting Plus | $149 | $5.00 | $30.00 | ≈ $5.66 |
| Recruiting Pro | $299 | $20.00 | $120.00 | ≈ $11.06 |

What this means:
- **On the default model every plan has a wide margin on AI.** At about $0.002 per credit, the largest allowance
  (Recruiting Pro, 10,000 credits) costs about $20 against $299.
- **The risk is a costlier model.** On Gemini 2.5 Pro, Recruiting Pro's allowance could cost $120 a month, 40% of its
  price, and Plus about 20%. If a premium model is ever used, charge more credits for it rather than raising
  allowances.
- **Free tiers are cheap to give away**: 5 and 20 credits, a few cents.
- **The real limits are rate limits, not money.** `AI_REQUESTS_PER_HOUR` and Groq's own rate limits will stop a busy
  Recruiting Pro team before its credits run out. Check that the hourly limit fits 10,000 credits a month (about 14 an
  hour around the clock, many more in working hours).
- **These are estimates.**
  - Token sizes are assumptions. `ai_generations` now records real tokens and cost per request: read the admin page's
    AI use for 30 days of the beta and replace these numbers before enforcing.
  - Provider prices change: `AI_MODEL_PRICES` overrides the table. The models the router can choose are priced in
    its own registry, each with its source and the date it was read ([ai-router.md](ai-router.md#the-registry)).
  - The AI behind an application isn't in the plan table: it's paid from `AI_PLATFORM_BUDGET_USD`, not from a plan.
    At the registry's list prices a one-minute recording costs $0.0007 to $0.0043 to transcribe, depending on the
    model, and turning 4,000 characters into fields about $0.0006 on the cheapest models
    ([worked example](ai-router.md#how-a-request-is-costed)). Read the real spend on `/admin/ai` before sizing that
    budget.
  - Stripe's fees here are its standard US card pricing plus Billing's 0.7%. International cards, currency conversion
    and Stripe Tax cost more. Check the account's actual pricing.

Recommended before production billing:
1. Measure 30 days of real cost per credit per action (admin page) and adjust the action costs to match.
2. Alert when this month's estimated AI cost passes a set share of MRR (for example 10%).
3. Keep the free candidate allowance small. It's the one users can multiply with new accounts.
4. Decide what recruiting teams that exist today get (the grant above) before turning on `BILLING_ENFORCED`.

## Tests

| File | What |
| --- | --- |
| `backend/tests/test_billing_catalog.py` | prices, annual = 10 months, limits, tiers, fairness wording, planned features, lookup keys, every AI feature name priced, the website's copy equals the catalog |
| `backend/tests/test_billing_stripe_client.py` | form encoding, webhook signature verification, headers and idempotency keys, errors and outages, live-key refusal |
| `backend/tests/test_billing_stripe.py` | the whole lifecycle against a fake Stripe: checkout, webhooks (signature, idempotency, out-of-order, other mode), upgrades, scheduled downgrades, cancel, failed payment and grace, portal flows, invoices, reconcile, admins-only, unverified organizations |
| `backend/tests/test_billing_usage.py` | credits (atomic, refunds, monthly reset, fallbacks, mock is free), job and seat limits, joining, features, tenancy, roles; a Postgres-only concurrency test |
| `backend/tests/test_billing_admin.py` | admin-only access, MRR from verified data, grants, adjustments, recruiter views never show a plan |
| `backend/tests/test_billing_cli.py` | stripe-setup refuses live keys and creates the catalog's prices once; grant-beta is a dry run until `--apply` |
| `frontend/tests/billing.test.mjs` | prices and formatting, annual savings, limits, free job access, Stripe-only redirects, billing refusals stay on the page |
| `studio/tests/pricing.test.mjs` | the pricing page's copy can't state a price |
| `e2e/journeys.mjs`, `e2e/access-journeys.mjs` | the pricing page: tabs, annual toggle, URL state, Book a demo for recruiting teams, free sign-up links |

The Stripe, usage and admin files are in the security suite (`backend/tests/SECURITY_SUITE.txt`), so CI runs them on
Postgres. No test talks to Stripe: `FakeStripe` (`backend/tests/stripe_support.py`) answers on an
`httpx.MockTransport`.

## Validating on staging

> **While CI/CD and staging are paused** ([ci-cd-paused.md](ci-cd-paused.md)), validation is local: the tests above,
> the billing journey (`npm run test:e2e`, against the fake Stripe) and the full regression. Production stays in
> Stripe test mode (and without a key, payments are simply off); live payments need the owner's explicit approval.
> Do the purchases below with test cards once a staging environment exists.

Once staging exists, with Stripe in test mode:
1. Run `stripe-setup` against staging's API URL, then set the key, the webhook secret and the portal configurations.
2. Check each case below with synthetic accounts:
   - A candidate buys Plus (test card), sees Plus after the webhook, and upgrades to Pro in the Portal (prorated
     invoice).
   - They downgrade to Plus (scheduled for the period end) and cancel (they stay Plus until the period end).
   - A small business buys Plus monthly, then switches to annual.
   - A recruiting team that isn't verified can't buy. A verified team admin can; a recruiter who isn't an admin sees the
     plan but can't change it.
   - Card `4000 0000 0000 0341` (attaches, then fails): past-due notice, the grace period, then the end.
   - Stripe's dashboard "Resend" of an old event changes nothing.
   - The admin page's MRR matches Stripe's test dashboard.
3. Turn on `BILLING_ENFORCED` on staging only, and check the 403s and the AI fallbacks.

## Activation checklist

The owner approves each step.
1. Staging validated as above.
2. A migration policy for existing customers is chosen and applied (`grant-beta`).
3. Terms of service and the pricing page's billing disclosures (renewal, cancellation, refunds) reviewed.
4. Tax: decide on Stripe Tax and register where needed, then `STRIPE_AUTOMATIC_TAX=true`.
5. Migration `030_billing.sql` applied to production (`migrate.py apply`, approved).
6. Live mode:
   - Create a live restricted key and run `stripe-setup` in live mode. It refuses live keys, so this is either a
     deliberate one-off change or done by hand in Stripe's dashboard with the same lookup keys.
   - Set `STRIPE_ALLOW_LIVE=true`, the live key, the webhook secret and the portal configurations.
7. `NEXT_PUBLIC_PAYMENTS_LIVE=true` on the website.
8. `BILLING_ENFORCED=true`.
9. Smoke test: the catalog endpoint, the pricing page, and a billing page loads. No purchase is made against
   production by automation.

## Rollback

- **Stop selling:** unset `STRIPE_SECRET_KEY`. Billing pages show the plans with "payments aren't switched on", and
  nobody loses a plan they have.
- **Stop enforcing:** `BILLING_ENFORCED=false`. Limits and credits stop refusing anything at once.
- **Code:** revert the release. Migration 030 is additive (new tables, and new columns on `ai_generations`),
  so it can stay: the new columns are nullable or have defaults.
- **Paying customers:** subscriptions live in Stripe. Pause collection or cancel them there; don't delete them.
