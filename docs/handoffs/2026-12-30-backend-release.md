# Handoff: video applications, the AI router and a blue Bobby, onto the live site (2026-12-30)

The owner asked for three things after the skyline hero went live (`fa47836`): Bobby in the site's colours, all the
backend work pushed to main in about 100 commits with descriptions, and the earlier frontend designs deleted.

## What this release adds

- **Applying by describing your experience** ([video-applications.md](../video-applications.md)): a short video,
  voice or written answer read into work examples; evidence review for the hiring team (support in words, never a
  score); the candidate's career profile. **Off in production** until `VIDEO_APPLICATIONS_ENABLED=true`, which needs
  the owner's go-live steps in that document.
- **The AI model router** ([ai-router.md](../ai-router.md)): every AI feature goes through one service with budgets,
  bounded retries and a ledger. With `AI_PROVIDER=groq` and no other keys, the existing features use Groq as before.
  Platform admins get `/admin/ai`.
- **Bobby in royal blue**: the orb pictures' hue turned onto #0F4BA3; eyes, shadows and the share picture match.
- **Two leftover files from earlier designs removed**: the Nov 2 team photo and the Encord-era sign-in video.

## The commits

`fa47836..` this note: 100 commits. The first 96 are the 135 commits of the feature branch, replayed onto the live
site, with each small fix joined to its own test and the five dead-code removals joined into one. Every joined commit's
description keeps all of its parts. The code is identical to the branch that was tested.

## Order of release (needs the owner's approval)

1. Back up the production database (read-only export of `public` and the migration ledger).
2. `scripts/db/migrate.py apply` on production: 031 (4 tables), then 032 (7 tables; `jobs.guided_applications`
   with default false; `applications.shortlisted_at`, `shortlisted_by` and `withdrawn_at`, empty). Additive only; every
   new table has row-level security. Dry run first.
3. Only then push to `main`. The backend maps 032's columns on `jobs` and `applications`, and the router writes to
   031's tables, so this code on a database without them would break the job board and every AI feature.

## Checks that ran on this tree (`docs/ci-cd-paused.md`)

- Configuration: workflows check, env exposure check, `migrate.py lint --base origin/main`, ruff check and format on
  scripts, loadtest and e2e: passed.
- Website: lint, unit tests, build with server secrets set to canaries, typecheck, bundle exposure check: passed.
- Studio: typecheck, validate, tests, build, bundle exposure check: passed.
- Backend: ruff on app and tests, full suite (1428 passed, 23 skipped): passed.
- Database: `db_validate.py --base origin/main --released origin/main` (fresh database, then main's migrations with
  demo data and 031/032 on top, integrity): passed. `npm run test:integration` on Postgres: 590 passed.
- End to end, the critical journeys (including both application journeys and the router): 993/993.
- npm audit gate for frontend, studio and e2e: passed. **pip audit: fails on pypdf 6.21.4 (CVE-2026-150312, fixed in
  7.2.0).** This release does not change `backend/requirements.txt`; the finding is already on main and is left for
  its own change (a major version of the résumé reader).
- Not run: gitleaks, actionlint, the Docker image build, and the Firefox and WebKit regression.

## Earlier designs

The rejected design branches were deleted locally: `feat/landing-redesign` (teal landing),
`feat/website-redesign` and `feat/video-application-evidence` (the 3D glass hero), and
`feat/video-applications-classic-design` (the light-blue Dec 24 site, whose features are this release). Each is kept
as a local tag `archive/<name>` in case anything is needed from it; none was ever pushed.
