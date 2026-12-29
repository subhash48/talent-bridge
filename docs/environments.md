# Environments

Hirvello runs in three places. Each has its own database, auth, API and content, and none reads another's data.

| | Local | Staging | Production |
| --- | --- | --- | --- |
| Website | `npm run dev` in `frontend/` (:3000) | Vercel, the `staging` branch at `https://staging.hirvello.com` | Vercel, `main`, at `https://www.hirvello.com` (`hirvello.com` redirects there with a 308) |
| API | uvicorn (:8000) or `docker compose up` | Railway, environment `staging` | Railway, environment `production` |
| Database and auth | SQLite, or a local Postgres; Supabase CLI or a dev project | its own Supabase project | Supabase project `tvnngwhrhsaztaseyrpz` |
| Content | Sanity dataset of your choice, or none | Sanity dataset `staging` | Sanity dataset `production`, edited in the Marketing Studio at `https://studio.hirvello.com` |
| AI | `mock` | the real provider with its own key and a low request limit | the real provider |
| Email | none (messages stay in the portal) | none, or a sandbox sender to the team only | Resend |
| Search engines | – | `noindex`, robots closed | indexed |

CI and the end-to-end tests use none of these: they start a throwaway stack (Postgres in a container, stand-ins for
Supabase Auth and Sanity, the mock AI provider). The test harnesses refuse any database host but a local one.

## Setting up staging

> **Dormant while CI/CD is paused** ([ci-cd-paused.md](ci-cd-paused.md)): don't create staging services or any
> `STAGING_*` setting until it is restored.

Staging must never read or modify production's customer data, so it gets its own services. Until it has them (no
`STAGING_*` variable, `STAGING_DEPLOYER` or staging `DATABASE_URL` at all), `staging.yml` deploys nothing and
validates releases with CI and the full regression only. Once any one of them is set, the preflight requires all of
them, and the deploy and live checks are part of every validation. In this order:

1. **Supabase**: create a project `hirvello-staging` (same region as production). In *Authentication*, enable email
   and Google sign-in, set the Site URL to `https://staging.hirvello.com` and add
   `https://staging.hirvello.com/**` to the redirect URLs. Create a separate Google OAuth client (or add the
   staging callback `https://<staging-ref>.supabase.co/auth/v1/callback` to a test client), not production's.
2. **Database**: with the staging connection string in `DATABASE_URL`, run
   `python scripts/db/migrate.py apply --expect-host <staging db host>`. That creates the schema and the ledger;
   from then on `staging.yml` applies new migrations itself. For demo data run `python -m app.db.seed` against it
   (never against production).
3. **Railway**: in the project, add an environment `staging` (*Environments > New*, duplicate production's service,
   **then replace every variable** with staging values, see below). Give it a public domain. Create a project token
   for the staging environment (*Project Settings > Tokens*).
4. **Vercel**: add the domain `staging.hirvello.com` to the project and assign it to the Git branch `staging`
   (*Domains > Edit > Git Branch*). Add Preview environment variables scoped to the branch `staging` (staging's
   API, Supabase and Sanity values). **Today the Preview environment uses production's values**: change Preview's
   `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` so no preview talks
   to production. Enable *Deployment Protection > Protection Bypass for Automation* and keep its secret.
5. **Sanity**: create a dataset `staging` (*sanity.io/manage > Datasets*) and, if you want production's content to
   start from, copy it: `npx sanity dataset copy production staging`.
6. **DNS**: point `staging.hirvello.com` at Vercel (a CNAME to `cname.vercel-dns.com`).
7. **GitHub**: create the `staging` environment and the variables and secrets below; set `STAGING_DEPLOYER`.
8. **Test accounts**: create the synthetic staging accounts ([testing.md](testing.md#test-accounts)).
9. Push to `staging` (or re-run *Staging Deployment*). The preflight says what's missing.

## Production deploys from GitHub Actions (recommended)

Today Vercel and Railway deploy `main` themselves (`PRODUCTION_DEPLOYER` unset = `platform-git`). To make GitHub
Actions the single deployer, with the `production` environment's approval in front of every deploy:

1. Create a Vercel token (*Account Settings > Tokens*, scoped to the team) and a Railway project token for the
   production environment; add them to the `production` environment's secrets with `DATABASE_URL`.
2. Record production's migrations once, with approval and the production connection string in `DATABASE_URL`:
   `python scripts/db/migrate.py baseline --expect-host <production db host> --through 029`. This only writes the
   ledger; it runs no migration.
3. Turn off the platforms' own deploys of `main`: Railway (*service > Settings > Source*: disconnect the branch
   trigger, or turn on *Wait for CI*); Vercel (`git.deploymentEnabled.main: false` in `frontend/vercel.json`, or
   *Settings > Git > Ignored Build Step*).
4. Set `PRODUCTION_DEPLOYER` to `github-actions`. The next merge into `main` waits for your approval in *Actions*.

## GitHub variables and secrets

*Settings > Secrets and variables > Actions*. Variables are not secret (they appear in logs); secrets are masked.
Environment secrets reach only the jobs that declare that environment.

### Repository variables

| Name | Example | Used by |
| --- | --- | --- |
| `STAGING_DEPLOYER` | `platform-git` or `github-actions` | staging.yml |
| `STAGING_WEB_URL` | `https://staging.hirvello.com` | staging, nightly, rollback |
| `STAGING_API_URL` | `https://<staging>.up.railway.app` | staging, nightly, load test, rollback |
| `STAGING_DB_HOST` | `db.<staging-ref>.supabase.co` | staging preflight and migrations (`--expect-host`) |
| `STAGING_SUPABASE_URL` | `https://<staging-ref>.supabase.co` | live checks, load test |
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` (public) | live checks, load test |
| `STAGING_SANITY_PROJECT_ID`, `STAGING_SANITY_DATASET` | `…`, `staging` | live checks |
| `PRODUCTION_DEPLOYER` | unset (`platform-git`) or `github-actions` | production.yml |
| `PRODUCTION_WEB_URL` | the production website's address | production, nightly, monitor, rollback; staging's isolation check |
| `PRODUCTION_API_URL` | `https://talent-bridge-production-aad7.up.railway.app` | the same |
| `PRODUCTION_DB_HOST` | production's database host | production migrations; staging's isolation check |
| `PRODUCTION_SUPABASE_URL`, `PRODUCTION_SUPABASE_PUBLISHABLE_KEY` | public | smoke tests; isolation checks |
| `PRODUCTION_SANITY_PROJECT_ID`, `PRODUCTION_SANITY_DATASET` | `…`, `production` | smoke tests |
| `VERCEL_TEAM_ID`, `VERCEL_PROJECT_ID` | `team_…`, `prj_…` | github-actions deploys, rollback |
| `RAILWAY_SERVICE_ID` | the API service's ID | github-actions deploys, rollback, load test |
| `LIVE_CANDIDATE_EMAIL`, `LIVE_BUSINESS_EMAIL`, `LIVE_RECRUITER_EMAIL`, `LIVE_UNLINKED_EMAIL` | synthetic staging accounts | staging live checks |
| `LIVE_AI_ENABLED` | `true` | nightly: one real AI request on staging |
| `LOADTEST_CANDIDATE_EMAILS`, `LOADTEST_RECRUITER_EMAILS`, `LOADTEST_JOB_ID` | comma-separated synthetic accounts; a staging job | staging load test |
| `MONITOR_ENABLED` | `true` | monitor.yml |
| `ROLLBACK_PRODUCTION_ENABLED` | `true` after a staging rollback drill | rollback.yml |

### Repository secrets

| Name | What |
| --- | --- |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Vercel's *Protection Bypass for Automation*, so checks can reach protected deployments |

### Environment `staging` secrets

| Name | What |
| --- | --- |
| `DATABASE_URL` | staging's Postgres (direct connection, port 5432), for migrations and integrity checks |
| `LIVE_TEST_PASSWORD` | the synthetic staging accounts' password |
| `LOADTEST_PASSWORD` | the load-test accounts' password |
| `VERCEL_TOKEN`, `RAILWAY_TOKEN` | github-actions deploys and rollback (the Railway token scoped to staging) |

### Environment `production` secrets

Protection: required reviewer (the owner), deployment branches `main` only.

| Name | What |
| --- | --- |
| `DATABASE_URL` | production's Postgres, for migration status and approved applies |
| `VERCEL_TOKEN`, `RAILWAY_TOKEN` | github-actions deploys and rollback (the Railway token scoped to production) |

No workflow needs Supabase's service-role or secret key, an AI provider's key, the Resend key or a Sanity write
token: those stay on the platforms (Railway and Vercel environment variables) and never enter GitHub. AI provider keys
live on Railway only, never on Vercel ([ai-router.md](ai-router.md#setting-it-up)).

## Application variables

Set on each platform per environment. *Secret* means it must never reach a browser, a log or Git.

### API (Railway; `backend/.env` locally)

| Name | Secret | Staging | Production |
| --- | --- | --- | --- |
| `ENVIRONMENT` | | `production` (staging runs production's code paths) | `production` |
| `DATABASE_URL` | yes | staging's database | production's database |
| `SUPABASE_URL` | | staging's project | production's project |
| `SUPABASE_JWKS_URL` | | unset (derived) | unset |
| `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) | yes | staging's | production's |
| `FRONTEND_URL`, `CORS_ORIGINS` | | `https://staging.hirvello.com` | the production website |
| `AI_PROVIDER` | | `groq` | `groq` (the other values: [ai-router.md](ai-router.md#what-ai_provider-means-now)) |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | yes | a separate key with a low spend limit | production's |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `XAI_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY` | yes | unset, or a separate key with a low spend limit | unset until that provider is used; then production's own key, sealed |
| `ELEVENLABS_VOICE_ID` | | as production | a voice from the ElevenLabs account, set with its key |
| `GROQ_MODEL`, `GEMINI_MODEL`, `GROQ_TRANSCRIPTION_MODEL` | | as production | `openai/gpt-oss-120b` |
| `OPENAI_MODEL`, `ANTHROPIC_MODEL`, `XAI_MODEL` | | as production | unset (read only when `AI_PROVIDER` names that provider) |
| `AI_CANDIDATE_DATA_PROVIDERS` | | as production | unset keeps today's behaviour (only `AI_PROVIDER`'s Groq or Gemini); list a provider once its data terms are accepted |
| `AI_PLATFORM_BUDGET_USD`, `AI_SPEND_CAP_USD` | | small test amounts | unset until the owner sets a budget; unset means no hosted AI for applications |
| `AI_ENABLED_MODELS`, `AI_DISABLED_MODELS`, `AI_REGISTRY_OVERRIDES` | | as production | as needed |
| `AI_FIXTURE_PROVIDER`, `AI_TEST_ASSUMED_QUALITY`, the providers' `*_BASE_URL` | | unset | unset (ignored when `ENVIRONMENT=production`) |
| `AI_REQUESTS_PER_HOUR` | | low (e.g. 20) | as needed |
| `RESEND_API_KEY`, `EMAIL_FROM` | key: yes | unset (no email) or a sandbox | production's |
| `CONTACT_BUSINESS_EMAIL`, `CONTACT_SUPPORT_EMAIL` | | the team's test inbox | unset (business@, support@) |
| `SEED_DEMO_DATA` | | `false` (seed by hand) | `false` |
| `PORTAL_INVITES_ENABLED` | | as needed | as needed |
| `ASHBY_API_KEY`, `ASHBY_WEBHOOK_SECRET` | yes | unset, or a sandbox | production's |
| `ASHBY_SYNC_INVITE_MAX_AGE_DAYS`, `ASHBY_STAGE_TITLE_MAP` | | – | as needed |
| `ENABLE_ASHBY_DEMO` | | unset (ignored in production mode) | unset |
| `VIDEO_APPLICATIONS_ENABLED` | | `true` once its bucket is made, to test it | `false` until the owner approves the steps in [video-applications.md](video-applications.md#going-live-the-owners-decisions-in-this-order) |
| `MEDIA_STORAGE`, `MEDIA_BUCKET` | | `supabase`, staging's own private bucket | `supabase` and `application-media` (`local` is never used in production: the feature stays off) |
| `MEDIA_MAX_SECONDS`, `MEDIA_MAX_*_MB`, `MEDIA_RETENTION_DAYS`, `SUBMISSION_RETENTION_DAYS`, `DRAFT_RETENTION_DAYS`, `ORPHAN_UPLOAD_HOURS`, `MEDIA_GRANT_DAYS` | | as production | the defaults until the owner decides otherwise |
| `JOB_FEED_REFRESH_MINUTES`, `AUDIT_RETENTION_DAYS` | | as production | as needed |
| `BILLING_ENFORCED` | | `false` until billing is validated, then `true` to test enforcement | `false` until the owner approves ([billing.md](billing.md)) |
| `STRIPE_SECRET_KEY` | yes | a Stripe **test-mode** restricted key (`rk_test_…`) | unset until the owner approves payments |
| `STRIPE_WEBHOOK_SECRET` | yes | the test-mode endpoint's `whsec_…` | unset until then |
| `STRIPE_PORTAL_CONFIGURATIONS` | | the JSON `stripe-setup` prints (test mode) | – |
| `STRIPE_ALLOW_LIVE`, `STRIPE_AUTOMATIC_TAX` | | `false` | `false` until the owner approves live mode and tax |
| `BILLING_GRACE_DAYS`, `BILLING_TRIAL_DAYS`, `BILLING_ALLOW_PROMOTION_CODES` | | as production | defaults (7, 0, true) |
| `RAILWAY_GIT_COMMIT_SHA` / `GIT_COMMIT_SHA` | | set by Railway (Git deploys); GitHub Actions deploys write `app/BUILD_COMMIT` | – |

### Website (Vercel; `frontend/.env.local` locally)

| Name | Secret | Staging (Preview, branch `staging`) | Production |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | | staging's API | production's API |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | | staging's project (public) | production's (public) |
| `NEXT_PUBLIC_SITE_URL` | | `https://staging.hirvello.com` | `https://www.hirvello.com` |
| `NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET` | | project, `staging` | project, `production` |
| `NEXT_PUBLIC_SANITY_STUDIO_URL` | | the Studio's address | `https://studio.hirvello.com` |
| `SANITY_API_READ_TOKEN` | yes | a Viewer token | a Viewer token |
| `SANITY_REVALIDATE_SECRET` | yes | its own | its own |
| `HIRVELLO_NOINDEX` | | (Preview is never indexed) | unset |
| `HIRVELLO_LINKEDIN_URL`, `HIRVELLO_INSTAGRAM_URL` | | as production | the profiles |
| `NEXT_PUBLIC_USE_MOCK_API` | | unset | unset |
| `NEXT_PUBLIC_PAYMENTS_LIVE` | | unset (the pricing page says payments aren't on yet) | `true` only once payments are live |
| `NEXT_PUBLIC_COMMIT_SHA` | | set by GitHub Actions deploys (Vercel sets `VERCEL_GIT_COMMIT_SHA` itself) | – |

A `NEXT_PUBLIC_` value is built into the JavaScript anyone downloads. CI fails if a server secret's name gets that
prefix or a server secret's value reaches the bundle (`scripts/ci/check_env_exposure.py`).

### Marketing Studio (its Vercel project; `studio/.env` locally)

`SANITY_STUDIO_PROJECT_ID`, `SANITY_STUDIO_DATASET`, `SANITY_STUDIO_PREVIEW_ORIGIN`,
`SANITY_STUDIO_REQUIRE_SECOND_APPROVER`: all public. The Studio holds no token; editors sign in with their own Sanity
accounts. Production's previews on `https://www.hirvello.com`; a staging Studio uses the `staging` dataset and previews
on `https://staging.hirvello.com`. `SANITY_STUDIO_API_HOST` is for the e2e run only (a loopback address; anything else
is ignored).

## Branch protection

> Not applied yet: as of 2026-12-21 there is no ruleset or branch protection. Step 6 of the restore in
> [ci-cd-paused.md](ci-cd-paused.md#restoring-cicd-and-staging) applies it.

After the workflows have run once on a pull request (so GitHub knows the check's name), as a repository admin:

```bash
for branch in main staging; do
  gh api -X POST repos/subhash48/talent-bridge/rulesets --input - <<EOF
{
  "name": "protect-$branch",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/heads/$branch"], "exclude": [] } },
  "bypass_actors": [{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "pull_request" }],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": { "required_approving_review_count": 0, "dismiss_stale_reviews_on_push": true,
      "require_code_owner_review": false, "require_last_push_approval": false, "required_review_thread_resolution": false } },
    { "type": "required_status_checks", "parameters": { "strict_required_status_checks_policy": false,
      "required_status_checks": [{ "context": "Required Quality Gate" }] } }
  ]
}
EOF
done
```

`required_approving_review_count` is 0 while one person works on the repository (GitHub doesn't let you approve
your own pull request); raise it to 1 when a second engineer joins. Then create the environments:

```bash
gh api -X PUT repos/subhash48/talent-bridge/environments/staging \
  -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/subhash48/talent-bridge/environments/staging/deployment-branch-policies -f name=staging
gh api -X PUT repos/subhash48/talent-bridge/environments/production \
  -F "reviewers[][type]=User" -F "reviewers[][id]=$(gh api user --jq .id)" \
  -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/subhash48/talent-bridge/environments/production/deployment-branch-policies -f name=main
```

Also allow GitHub Actions to open pull requests (*Settings > Actions > General > Workflow permissions*), for the
hotfix sync. A pull request opened by Actions doesn't start workflows by itself: close and reopen it to run CI.
