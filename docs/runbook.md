# Runbook

What to do when production or a release goes wrong. Pipeline: [CI-CD.md](CI-CD.md). Settings:
[environments.md](environments.md).

> **While CI/CD is paused** ([ci-cd-paused.md](ci-cd-paused.md)): there are no *Production Deployment* runs or
> release issues, so compare `/healthz` and `/health` with `origin/main` directly. Reproduce problems locally
> (`e2e/run.sh`), not on staging. The *Rollback* workflow is off: roll back from the Vercel and Railway dashboards
> (below), or `git revert` the commit on `main` and push; never force-push. "A release failed" doesn't apply.

## First five minutes

1. **What is broken, for whom?** Open the website and the API's `/health` and `/health/ready`. Check the open
   issues ("Production is down", "Production release failed") and *Actions* for the latest *Production
   Deployment* run.
2. **Did a release just go out?** Compare the commit in `/healthz` (website) and `/health` (API) with `main`. If the
   problem started with the release, roll back (below) before debugging.
3. **Is it a platform?** Railway, Vercel, Supabase and Sanity status pages; Railway's deploy logs; Vercel's
   function logs.
4. Write down what you saw and when, in the incident issue. Keep customer data out of it.

Don't run tests against production, reset or recreate its database, or "try something" on it. Reproduce on staging.

## Roll back a release

*Actions > Rollback > Run workflow*:

1. Environment `production`, target empty: the summary lists the verified deployments.
2. Run again with the target commit. The plan lists database migrations added since; they stay applied. Read them:
   if the older code can't run on the newer schema (a column it needs was dropped or renamed), don't roll back the
   API; fix forward instead. Tick *acknowledge_newer_migrations* only when the older code is compatible.
3. Approve the `production` environment. Vercel promotes the earlier deployment; Railway redeploys the earlier image;
   both are checked until they serve that commit. The log is kept for 90 days.
4. Revert the bad change on `staging` (a pull request), and release the fix normally.

Without the workflow (tokens not set up yet): Vercel *Deployments* > the last good production deployment >
*Promote to Production*; Railway *Deployments* > the last good one > *Rollback*. Then check `/healthz` and
`/health`.

Never cancel a production deployment that is half done: the API and the website could end on different versions.
Let it finish, then roll back.

## A release failed

The run's summary says which stage. *Release Validation*: the code wasn't validated on staging; merge through a
release pull request from `staging`. *CI*: fix on a branch. *Deploy* or *Await platform deployments*: read the
platform's build log; production may still serve the previous version (check `/healthz`), which is safe. *Smoke
tests*: the new version is live and failing a check: roll back, then investigate on staging.

## Database recovery

- **Supabase backups**: daily backups (and point-in-time recovery if enabled) under *Database > Backups*. A restore
  replaces the whole database: agree it first, note the time you're restoring to, and expect to lose writes since.
- **A bad migration**: never edit or delete the migration file. Write a new migration that repairs it, test it on a
  copy (`db_validate.py`) and on staging, then apply it to production with approval.
- **Integrity**: `DATABASE_URL=<production> python scripts/db/migrate.py integrity` is read-only and lists
  unvalidated constraints, invalid indexes, tables without a primary key or without RLS.
- **Migration ledger out of step** (a migration applied by hand): `migrate.py status` shows it; record it with
  `baseline --through NNN` only after confirming the schema really has it.

## Sanity (website content) recovery

- A wrong publish: open the document's history in the Studio and restore the previous revision, then publish.
- A deleted document: *History* still has it for the plan's retention; restore from there.
- The website tolerates Sanity being down: pages fall back to their built-in copy (the `marketing` journey checks
  it).
- Before a large content change, export the dataset: `npx sanity dataset export production backup.tar.gz`.

## A secret leaked

1. Rotate it at its source first (Supabase, Groq, Resend, Sanity, Vercel, Railway, Google), and update it on the
   platform and in GitHub.
2. Then remove it from the code. It stays in Git history; rotation is what makes it harmless.
3. Check the provider's logs for use since the leak.
4. gitleaks and GitHub's secret scanning (with push protection) are on to catch the next one.

## Troubleshooting

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Website up, every API call fails | API down, or `NEXT_PUBLIC_API_URL`/CORS mismatch | `/health`; Railway logs; `FRONTEND_URL`/`CORS_ORIGINS` |
| `/health` ok, `/health/ready` 503 | the database is unreachable or saturated | Supabase status and connection count; restart the API |
| Everyone signed out, 401s | Supabase URL or JWKS changed | `SUPABASE_URL` on the API and website match the project |
| "This workspace isn't available" for a customer | workspace suspended | `/admin` (platform admin) |
| AI features answer with rules only | provider key missing, limit reached, provider down | `AI_PROVIDER`, the key, `AI_REQUESTS_PER_HOUR`, provider status |
| Staging run fails in preflight | staging not configured, or a production value in staging | the error names the setting ([environments.md](environments.md)) |
| Production run fails at *Release Validation* | `main` changed without a staging-validated release | release through a `staging` pull request, or a `hotfix/*` |
| CI e2e fails, passes on rerun | a flaky check | the nightly run's flaky report names it; fix the check, don't retry until green |
| `npm ci` fails in CI | `package-lock.json` doesn't match `package.json` | run `npm install` locally and commit the lockfile |
| Dependency Audit fails on a new advisory | a vulnerable dependency | update it; if there's no fix, add a dated exception ([CI-CD.md](CI-CD.md#security-findings-and-exceptions)) |
