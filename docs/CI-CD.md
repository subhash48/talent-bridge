# CI/CD

How code gets from a branch to production, what checks it on the way, and what to do when something fails. Setting
up the environments and every variable and secret: [environments.md](environments.md). Running the checks yourself:
[testing.md](testing.md). Incidents, rollback and recovery: [runbook.md](runbook.md).

> **Paused since 2026-12-21.** Every workflow below is disabled in GitHub's settings, not deleted; this document
> describes the pipeline as it will be once restored. The temporary workflow (local checks, push to `main`, Vercel and
> Railway deploy) and the exact restore steps are in [ci-cd-paused.md](ci-cd-paused.md).

## Branches

| Branch | Role | Created from | Merges into | What a merge does |
| --- | --- | --- | --- | --- |
| `main` | Production | – | – | `production.yml`: validate the release, CI, deploy, smoke tests |
| `staging` | Integration and QA | – | `main` (a release pull request) | `staging.yml`: CI, full regression, deploy staging, live checks |
| `feat/<name>`, `fix/<name>` | One change | `staging` | `staging` | – |
| `hotfix/<name>` | An urgent production fix | `main` | `main`, then synced to `staging` | – |

- Nobody pushes to `main` or `staging` directly; both take pull requests only, and neither can be force-pushed or
  deleted (branch protection, below).
- A feature branch never deploys anything. Production deploys only from `main`; staging only from `staging`.
- A **release** is a pull request from `staging` into `main`. CI's *Release Validation* requires that its code is
  code staging validated (the commit status `release/staging-validated`, which `staging.yml` sets after a full
  deploy and live check). Until a staging environment exists (no `STAGING_*` setting at all), nothing is deployed
  or checked live and CI plus the full regression validate the commit; the status's description says so. The first
  staging setting makes the deploy and live checks required again ([environments.md](environments.md#setting-up-staging)).
- A **hotfix** branches from `main`, merges into `main` with the full CI (journeys included), and `production.yml`
  opens a pull request from `main` into `staging` afterwards, so the next release contains it.
- Keep branches short-lived; delete a branch after its pull request merges. Don't create long-lived extra
  environments' branches (`dev`, `qa`, …).

## Workflows

| File | Name | Runs on | What it does |
| --- | --- | --- | --- |
| `ci.yml` | Continuous Integration | pull requests into `staging` and `main`; called by staging and production | Every mandatory check, ending in *Required Quality Gate* |
| `security.yml` | Security Validation | called by CI and nightly; by hand | Secret scan, dependency audits, CodeQL, container scan, authorization tests |
| `e2e.yml` | Sanity and E2E Tests | called by CI (critical), staging and nightly (full); by hand | The product end to end in real browsers on a throwaway stack |
| `staging.yml` | Staging Deployment | push to `staging` | CI, full regression, migrations, deploy, live checks, release validation status |
| `production.yml` | Production Deployment | push to `main` | Release validation, CI, (approved) deploy, smoke tests, release record |
| `nightly.yml` | Nightly Regression | every day 07:17 UTC; Mondays 07:47 UTC | Full backend suite on Postgres, full regression twice (flaky checks), security, load test, environment health |
| `load-test.yml` | Load Test | called by nightly; by hand | k6 against the CI stack or staging (never production) |
| `rollback.yml` | Rollback | by hand | Put an earlier verified version back live |
| `monitor.yml` | Uptime Monitor | every 30 minutes, once `MONITOR_ENABLED` | Production health; opens and closes an incident issue |

Reusable pieces: `.github/actions/setup` (Node and Python with cached, lockfile-exact installs) and
`.github/actions/install-tool` (a release binary after its SHA-256 checksum is verified: gitleaks, actionlint, Trivy,
k6).

### Workflow rules

`scripts/ci/check_workflows.py` enforces them in CI (*Configuration Validation*), with actionlint and shellcheck:

- Every action is pinned to a full commit SHA, with its version in a comment. Tools are downloaded from their
  releases and checked against the published checksums; nothing is piped from the internet into a shell.
- Every workflow sets `permissions:` (read-only by default; a job asks for more only where it writes, e.g. commit
  statuses or issues) and every job has a `timeout-minutes`.
- No `pull_request_target` and no `workflow_run`: a pull request, including one from a fork, runs with a read-only
  token and no secrets. Nothing in `ci.yml`, `security.yml` or `e2e.yml` reads a secret.
- Deploy credentials live in the `staging` and `production` GitHub environments only, so only jobs that declare the
  environment (and, for production, are approved) receive them.
- No input is compared with `false`. On a push or pull request every input is null, and GitHub's expressions compare
  null and `false` as equal, so `inputs.e2e != false` would skip the journeys on every pull request (and the gate
  would accept it). Write `toJSON(inputs.e2e) != 'false'`.

## Quality gates

Branch protection on `staging` and `main` requires one check, **Required Quality Gate**. It needs every job below
and fails if any of them failed, was cancelled, was skipped, or didn't run. (The only exception: the critical
journeys may be skipped when the caller turned them off; staging runs the full regression instead.)

| Check | What it checks |
| --- | --- |
| Configuration Validation | actionlint, workflow rules, env files and secret `NEXT_PUBLIC_` names, migration rules against `main` and the target branch, Compose file, JSON, ruff and shellcheck on scripts, the security suite's file list |
| Frontend CI | ESLint, unit tests, production build with server secrets set to canaries, TypeScript, no canary in the browser bundle |
| Backend CI | ruff, every backend test except the security suite (SQLite), JUnit report |
| Database Validation | migrations on Postgres 17: a fresh database, re-applying (a no-op), the upgrade from the target branch with its seed data, integrity; the Postgres-only tests |
| Studio CI | TypeScript, schema validation, unit tests, build, no secret in the Studio bundle |
| Build Validation | the API's Docker image builds, starts, answers `/health` with the commit and `/health/ready` |
| Security Validation / Secret Scan | gitleaks over every commit in the checkout's history (not other branches) |
| Security Validation / Dependency Audit | npm audit (website, Studio, e2e), pip-audit (backend), new dependencies in the pull request |
| Security Validation / Static Analysis | CodeQL (JavaScript/TypeScript, Python, Actions), security-extended queries |
| Security Validation / Container Scan | Trivy on the API image; Dockerfile and Compose misconfigurations (report only) |
| Security Validation / Authorization Tests | `backend/tests/SECURITY_SUITE.txt` on Postgres: sign-in, roles, escalation, tenant isolation, row-level security, uploads, rate limits |
| Sanity and E2E / Critical E2E | the journeys in `e2e/critical-journeys.txt` in Chrome |
| Release Validation | into `main` only: the code is staging-validated (or a `hotfix/*` branch) |

A failing check is fixed, not skipped: don't disable a mandatory test, loosen an assertion to make it pass, or
weaken a security check. If a test is wrong, fix the test in its own commit and say why.

## Releases

1. Changes merge into `staging` through pull requests (Required Quality Gate).
2. `staging.yml` runs CI, the full regression in Chrome, Firefox and WebKit, applies staging's migrations, deploys
   (or waits for the platforms' deploy of that commit), checks staging live, and sets `release/staging-validated`
   on the commit: `success`, or `failure` with what didn't pass. Before staging exists, the deploy and live checks
   are skipped and `success` means CI and the full regression passed.
3. Do the manual QA pass on staging ([testing.md](testing.md#manual-qa-checklist)) for anything a person should see.
4. Open a pull request from `staging` into `main`. *Release Validation* passes only if the pull request's code has
   the same tree as a staging commit with `release/staging-validated: success`. Approve and merge.
5. `production.yml` checks the release again, runs CI, deploys (after the `production` environment's approval when
   GitHub Actions deploys), runs the smoke tests and records the release. A failure opens an issue,
   "Production release failed".

**Who deploys** is one repository variable per environment, `STAGING_DEPLOYER` and `PRODUCTION_DEPLOYER`, so there
is exactly one deployer:

- `platform-git` (today): Vercel and Railway build the branch through their Git integrations; the workflow waits
  until both serve the pushed commit (`/healthz` and `/health` name it), then checks them. In this mode production
  deploys on the merge itself; the merge (a reviewed pull request that passed the gate) is the approval.
- `github-actions` (recommended once the tokens exist): the workflow deploys with the Vercel and Railway CLIs, after
  the `production` environment's required reviewer approves. Turn the platforms' automatic deploys of that branch
  off first (environments.md), or both will deploy.

**Break glass.** An emergency release of `main` without staging's validation: run *Production Deployment* by hand
with a `break_glass_reason`. The reason and who ran it go into the run's summary; the full CI, journeys included,
still runs. Use a `hotfix/*` pull request whenever there is time for one.

## Database migrations

Migrations are `supabase/migrations/NNN_name.sql`, applied in order and recorded in the ledger
`supabase_migrations.schema_migrations` by `scripts/db/migrate.py`:

```bash
python scripts/db/migrate.py lint --base origin/main --base origin/staging   # the rules below
python scripts/db/migrate.py status [--fail-on-pending]       # what the database in $DATABASE_URL has and lacks
python scripts/db/migrate.py apply --expect-host <host>       # apply what's pending; refuses any other host
python scripts/db/migrate.py integrity                        # read-only health of constraints, indexes, keys, RLS
python scripts/db/migrate.py baseline --expect-host <host> --through 029   # record migrations applied by hand
```

The rules (`lint`, enforced in CI):

- Names are `NNN_lowercase_words.sql`, numbered without gaps.
- A migration that is on `main` or `staging` (applied in production or staging) is never edited or removed: fix
  forward with a new one.
- A new table enables row-level security in the same migration. Hirvello's API connects as the table owner; with RLS
  on and no policies, Supabase's public API (anon and authenticated keys) reads and writes nothing
  (`backend/tests/test_rls.py` proves it).
- No `BEGIN`/`COMMIT` (each file runs in one transaction) and no `CONCURRENTLY`.
- Destructive or locking statements (drop, truncate, delete, rename, type changes, `SET NOT NULL`) need a
  `-- migration-review: <why it's safe>` line. Prefer expand and contract: add the new shape, deploy code that
  uses it, and remove the old shape in a later release.

Validation in CI (*Database Validation*): every migration on an empty Postgres 17, re-applying as a no-op, the
upgrade from the target branch's schema with its seed data, then integrity. Staging applies its migrations on every
deploy. **Production is never reset or recreated**, and its migrations are applied deliberately: with the
`github-actions` deployer, a pending migration stops the deploy until someone runs *Production Deployment* with
`apply_migrations` (after reading them, and with the environment's approval); with `platform-git`, apply them by
hand before merging the release. Production's ledger needs a one-time `baseline --through 029` before the
workflow can read it (environments.md).

## Rollback

*Actions > Rollback > Run workflow* ([runbook.md](runbook.md#roll-back-a-release)). Leave the target empty to list
the verified deployments (`deploy/<environment>/<part>` statuses), then run it again with one. It redeploys what
was built before (nothing is rebuilt): Vercel promotes the earlier deployment, and Railway redeploys the earlier
image. Database migrations are never reversed; the plan lists those added since the target and stops unless you
acknowledge them, so code is never rolled back past a schema change it can't run on. Production rollback stays off
until `ROLLBACK_PRODUCTION_ENABLED` is `true`, which you set after a rollback drill on staging has worked.

## Monitoring and notifications

| What | Where it shows |
| --- | --- |
| A failed check on a pull request | the pull request; GitHub emails the author |
| Staging not validated | the `release/staging-validated` status (failure) and the run's summary |
| A failed production release | an issue, "Production release failed" (one issue, a comment per failure) |
| A failed nightly run | an issue, "Nightly regression failed" |
| Production down | an issue, "Production is down", opened by `monitor.yml` (every 30 minutes once `MONITOR_ENABLED` is `true`) and closed when it recovers |
| Health endpoints | API `/health` (with the commit) and `/health/ready` (the database answers, 503 if not); website `/healthz` (the commit) |

Watch the repository (*Watch > Custom > Issues*) to get these by email. GitHub's scheduled runs can start late and
stop on repositories without activity for 60 days; keep Railway's and Vercel's own deploy and incident notifications
on as well.

## Load testing

`loadtest/k6/hirvello.js` simulates job seekers (signed out), candidates and recruiters (synthetic accounts) with a
pause between pages; `loadtest/run.sh` runs it at each level of concurrent users and `loadtest/report.py` reports
requests, throughput, errors and p50/p95/p99 per level and per request.

- Weekly (Mondays) and by hand: 100 concurrent users against the CI stack (one runner, local Postgres, stand-in
  auth, mock AI). It measures the code and catches regressions; it says nothing about hosting capacity.
- By hand against staging: *Load Test*, target `staging` (levels default 10, 50, 100). It refuses production's
  hosts, uses synthetic staging accounts, and adds Railway's CPU and memory when the staging token is set.
- Never against production. The report describes what one run measured; no run proves a supported number of users.

## Security findings and exceptions

`scripts/ci/audit_gate.py` applies one policy to every scanner:

| Scanner | Blocks | Reported, not blocking |
| --- | --- | --- |
| npm audit | critical anywhere; high in a package the app runs | high in build or test tools; moderate, low |
| pip-audit | any known vulnerability (PyPI advisories carry no severity) | – |
| CodeQL | security-severity 9.0 and above | everything else (Security > Code scanning) |
| Trivy (image) | critical with a fix available | the rest |
| gitleaks | any finding | – |

To accept a finding for a while, add it to `.github/security-exceptions.json` in a pull request:

```json
[{ "id": "GHSA-xxxx-xxxx-xxxx", "reason": "Only the Studio's build tool uses it; no fix yet", "accepted_by": "<name>", "expires": "2027-03-31" }]
```

An expired exception stops applying, so the finding fails the build again until it's fixed or reviewed again. A
real secret found by gitleaks is never an exception: rotate it first, then remove it ([runbook.md](runbook.md)).
`.gitleaksignore` lists only test fixtures that aren't secrets, by fingerprint.

## Branch protection

> Not applied: as of 2026-12-21 neither `main` nor `staging` has a ruleset or branch protection. They are
> created when CI/CD is restored (step 6 in [ci-cd-paused.md](ci-cd-paused.md#restoring-cicd-and-staging)).

Set once by a repository admin (*Settings > Rules > Rulesets*, or the commands in [environments.md](environments.md#branch-protection)):

- `main` and `staging`: changes through pull requests only; *Required Quality Gate* must pass; no force pushes;
  no deletion. Admins may bypass only through a pull request.
- `main` additionally: pull requests come from `staging` or `hotfix/*` (Release Validation enforces it).
- Environment `production`: required reviewer (the owner); deployment branches `main` only.
- Environment `staging`: deployment branches `staging` only.

## Costs

The repository is public, so GitHub Actions minutes, CodeQL, secret scanning and rulesets cost nothing. A pull
request uses roughly 15 runner-minutes in parallel jobs (the critical journeys are the longest); a staging deploy
roughly 40; the nightly run roughly 60. Staging needs its own Supabase project (free tier, or about $10/month for
a second project on a paid organization), a Railway environment (usage-based, a few dollars a month for one small
always-on instance) and a Vercel domain on the existing project (no extra cost on the current plan). No paid tool
is required.
