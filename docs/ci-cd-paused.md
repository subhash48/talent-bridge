# CI/CD and staging: paused

**Status:** paused on 2026-12-21, temporarily, at the owner's request.
**Nothing was deleted.** Every workflow file, script, test and CI/CD document is still in the repository. The workflows are switched off in GitHub's settings, and the switch is reversible with one command each.

The full pipeline is described in [CI-CD.md](CI-CD.md), and its environments and settings in [environments.md](environments.md). Both describe the restored state, not the current one.

## Why

While the product is still being built, one person works directly on `main`. The pipeline (pull requests into `staging`, staging validation, then a release pull request into `main`) assumes a staging environment, which doesn't exist yet. Because of that, every direct push to `main` failed *Production Deployment*'s Release Validation and added a comment to the issue "Production release failed" (#10).

## What was paused

Every workflow below was disabled with `gh workflow disable <id>`. A disabled workflow keeps its file and its run history.

| Workflow | ID | File | Triggers it had |
| --- | --- | --- | --- |
| Production Deployment | 462064828 | `.github/workflows/production.yml` | push to `main`; by hand |
| Staging Deployment | 462051428 | `.github/workflows/staging.yml` | push to `staging`; by hand |
| Nightly Regression | 462064826 | `.github/workflows/nightly.yml` | daily 07:17 UTC; Mondays 07:47 UTC; by hand |
| Uptime Monitor | 462064824 | `.github/workflows/monitor.yml` | every 30 minutes (it did nothing until `MONITOR_ENABLED`); by hand |
| Continuous Integration | 461116317 | `.github/workflows/ci.yml` | pull requests into `staging`/`main`; merge queue; by hand; called by staging and production |
| Security Validation | 462064830 | `.github/workflows/security.yml` | called by CI and nightly; by hand |
| Sanity and E2E Tests | 462064821 | `.github/workflows/e2e.yml` | called by CI, staging and nightly; by hand |
| Load Test | 462064823 | `.github/workflows/load-test.yml` | called by nightly; by hand |
| Rollback | 462064829 | `.github/workflows/rollback.yml` | by hand only |

The commands used:

```bash
R=subhash48/talent-bridge
gh run list -R $R --status in_progress   # must be empty: disabling never cancels a run, and a production run must never be cut off
gh workflow disable 462064828 -R $R      # Production Deployment (first: every direct push to main would fail it)
gh workflow disable 462051428 -R $R      # Staging Deployment
gh workflow disable 462064826 -R $R      # Nightly Regression
gh workflow disable 462064824 -R $R      # Uptime Monitor
gh workflow disable 461116317 -R $R      # Continuous Integration
gh workflow disable 462064830 -R $R      # Security Validation
gh workflow disable 462064821 -R $R      # Sanity and E2E Tests
gh workflow disable 462064823 -R $R      # Load Test
gh workflow disable 462064829 -R $R      # Rollback
gh workflow list --all -R $R             # the nine show disabled_manually; Dependency Graph stays active
```

`ci.yml`, `security.yml`, `e2e.yml` and `load-test.yml` are reusable workflows. GitHub still runs a disabled reusable workflow when an enabled workflow calls it. So their callers (`ci.yml`, `staging.yml`, `production.yml`, `nightly.yml`) are disabled too, and nothing calls them.

## What was not changed

- **Files.** These are all unchanged:
  - `.github/workflows/*.yml`, `.github/actions/setup`, `.github/actions/install-tool`
  - `.github/security-exceptions.json`, `.gitleaksignore`
  - `scripts/check.sh`, `scripts/ci/*`, `scripts/db/migrate.py`
  - `backend/tests`, `frontend/tests`, `studio/tests`, `e2e/`, `loadtest/`
  - `docs/CI-CD.md`, `docs/environments.md`, `docs/testing.md`, `docs/runbook.md` (each got only a short "paused" note pointing here)
- **Production deploys.** Vercel (the website) and Railway (project invigorating-unity, the API) still deploy `main` through their own Git integrations. They never waited for GitHub Actions. On 108f659, the commit before the pause, Railway finished at 05:02:49Z and Vercel at 05:03:15Z, while CI was still running and *Production Deployment* went on to fail. Keep it that way while paused: if Vercel's *Deployment Checks* or Railway's *Wait for CI* were ever switched on, production would stop deploying, because no check runs any more.
- **GitHub Actions itself stays enabled** for the repository, and the GitHub-managed **Dependency Graph** workflow (ID 462037434, `dynamic/dependabot/update-graph`) stays active. Dependabot runs it to keep the dependency graph for `backend/requirements.txt` current, and Dependabot alerts are computed from that graph.
- **Security settings.** All unchanged:
  - Secret scanning: on
  - Push protection: on
  - Dependabot alerts: on
  - Dependency graph: on
  - Dependabot security updates: off, as before. There is no `.github/dependabot.yml`, so Dependabot opens no pull requests or branches.
- **Branch protection.** There was nothing to relax: as of 2026-12-21, `main` and `staging` had no ruleset and no branch protection. The rules in [CI-CD.md](CI-CD.md#branch-protection) were never applied, and none of the five GitHub environments has protection rules.
- **`staging`.** The branch is kept, dormant, and not deleted. No staging infrastructure was created. No repository variable or secret was added (there are none).

## What you lose while it's paused

- No automated check runs on pushes or pull requests. The local commands below replace them, so run them.
- No CodeQL and no Trivy image scan. The alerts already under *Security > Code scanning* stay, but they are no longer refreshed.
- No nightly full regression, no full backend suite on Postgres and no flaky-check report. Run `npm run test:regression` locally before larger changes.
- No uptime monitor. It was inactive anyway, since `MONITOR_ENABLED` was never set. Keep Railway's and Vercel's own notifications on.
- No Rollback workflow. Use the dashboards instead (below).
- No `release/staging-validated` or `deploy/production/*` commit statuses.

## The temporary workflow

**Local development → local testing → push to `main` → Vercel and Railway deploy → production verification.**

1. Start from the latest `main`:

   ```bash
   git fetch origin && git switch main && git pull --ff-only
   ```

2. Work on `main`, or on a short-lived local branch that you merge locally. Don't push extra branches: Vercel builds a Preview for every pushed branch, and Preview still uses production's API and Supabase values.
3. Run the local checks below. Fix what fails. Never skip, disable or loosen a test, and never weaken a security check ([CLAUDE.md](../CLAUDE.md)). Write down which checks actually ran.
4. If the change needs a database migration, apply it to production first, with the owner's explicit approval (`python scripts/db/migrate.py ...`, [CI-CD.md](CI-CD.md#database-migrations)). Then push the code that needs it. Never reset or recreate production.
5. Push:

   ```bash
   git log --oneline origin/main..HEAD && git push origin main
   ```

   Never use `--force`. A push to `main` is a production deploy.
6. Verify production (below).

### One-time setup on your machine

```bash
(cd frontend && npm ci) && (cd studio && npm ci) && (cd e2e && npm ci)
python -m pip install -r backend/requirements.txt pip-audit==2.10.1   # requirements include pytest and ruff 0.16.10
```

Then install the rest:

- gitleaks 8.30.1 and actionlint 1.7.12, from their GitHub releases. These are the versions CI pins.
- Docker, for the API image Railway builds.
- A throwaway local Postgres 17, for example `docker run -d -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17`.

Then point the tests at it:

```bash
export E2E_ADMIN_URL=postgresql://postgres@127.0.0.1:5432/postgres   # the harnesses refuse any non-local host
```

### Local checks before every push

These are run from the repository root in Git Bash. Each step names the CI job it replaces (`.github/workflows/ci.yml`, `.github/workflows/security.yml`, `.github/workflows/e2e.yml`).

Note that `scripts/check.sh` compares migrations against `origin/staging` (`npm run lint`, `npm run test:db`). While staging is dormant, use the `origin/main` forms below. They are what `ci.yml` runs for `main`.

**1. Configuration Validation** (always)

```bash
python scripts/ci/check_workflows.py
actionlint
python scripts/ci/check_env_exposure.py
python scripts/db/migrate.py lint --base origin/main
python -m ruff check --config backend/pyproject.toml scripts loadtest e2e
python -m ruff format --check --config backend/pyproject.toml scripts loadtest
```

**2. Frontend CI** (website changes)

```bash
cd frontend
npm run lint
npm test
( while IFS='=' read -r name value; do export "$name=$value"; done < <(python ../scripts/ci/check_env_exposure.py --print-canaries)
  npm run build )                                    # server secrets set to canaries
npm run typecheck                                    # after the build: it reads .next/types
python ../scripts/ci/check_env_exposure.py --bundle .next
cd ..
```

**3. Backend CI** (always)

```bash
(cd backend && python -m ruff check app tests && python -m pytest -q -p no:cacheprovider)
```

**4. Studio CI** (Studio changes)

```bash
(cd studio && npm run typecheck && npm run validate && npm test \
  && SANITY_STUDIO_PROJECT_ID=ci-check SANITY_STUDIO_DATASET=production npm run build)
python scripts/ci/check_env_exposure.py --bundle studio/dist
```

**5. Security Validation** (always)

```bash
for folder in frontend studio e2e; do python scripts/ci/audit_gate.py npm "$folder"; done
python scripts/ci/audit_gate.py pip backend/requirements.txt
gitleaks git --redact --verbose --no-banner --exit-code 1 --log-opts="--full-history HEAD" .
```

CodeQL and Trivy have no local step. Review any change to authentication, uploads or queries with extra care.

**6. Database Validation and Authorization Tests** (backend, database, authentication or billing changes; any migration). Needs Postgres.

```bash
python scripts/ci/db_validate.py --base origin/main --released origin/main   # fresh database, upgrade from main, integrity
npm run test:integration                                                      # security suite + migration, identity and concurrency tests
```

**7. Build Validation** (`backend/Dockerfile` or `backend/requirements.txt` changes, or before any backend release). Needs Docker.

```bash
docker build -t hirvello-api:local backend
docker run -d --rm --name hirvello-api-check -p 8001:8000 -e AI_PROVIDER=mock -e ENVIRONMENT=test hirvello-api:local
sleep 10; curl -sf http://localhost:8001/health && curl -sf http://localhost:8001/health/ready
docker stop hirvello-api-check
```

**8. End to end** (anything a user can see or do). Needs Postgres and Chrome.

```bash
npm run test:e2e          # the critical journeys (e2e/critical-journeys.txt) through e2e/run.sh
npm run test:regression   # every journey, then Firefox and WebKit: before larger changes (what staging and nightly ran)
```

### Production verification after every push

```bash
SHA=$(git rev-parse origin/main)
API=https://talent-bridge-production-aad7.up.railway.app
WEB=<the production website: Vercel > Project > Settings > Domains>
python scripts/ci/deploy_check.py backend "$API" --sha "$SHA" --expect-database postgresql --timeout 1200
python scripts/ci/deploy_check.py frontend "$WEB" --sha "$SHA" --timeout 1200
python scripts/ci/live_checks.py --tier production --web "$WEB" --api "$API" --sha "$SHA"   # read-only: no sign-in, no writes, no AI
gh api repos/subhash48/talent-bridge/commits/$SHA/status --jq '.statuses[] | [.context, .state] | @tsv'
```

In the commit status, expect `Vercel` success and `invigorating-unity - talent-bridge` success. `just-enthusiasm - talent-bridge` is a second Railway project that fails on every push; ignore it. Then look at the pages the change touched. On production that means looking only: no sign-ups or writes with real data.

**If it's broken:**

- Roll back from the dashboards: Vercel *Deployments* > the last good production deployment > *Promote to Production*; Railway *Deployments* > the last good one > *Rollback*.
- Or `git revert <sha>` on `main` and push.
- Migrations are never reversed ([runbook.md](runbook.md)).

## Restoring CI/CD and staging

Do this in order. `R=subhash48/talent-bridge`.

1. **Check that `main` holds everything.**

   ```bash
   git fetch origin && git rev-list --left-right --count origin/main...origin/staging
   ```

   `staging` must have nothing that isn't in `main`. Merge it into `main` first if it does; never force-push.

2. **Turn the checks back on, then run CI on `main`.**

   ```bash
   gh workflow enable 462064830 -R $R   # Security Validation
   gh workflow enable 462064821 -R $R   # Sanity and E2E Tests
   gh workflow enable 462064823 -R $R   # Load Test
   gh workflow enable 461116317 -R $R   # Continuous Integration
   gh workflow run ci.yml -R $R --ref main
   gh run watch -R $R "$(gh run list -R $R --workflow ci.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
   ```

   Fix anything red on `main` before going on. If CodeQL default setup was turned on during the pause, turn it off first: GitHub rejects the workflow's CodeQL uploads while default setup is on.

3. **Set up staging.** Follow [environments.md, "Setting up staging"](environments.md#setting-up-staging), steps 1-9:
   - its own Supabase project, Railway environment, Vercel domain and Sanity dataset
   - change Vercel's Preview values so no preview talks to production
   - the GitHub `staging` environment, its variables and secrets, and `STAGING_DEPLOYER`

4. **Bring `staging` level with `main` and validate it.**

   ```bash
   gh workflow enable 462051428 -R $R   # Staging Deployment
   gh pr create -R $R --base staging --head main --title "Sync main into staging after the CI/CD pause" --body "Brings staging level with main before re-enabling releases."
   ```

   Merge that pull request once CI passes. *Staging Deployment* must end with `release/staging-validated: success` on the new staging commit.

5. **Production checks.** Set the two variables, then re-enable the workflow and dispatch it once on `main`:

   ```bash
   gh variable set PRODUCTION_WEB_URL -R $R --body "https://<the production website>"
   gh variable set PRODUCTION_API_URL -R $R --body "https://talent-bridge-production-aad7.up.railway.app"
   gh workflow enable 462064828 -R $R   # Production Deployment
   gh workflow run production.yml -R $R --ref main
   ```

   Release Validation passes because `main`'s tree now equals the validated staging commit. *Await platform deployments* and *Production Smoke Tests* must pass. Then close the old issues:

   ```bash
   gh issue close 10 -R $R --comment "Production checks configured; release verified."
   ```

6. **Branch protection, created for the first time.** Run the ruleset loop and the environment commands in [environments.md, "Branch protection"](environments.md#branch-protection):
   - rulesets `protect-main` and `protect-staging`: pull requests only, *Required Quality Gate* required, no force pushes, no deletion
   - `staging` environment: branch `staging` only
   - `production` environment: the owner as required reviewer, branch `main` only. GitHub environment names are case-insensitive, so this changes the Vercel-created `Production` environment. Check that Vercel's deployments still show afterwards.

7. **Scheduled and manual workflows.**

   ```bash
   gh workflow enable 462064826 -R $R   # Nightly Regression
   gh workflow enable 462064824 -R $R   # Uptime Monitor
   gh variable set MONITOR_ENABLED -R $R --body true
   gh workflow enable 462064829 -R $R   # Rollback (production stays off until ROLLBACK_PRODUCTION_ENABLED, after a staging drill)
   ```

   Close issue #11 ("Nightly regression failed") once a nightly run passes. Its failure (run 50850613536) was in the nightly's second pass over the same stack: signed-in pages looped (`ERR_TOO_MANY_REDIRECTS`) and the API answered 401, while the first pass and the next nightly on the same commit passed. Look at the test stand-ins' sign-in between passes before trusting the flaky-check report again.

8. **Optional.** To make GitHub Actions the single production deployer, follow [environments.md, "Production deploys from GitHub Actions"](environments.md#production-deploys-from-github-actions-recommended).

9. **Clean up.**
   - Remove the "paused" notes from `CLAUDE.md`, `README.md`, `docs/CI-CD.md`, `docs/environments.md`, `docs/testing.md`, `docs/repository.md` and `docs/runbook.md`.
   - Delete this file, or mark it as history.
   - Go back to `feat/*` or `fix/*` branches from `staging` ([CI-CD.md](CI-CD.md#branches)).

10. **Confirm.**

    ```bash
    gh workflow list --all -R $R
    ```

    Every workflow should show `active`.
