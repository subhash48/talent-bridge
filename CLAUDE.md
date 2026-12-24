# Working on Hirvello

Standing rules for anyone, human or agent, changing this repository. Details: [docs/CI-CD.md](docs/CI-CD.md),
[docs/testing.md](docs/testing.md), [docs/environments.md](docs/environments.md), [docs/runbook.md](docs/runbook.md).

## Branches and releases

> **CI/CD and staging are paused since 2026-12-21** ([docs/ci-cd-paused.md](docs/ci-cd-paused.md)). Until they are
> restored, `main` is the only active branch and `staging` stays dormant (no pushes): develop locally, run the local
> checks in that document, then push to `main`; Vercel and Railway deploy it. A push to `main` is a production deploy,
> so it still needs the owner's request. The two rules marked *(suspended)* below come back on restore.

- *(suspended)* `main` is production, `staging` is integration and QA. Never commit or push to either directly;
  never force-push or delete them. (During the pause: still never force-push or delete either.)
- *(suspended)* Start work on `feat/<name>` or `fix/<name>` from an up-to-date `origin/staging`, and open the pull
  request into `staging`. Urgent production fixes only: `hotfix/<name>` from `main`, pull request into `main`, then
  sync to `staging`.
- Don't create other long-lived branches (`dev`, `qa`, `test`, …) and don't delete anyone's branch without the
  owner's approval.
- Never merge into `main`, deploy, roll back or run anything against production without the owner's explicit
  approval for that action. A release is a pull request from `staging` into `main`.
- Other people and sessions push to this repository: `git fetch` and check `origin/staging` (and `origin/main`)
  before pushing or opening a pull request, and rebase rather than overwrite.

## Before opening a pull request

While CI/CD is paused, this is the gate before every push to `main`, with the full command list in
[docs/ci-cd-paused.md](docs/ci-cd-paused.md#local-checks-before-every-push). `npm run lint` and `npm run test:db`
compare migrations against `origin/staging`; while staging is dormant, use the `origin/main` forms listed there.

```bash
npm run lint && npm run typecheck && npm run test:unit     # always
npm run test:integration && npm run test:db                # backend, database or auth changes (local Postgres)
npm run test:e2e                                           # anything a user can see or do
```

Required Quality Gate must be green before a merge (while it is paused: the local checks must pass before a push).
Fix failures; never skip, disable or loosen a mandatory test or assertion to get green, and never weaken a security
check. If a test is wrong, fix it in its own commit and explain why. Say which checks actually ran: don't report a
test as passing unless it ran.

## Database

- Migrations are new files `supabase/migrations/NNN_name.sql`, next number, never an edit to a released one.
  New tables enable row-level security. Destructive statements need a `-- migration-review:` line and an
  expand-and-contract plan. `python scripts/db/migrate.py lint --base origin/main --base origin/staging` checks all of this.
- Tests and harnesses run only against local throwaway databases. Never point a test, a seed or a load test at
  staging's or production's database, and never reset, recreate or seed production.
- Applying a migration to production needs the owner's explicit approval.

## Secrets and data

- Never commit, print or log a secret: API keys, database URLs with passwords, Supabase service-role or secret
  keys, Google OAuth secrets, Groq or Gemini keys, Sanity tokens, Vercel or Railway tokens. Only `NEXT_PUBLIC_` and
  `SANITY_STUDIO_` values reach the browser, and they must be safe to publish.
- Staging never uses production's database, auth, API or AI key. Test accounts are synthetic, never real people.
- Production checks are read-only: no sign-ins, no writes, no emails, no paid AI requests.

## Plans and billing

Details: [docs/billing.md](docs/billing.md).

- Prices, plans, limits, credits and Stripe ids live only in `backend/app/billing/catalog.py`. The website reads
  the generated `frontend/lib/billing/catalog.json` (`python -m app.db.billing catalog --out ...`). Never type a
  price into a component, the Marketing Studio or a test fixture.
- Candidates never pay to find or apply for jobs. A candidate's plan never reaches a ranking, a score, an ordering
  or a recruiter's view.
- A plan never grants a permission and never bypasses verification, approval or invitation. Check entitlements
  only after authorization.
- Paid plans start and change only from verified Stripe webhooks. Hirvello never handles card details. Only
  Stripe-hosted pages take payments.
- Stripe test mode only. Going live (`STRIPE_ALLOW_LIVE`), charging anyone, enabling tax, turning on
  `BILLING_ENFORCED` in production, or moving existing customers to a plan needs the owner's explicit approval.
- A feature is listed as included only once it works. Otherwise it is `planned` in the catalog.

## Product guardrails

- One authentication system (Supabase Auth). Recruiters join by invitation only: no self-serve recruiter sign-up.
- `www.hirvello.com` is this repository's website (production, Vercel, `main`); `hirvello.com` redirects to it. The
  Marketing Studio is `studio.hirvello.com`. Changing or redeploying either still needs the owner's request.
- Keep untracked work you didn't create (e.g. `candidate-dino/`) as it is: don't commit, move or delete it.
