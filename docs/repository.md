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
| `media/` | Sources of the website's made media: `hero-demo/` renders the home page hero's product demo and the picture of its first frame ([media/hero-demo/README.md](../media/hero-demo/README.md)); its renders (`out/`) and `node_modules/` stay out of Git | Not deployed: the outputs are copied into `frontend/public/` |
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

> **Paused since 2026-12-21** ([ci-cd-paused.md](ci-cd-paused.md)): `main` is the only active branch and `staging`
> is dormant. Work is done locally, checked locally and pushed to `main`; the flow below resumes when CI/CD is
> restored.

| Branch | Role | What a push does |
| --- | --- | --- |
| `main` | Production | `production.yml`: release validation, CI, deploy, smoke tests |
| `staging` | Integration and QA | `staging.yml`: CI, full regression, staging deploy and live checks |
| `feat/<name>`, `fix/<name>` | One change, branched from `staging` | nothing until its pull request (CI) |
| `hotfix/<name>` | An urgent production fix, branched from `main` | nothing until its pull request into `main` |

Work moves one way: a feature branch opens a pull request into `staging`; a release is a pull request from `staging`
into `main`, which needs staging's validation. Nobody pushes to `main` or `staging` directly, and nothing is
force-pushed to them. [CI-CD.md](CI-CD.md) has the whole pipeline. Until staging has its own services
([environments.md](environments.md#setting-up-staging)), Vercel previews use the production environment values, so a
preview talks to the live Supabase project and API: test on a preview as carefully as on the live site.

## Branches to merge carefully

At the time of the audit, these branches were ahead of `main` and touch files the Marketing Studio work also changes:

- **`feature/frontend-redesign`** (PR #1, merged into `staging`, then `main` merged into `staging` for PR #3): done as
  planned. `robots.ts` and `sitemap.ts` are the CMS versions, with `/business` and `/gigs` in `PUBLIC_PAGES`; the
  home sections keep the redesign's markup and read their words through a `content` prop. The Studio's Home page
  writes Hirvello Personal (`/`) and Business HQ's The product and Who it's for; `lib/site.ts` takes the site's
  address from `lib/cms/config.ts`.
- **`feat/three-sign-ins`**: touches `pricing/page.tsx`, `RecruitersSection`, `SmallBusinessSection` and
  `e2e/journeys.mjs`.
- **`feature/ci-cd`** (not pushed): an earlier CI branch. `feat/ci-cd-pipeline` replaces it (the Sanity secrets are in
  `SERVER_ONLY_NAMES`, and the Studio has its own CI job); it can be deleted once that merges.
