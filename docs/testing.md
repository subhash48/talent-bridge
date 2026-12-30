# Testing

What is tested, how to run it, and what a person checks before a release. CI runs the same commands
([CI-CD.md](CI-CD.md)). While CI/CD is paused, they are the gate before every push to `main`
([ci-cd-paused.md](ci-cd-paused.md#local-checks-before-every-push)); `npm run lint` and `npm run test:db` compare
migrations against `origin/staging`, so use the `origin/main` forms listed there while staging is dormant.

## Commands

From the repository root, with the backend's requirements in the Python that `PYTHON` names (default `python`) and
`npm ci` done in `frontend/`, `studio/` and `e2e/`:

| Command | Runs | Needs |
| --- | --- | --- |
| `npm run lint` | ESLint, ruff, workflow and migration rules, env exposure (actionlint if installed) | – |
| `npm run typecheck` | TypeScript in the website and the Studio | – |
| `npm run test:unit` | website and Studio unit tests; every backend test on SQLite | – |
| `npm run test:integration` | the backend security suite and database tests on Postgres | Postgres |
| `npm run test:db` | migrations: fresh database, upgrade from `staging` with its seed, integrity | Postgres |
| `npm run test:security` | dependency audits, secret scan (gitleaks if installed), env exposure | pip-audit |
| `npm run build` | website (with the bundle check), Studio, API image (with Docker) | – |
| `npm run test:e2e` | the critical journeys on a throwaway stack | Postgres, Chrome |
| `npm run test:regression` | every journey, then Firefox and WebKit | Postgres, Chrome, `npx playwright-core install firefox webkit` in `e2e/` |
| `npm run test:load` | 100 concurrent users against a throwaway stack (`LEVELS=10,50` to change) | Postgres, k6 |
| `npm run test:smoke -- <web> <api> [staging\|production]` | read-only checks of a deployed environment | – |
| `npm run check` | everything above except regression, load and smoke | Postgres, Chrome |

*Postgres* is a local server you can throw databases away on, in `E2E_ADMIN_URL` (default
`postgresql://postgres@127.0.0.1:5432/postgres`); `docker run -d -p 5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust
postgres:17` is enough. The harnesses refuse any non-local host, so a test can never wipe a real database.

Single suites:

```bash
cd backend && python -m pytest tests/test_workspaces.py -q             # one backend file (SQLite)
cd backend && TALENT_BRIDGE_TEST_POSTGRES_URL=postgresql://postgres@127.0.0.1:5432/postgres python -m pytest -q
cd frontend && npm test                                                 # website unit tests
E2E_ADMIN_URL=postgresql://postgres@127.0.0.1:5432/postgres bash e2e/run.sh sam alex   # chosen journeys
python scripts/ci/live_checks.py --tier staging --web https://staging.hirvello.com --api https://<staging api>
```

## What each level covers

| Level | Where | Covers |
| --- | --- | --- |
| Unit and API | `backend/tests` (about 60 files), `frontend/tests`, `studio/tests` | every API route's behaviour, roles and refusals, services, AI on the mock provider, website helpers, Studio schemas |
| Security suite | `backend/tests/SECURITY_SUITE.txt` | sign-in (Supabase JWTs, Google identity), sign-up, roles and escalation, tenant isolation between workspaces, candidates' own data only, audit trail, screening fairness, uploads, rate limits, what public routes expose, guided applications (drafts, recordings and who may open one, retention, evidence), the model router's budgets and its admin page |
| Row-level security | `backend/tests/test_rls.py` | every table has RLS; Supabase's `anon` and `authenticated` roles read, change and insert nothing; no unexpected policies, views or functions |
| Database | `scripts/ci/db_validate.py`, `test_migrations.py` | every migration from empty, the upgrade path from the released schema with data, integrity |
| End to end | `e2e/` ([README](../e2e/README.md)) | the journeys in a real browser on the whole stack: sign-up, sign-in and reset, applying, both workspaces, Simple Hire, the job board, Copilot, screening, gigs, access control (requests across accounts and workspaces that must be refused), accessibility (axe), the Marketing Studio's publishing |
| Cross-browser | `e2e/browsers.mjs` | public pages at phone, tablet and desktop widths, a sign-in and the phone menu, in Firefox and WebKit (Safari's engine) |
| AI | `test_ai.py`, `test_structured_ai.py`, `test_copilot.py`, `test_assistant*.py`, `test_screening.py` | deterministic: the mock provider, malformed answers, fallbacks to rules, limits. Live: one request on staging (`live_checks.py --live-ai`, nightly when `LIVE_AI_ENABLED`) |
| Live | `scripts/ci/live_checks.py` | a deployed environment: pages, headers, robots, the API's refusals, RLS through Supabase's public API, Sanity drafts; on staging, real sign-ins per role |
| Load | `loadtest/` | k6 at chosen levels of concurrent users ([CI-CD.md](CI-CD.md#load-testing)) |

Tests prove the cases they check, not that Hirvello is free of bugs. Known gaps worth closing next: rate limits on
signed-in applying, Copilot, invitation lookups and gigs aren't tested; DOCX extraction has no size cap against a
zip bomb, and there is no global request-body limit; the tenant-isolation sweep doesn't cover `/admin`,
`/integrations`, `/gigs`, `/careers` and `/demo`; the journeys don't listen for console errors; axe runs at desktop
width only.

## Test accounts

**Throwaway stack (CI, `e2e/run.sh`)**: the demo seed's people, signed in through the stand-in auth server with the
password `Demo-pass-2026`, which exists only there: Alex Chen (`alex.chen@encord.example`, full workspace), Sam
(`sam@samscafe.example`, Simple Hire), Sophia Martinez and Rosa Navarro (candidates). Journeys create more as they
go (`…@hirvello.test`), and the database is dropped at the next run.

**Staging**: synthetic accounts only, never a real person's address, created in staging's Supabase and linked with
`python -m app.db.accounts link <email>` against staging's database:

| Variable | Account |
| --- | --- |
| `LIVE_CANDIDATE_EMAIL` | a candidate with one résumé (the live AI check needs it) |
| `LIVE_RECRUITER_EMAIL` | a recruiter in a full workspace |
| `LIVE_BUSINESS_EMAIL` | the owner of a Simple Hire workspace |
| `LIVE_UNLINKED_EMAIL` | a Supabase account Hirvello hasn't set up (must be refused) |

One password (`LIVE_TEST_PASSWORD`, an environment secret). Use addresses on a domain you control, e.g.
`qa+candidate@hirvello.com`. Load-test accounts are separate (`LOADTEST_*`).

**Production**: no test accounts. The smoke tests sign nobody in and write nothing.

## Fixtures and stand-ins

- `e2e/fake-auth.mjs`: Supabase Auth's endpoints the app uses; signs real JWTs; emails go to an outbox the journeys
  read.
- `e2e/fake-sanity.mjs`: a content lake answering GROQ with groq-js, drafts and tokens handled like Sanity's API.
- `backend/tests/fixtures/ashby/`: Ashby webhook payloads.
- The AI provider `mock`: fixed, rule-based answers; the backend tests also feed it malformed answers.

## Manual QA checklist

On staging, before opening the release pull request. Tick what the change touches; do all of it for a large release.
While CI/CD is paused: on the local stack before pushing to `main`, then look (only look) at production afterwards.

**Website**
- [ ] Home, Product, For recruiters, For small businesses, For candidates, Jobs, About, Contact, Privacy, Terms load
      at phone, tablet and desktop widths, with no overlapping or cut-off text
- [ ] The header menu and the phone menu open and every link goes somewhere real
- [ ] *Book a demo* opens the booking page in a new tab
- [ ] The contact form sends (staging's test inbox) and shows its confirmation
- [ ] A blog post and a page edited in the Studio's staging dataset appear after publishing

**Sign-in and accounts**
- [ ] Candidate sign-up with email: verification email, password rules, landing in the portal
- [ ] Sign-in with Google (staging's OAuth client), sign-out, password reset
- [ ] A recruiter invitation link: accept, land in the workspace; a used or expired link is refused
- [ ] An account Hirvello hasn't set up isn't let into any workspace

**Candidates**
- [ ] Search the job board, filter, open a job, apply with a résumé; the application appears in the portal
- [ ] Messages from the employer appear; the candidate can reply only where allowed
- [ ] Career Copilot answers on a job (the real AI provider on staging)

**Employers**
- [ ] Recruiter workspace: pipeline, moving a stage, a message draft approved and delivered to the portal
- [ ] Simple Hire: describe a job, post it, see applicants with reasons, invite to interview
- [ ] Nothing from one workspace is visible from another

**Release hygiene**
- [ ] `/healthz` and the API's `/health` name the release's commit
- [ ] No console errors on the pages above
- [ ] The release notes list any migration, and whether it is reversible
