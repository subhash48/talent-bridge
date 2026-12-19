# Repository layout

What lives where, what is kept out of Git and why, and what to watch when merging the open branches. Audited December
2026, when the Marketing Studio was added.

## Layout

| Folder | What | Deployed by |
| --- | --- | --- |
| `frontend/` | Next.js 16 app: the website, the blog, sign-in, the job and gig boards, the recruiter workspace, Simple Hire, the candidate portal. `app/` routes, `components/`, `hooks/`, `lib/` (`lib/cms/` reads the Marketing Studio), `services/` (every API call), `public/`, `tests/` (`npm test`), `types/` | Vercel (Git integration, root `frontend`) |
| `backend/` | FastAPI service: `app/` (`api/`, `core/`, `db/`, `models/`, `services/`, ...), `tests/` (pytest), `Dockerfile`, `pyproject.toml`, `requirements.txt` | Railway (Git integration, `backend/Dockerfile`) |
| `studio/` | The Marketing Studio (Sanity): `schemas/`, `components/`, `configuration/`, `tests/`, `static/` (its favicon), `sanity.config.ts`, `vercel.json` ([marketing-studio.md](marketing-studio.md)) | Its own Vercel project, root `studio` (not set up yet) |
| `supabase/` | `migrations/` (`001`–`028`, applied in order, never edited once applied) and `seed.sql` | By hand or the Supabase CLI |
| `e2e/` | The end-to-end journeys in a real browser, with stand-ins for Supabase Auth and Sanity ([e2e/README.md](../e2e/README.md)) | Run locally |
| `docs/` | `ARCHITECTURE.md`, `platform-v2.md`, `marketing-studio.md`, this file | |
| root | `README.md`, `docker-compose.yml` (the backend in Docker), `package.json` (the Supabase CLI) | |

This already matched the intended structure (`frontend/`, `backend/`, `studio/`, `supabase/migrations`, `e2e`, `docs`), so
nothing was moved: moving working code for tidiness would only have broken imports, the Vercel and Railway root
directories, and the open branches. The Studio was added as a new top-level folder with its own `package.json`, so the
website and the Studio install, build and deploy independently.

## Kept out of Git

Already ignored before this audit: `node_modules/`, `.next/`, Python caches and virtualenvs, local SQLite files, every
`.env*` except `.env.example`, `e2e/shots/`, Supabase CLI state, coverage and logs.

Added:

| Path | What it is | Why it's ignored |
| --- | --- | --- |
| `studio/dist/`, `studio/.sanity/` | The Studio's build and Sanity CLI cache | Generated |
| `brag-output/` (about 225 MB) | An earlier render of the launch video (October 5), superseded | Generated media, far too large for Git |
| `brag-output-*/` (about 33 MB) | The current launch-video project and renders | Generated media |
| `frames/` (about 85 MB) | PNG frames exported from a GIF tool | Generated media |

They stay where they are on disk: nothing was deleted or moved. If the launch video should be kept, store the final MP4
in a shared drive rather than in the repository.

`candidate-dino/` (a small game package, about 16 KB) is untracked and deliberately **not** ignored: it is source, not
output, and may be committed or moved by its owner.

## Branch workflow

| Branch | Role | What a push does |
| --- | --- | --- |
| `main` | Production | Vercel deploys the website to production; Railway redeploys the backend |
| `staging` | Integration: changes meet here and are tested together before production | A Vercel preview build only |
| `feature/<name>` | One piece of work, branched from `staging` | A Vercel preview build only |

Work moves one way: a feature branch opens a pull request into `staging`; once `staging` has been checked, `staging`
opens a pull request into `main`. Nobody pushes to `main` directly, and nothing is force-pushed to `main` or `staging`.
Vercel previews still use the production environment values until staging services exist, so a preview talks to the
live Supabase project and API: test on a preview as carefully as on the live site.

## Branches to merge carefully

At the time of the audit, these branches were ahead of `main` and touch files the Marketing Studio work also changes:

- **`feature/frontend-redesign`** (PR #1, into `staging`): changes the homepage sections (`Hero`, `HowItWorks`,
  `Audiences`, `ProductGlimpse`, `ClosingCta`), `SitePage`, `app/page.tsx`, `app/layout.tsx`, `.env.example` and
  `e2e/journeys.mjs`, and **adds its own `app/robots.ts` and `app/sitemap.ts`** (with `lib/site.ts`, `/business` and
  `/gigs`). When both land, keep the CMS versions of `robots.ts` and `sitemap.ts` (`lib/cms/sitemap.ts`) and add the
  redesign's new public pages (`/business`, `/gigs`) to `PUBLIC_PAGES`. In each section, keep the redesign's markup and
  read the text through the `*_DEFAULTS` + `content` prop pattern.
- **`feat/three-sign-ins`**: touches `pricing/page.tsx`, `RecruitersSection`, `SmallBusinessSection` and
  `e2e/journeys.mjs`.
- **`feature/ci-cd`** (not pushed): adds `.github/workflows/` and `scripts/ci/check_env_exposure.py`, and changes
  `frontend/package.json`. When it lands, add `SANITY_API_READ_TOKEN` and `SANITY_REVALIDATE_SECRET` to the script's
  `SERVER_SECRETS` (so CI's canary build proves they never reach the browser), and add Studio jobs (`npm ci`,
  `npm run typecheck`, `npm run validate`, `npm test`, `npm run build` in `studio/`).

`main` has no GitHub Actions workflows; Vercel and Railway deploy from their own Git integrations.
