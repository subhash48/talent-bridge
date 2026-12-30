# Handoff: video applications and the model router, on the Dec 24 website (2026-12-30)

The owner didn't want either of the two newer website designs: the dark home page with three.js glass cards
(`feat/video-application-evidence`, 2026-12-29) or the teal landing page across the public site
(`feat/landing-redesign`, 2026-12-29/30). They chose the website as it is in production (the laptop hero, the motion
system and the evidence demo, 2026-12-24) together with the features built on 2026-12-29: applying by describing your
experience, the recruiter's evidence review, the career profile and the model router.

**State.** Branch `feat/video-applications-classic-design`, 144 commits on `origin/main` (7f3e0a9, unchanged when
fetched on 2026-12-30). Local only: not pushed, merged or deployed. Migrations 031 and 032 have only run on local
throwaway databases. No AI provider was called, nothing was charged and no email was sent.

## How it was built

The 2026-12-29 branch had built the features on the Dec 24 website, then merged the redesign in (186f971). This branch
starts at the commit just before that merge (313e739). At that point the branch differs from `main` only in the
features: the application, recording, evidence, compare and career-profile screens, the `/admin/ai` page, the API and
the migrations. It contains no website, token or Studio change. On top of it are the later commits that don't depend
on the redesign:

| Taken (17, cherry-picked in their original order) | |
| --- | --- |
| Feature fixes | e467b56, 4b6d0fa, 7bc15c0, 645e925, ae167f3 (conflict resolved: its fix on the Dec 24 classes), c9adcdb |
| Tests and formatting | a6bab81, 6dc04fc (the 1440 px and 390 px application journeys), b68acfb (critical journeys) |
| Docs | 6ef5d97 (docs/video-applications.md), 2ea7f7d (environments), f641055 (README) |
| Dead-code removals | 6eef0f7, c2877a1, cb759af, 217d428, d80a946 |

Plus three accessibility fixes the redesign had made inside its restyle, each needed by these features and none
visible apart from a shade:

- 36ca2c4: the switch that turns these applications on for a job had an off track at 20% ink, under the 3:1 a control's
  state needs (WCAG 1.4.11). It is now stone.
- 9f091ee: the state colours a shade deeper (the redesign's values), because the evidence view's success chip read at
  4.42:1.
- 30f12e2: on a touch screen a button takes a 44 px tap area around itself without growing (the redesign's rule),
  because the application's main button measured 41.25 px on a phone.

The first full end-to-end run, before these last two, passed 1120 of 1123 checks. The three failures were exactly
these two problems.

## The blue palette (2026-12-30)

The owner then asked for this version in blue, from five light blues: #F0F8FF, #CAE9F5, #AFDCEB, #ADD8E6 and #86C5D8
(88d26d9, aac32ac, 8f8cbca, e0409fa). The layout and motion are unchanged.

| | Was (teal) | Now (blue) |
| --- | --- | --- |
| Home page (ice) / other website pages (mist) | #EAF4F7 / #E2F2F8 | #F0F8FF / #E3F2FA |
| Tinted frames (mist-deep), sky, sky-deep | #D3EAF3, #A7DCF4, #6CBFDC | #CAE9F5, #ADD8E6, #86C5D8 |
| Buttons, links, the headline's second line (brand) | #08636C (white on it 7.0:1) | #0B5D85 (7.2:1) |
| The one dark panel (brand-deep) | #0D363F | #0B3349 |
| The home page's header and hero (hero tone) | #477781 (5.0:1) | #44728C (5.2:1) |
| Night theme | teal-black, teals lifted | blue-black, blues lifted |

The palette's own blues are too pale for white text, so they are the pages, tints and highlights, and actions take a
deep blue of the same hue. Every contrast pair the site relies on was worked through for both themes before the change.
The Studio's Design & Branding defaults moved with the website's, so a saved document that leaves the colours empty
gets the blue.

**Still teal:**
- The laptop's screen in the hero (`hero-demo.webm`/`.mp4` and `hero-laptop.png`) was rendered from the product with
  the old colours. Re-rendering it is `media/hero-demo/README.md`'s recipe.
- Bobby's orb and eye glow are the character's own colours and were left alone.
- A Design & Branding document in the live dataset with the old teal set explicitly would keep the site teal.
  Clearing those fields fixes it.

| Left out | Why |
| --- | --- |
| `feat/website-redesign` (79 commits: tokens, grid, type scale, three.js hero, Studio sections, restyling) | The design the owner rejected. |
| 703448d, the restyle of the feature screens onto the redesign's tokens | Class changes only (checked). The screens keep the Dec 24 styling they were built with. |
| 8370b7d, 3a3bea3, 08adb7a, b97e13c, add5082: the walkthrough videos and their filming, test and docs | The redesign's home page sections, filmed from the redesigned screens. |
| 65f5c58, the glass cards' new pictures | Part of the three.js hero. |
| e6ba5f1, the 2026-12-29 handoff | Its screenshots and measurements are of the redesign. This file replaces it. |

**Compared with production** (`git diff origin/main HEAD`), the website, its tokens, the Marketing Studio, the public
files and the frontend's packages are identical, apart from one unused constant (`HOME_LINK` in
`frontend/components/site/nav.ts`). The rejected branches are unchanged: `feat/video-application-evidence`,
`feat/website-redesign`, `feat/ai-model-router` and `feat/landing-redesign`.

One open item from the 2026-12-29 handoff no longer applies: the Studio's workflow, walkthrough and hero sections that
advertised the feature while it is off came with the redesign. On this branch the website doesn't mention it.

## The features

Unchanged from the 2026-12-29 work. The reference documents are on this branch:
[video-applications.md](../video-applications.md) (the feature, its switches, privacy, retention, going live and
rollback) and [ai-router.md](../ai-router.md) (the router, providers, keys and the live-test checklist).

- `VIDEO_APPLICATIONS_ENABLED` is off by default. While it is off, no route offers the feature, the candidate routes
  answer 404, and every job shows the résumé form as in production.
- `031_ai_model_router.sql` (four tables) and `032_guided_applications.sql` (seven tables, plus nullable or defaulted
  columns on `jobs` and `applications`) are additive, with row-level security on every new table.

## Checks that ran

All run on 2026-12-30 from this branch, in the `origin/main` forms of docs/ci-cd-paused.md:

| Check | Result |
| --- | --- |
| Workflow rules, environment-variable exposure, migration rules (`--base origin/main`), ruff on scripts, loadtest and e2e | pass; "32 migrations checked (2 new since origin/main)" |
| Frontend: lint, unit tests, canary build, typecheck, bundle scan | pass; 210/210 unit tests. Run before and after the blue |
| Backend: ruff, pytest on SQLite | pass; 1428 passed, 23 skipped (the Postgres-only tests, covered below) |
| Studio: typecheck, validate, unit tests, build, bundle scan | pass; 61/61, no validation warnings (after the blue) |
| Database validation (`db_validate.py --base origin/main --released origin/main`) on a throwaway PostgreSQL 16 | pass: fresh, upgrade from `main` with data in place, integrity |
| Integration (`scripts/check.sh integration`): the security suite and the migration, identity and concurrency tests on PostgreSQL | pass; 590 passed |
| npm audit gate (frontend, studio, e2e) | pass; lockfiles identical to `main`, with the same three review-level advisories |
| Full end-to-end regression (`e2e/run.sh`, every journey) | first run, before the last two fixes: 1120/1123. Final run, after the blue: 1122/1123; the one failure was a check pinned to the old dark page colour, updated in fe34cb7, and the `website` journey then passed 179/179 |

Not run: actionlint, gitleaks, pip-audit, the Docker build and k6 (not installed here). CodeQL and Trivy have no local
step. Only the final state was tested, not each commit alone.

## Your decisions

Nothing below has been done. Each needs your go-ahead:

1. Pushing to `main`. While CI/CD is paused, that is a production deploy (Vercel and Railway).
2. Applying 031 and 032 to production. Both are safe before the code, and nothing reads them until the switch is on.
3. Provider keys, which go only in `backend/.env` locally and in Railway's sealed variables.
4. Turning on `VIDEO_APPLICATIONS_ENABLED`, in the order given in video-applications.md's "Going live".

## Risks carried over

- `googleAuth`'s end-to-end journey failed once on 2026-12-29: cookies were cleared while a page was still live. The
  suggested fix is `about:blank` before clearing cookies. It has not been applied.
- `frontend/components/ui/Button.tsx` sets `disabled` while `loading`, so a busy button loses keyboard focus. This is
  as it is on `main`.
- When a hosted model fails, existing AI features can still answer from the offline rules (`metering.attempt()`), as
  on `main`.
- The fixture provider, local recording storage, test quality figures and stand-in addresses are refused when
  `ENVIRONMENT=production` or when Railway's environment is named `production`. When last checked, the Railway
  service's `ENVIRONMENT` was not `production`, so until it is set this rests on Railway's name.
