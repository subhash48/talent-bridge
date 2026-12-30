# Hirvello

Hirvello makes sure candidates never get forgotten during hiring. It catches communication gaps (a stage change nobody mentioned, a question with no reply, an interview with no follow-up), helps recruiters send personalized updates (AI drafts, the recruiter edits and approves), and gives every candidate a clear next step and interview preparation in their own portal.

**Status:** four products on one account system and one backend:

- **Candidates** find roles from recruiters and small businesses on the job board (`/jobs`), apply signed in (email and password, or Google) or without an account (then create a password from the confirmation email), and follow every application in the candidate portal. On every job the **Career Copilot** shows what their résumé says against it and helps them prepare.
- **Recruiting teams** work in the full workspace, from **Today**: who needs an update, with a draft ready to review. **Screening** reads each applicant's own material against the job's approved criteria, quoting the passages; people decide.
- **Small businesses** use **Simple Hire**: one big "What would you like to do?" button, plain words, and the same assistant underneath ("Post a kitchen job for Friday and Saturday evenings, $18 an hour").
- **Anyone** with a candidate account can ask for help from other people, or offer theirs, on **Hirvello Gigs** (`/gigs`).

Each employer is its own workspace, and none sees another's applicants. Every message an employer approves reaches the candidate's portal, and their inbox when email (Resend) is configured.

## Repository

- `frontend/` — Next.js app: the public website (`/`, `/for-recruiters`, `/for-small-businesses`, `/for-candidates`, `/about`, `/contact`, `/start`, `/privacy`, `/terms`), sign-in and sign-up (`/start`, `/login`, `/signup`, `/signup/business`, `/onboarding/workspace`, `/onboarding/recruiter`, `/invite/[token]`, `/account`), Hirvello's admin portal (`/admin`), the gig board (`/gigs`), the public job board (`/jobs`, each role at `/jobs/[id]`, applying at `/jobs/[id]/apply`; old `/careers` links redirect there), the full recruiter workspace (`/recruiter`), Simple Hire (`/hire`) and the candidate portal (`/candidate`).
- `backend/` — FastAPI service under `/api/v1`: accounts and workspaces, jobs, candidates, applications, interviews, messages, communication (SLA rules, drafts, delivery, analytics), the assistants, the careers site, the website's contact form and an optional Ashby integration.
- `supabase/` — Postgres migrations (`001`–`029`) and the demo seed (`seed.sql`, generated from `backend/app/db/seed_data.py`).
- `studio/` — the Marketing Studio (Sanity), where the marketing team builds and edits the website and the blog, and publishes without a deploy ([docs/marketing-studio.md](docs/marketing-studio.md)).
- `e2e/` — the journeys end to end in a real browser ([e2e/README.md](e2e/README.md)).
- `scripts/` — the checks (`scripts/check.sh`, `npm run …` at the root), CI helpers (`scripts/ci/`) and the migration runner (`scripts/db/migrate.py`); `loadtest/` — the k6 load test.
- `.github/` — the CI/CD workflows ([docs/CI-CD.md](docs/CI-CD.md)), paused since 2026-12-21
  ([docs/ci-cd-paused.md](docs/ci-cd-paused.md)).
- `docs/` — the architecture, the Marketing Studio, the repository layout ([docs/repository.md](docs/repository.md)), CI/CD ([docs/CI-CD.md](docs/CI-CD.md)), environments and every variable ([docs/environments.md](docs/environments.md)), testing and the QA checklist ([docs/testing.md](docs/testing.md)), the runbook ([docs/runbook.md](docs/runbook.md)), applying by describing your experience ([docs/video-applications.md](docs/video-applications.md)), the model router and its providers ([docs/ai-router.md](docs/ai-router.md)) and the design system ([docs/design-system.md](docs/design-system.md)). [CLAUDE.md](CLAUDE.md) has the standing rules for changing the repository.

## Quickstart

**Backend** (http://localhost:8000, API docs at http://localhost:8000/docs, health check at `/health`)

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

With no `DATABASE_URL`, the API uses a local SQLite file (`backend/talent_bridge.db`) and loads the demo pipeline on first start, so nothing else is needed. Checks: `python -m pytest` and `ruff check app tests`. Or run it in Docker from the repository root: `docker compose up backend`.

**Frontend** (http://localhost:3000)

```bash
cd frontend && npm install && npm run dev
```

Signed out, `/` is the homepage; signed in, it opens your own workspace by role. **Recruiters** land on `/recruiter/today` (who needs an update), with `/recruiter/candidates` (the pipeline, with a Communication column), `/recruiter/jobs` (create, close and reopen jobs), `/recruiter/interviews` (with reminders to confirm), `/recruiter/messages`, `/recruiter/analytics` (communication analytics), `/recruiter/ai` (the assistant) and `/recruiter/settings` (communication rules, email delivery, what candidates see). **Candidates** find roles at `/jobs`, apply signed in or not, and follow them at `/candidate`, whose home answers where they are, what happens next, whether they need to do anything and how to prepare; `/candidate/prep` has interview preparation and a mock interview.

Every data call goes through `frontend/services/*` to `NEXT_PUBLIC_API_URL` (default `http://localhost:8000/api/v1`). For UI work without the backend, set `NEXT_PUBLIC_USE_MOCK_API=true` to use seeded in-browser data (recruiter workspace only, with no sign-in; the candidate portal and the careers site always use the API). Checks: `npm run lint`, `npm run typecheck`, `npm run build`.

**Supabase**

1. Apply `supabase/migrations/001`–`032` in order (`supabase db push --db-url "$DATABASE_URL"`, the SQL editor, or `supabase db reset` locally with the [Supabase CLI](https://supabase.com/docs/guides/local-development)). Never edit a migration that has been applied; add the next number instead. `015` (communication) and `016` (careers résumés) only add tables; `017` adds employers; `018` adds `applications.candidate_messaging_enabled` (off by default, and on where the candidate had already written). The backend reads each new column, so apply a migration before deploying the code that needs it:
   - `019` makes each company a workspace: `companies.workspace_mode` (`full` or `simple`), `users.company_id` (the staff who exist today get the oldest company, the one `017` gave the jobs; candidates never have one) and per-workspace SLA rules (`communication_rules.company_id`).
   - `020` adds a small business's job facts (`jobs.pay`, `shift`, `work_days`, `openings`) and what each application says (`applications.phone`, `linkedin_url`, `availability`, `experience_note`); the phone number already on each person becomes their existing applications' own.
   - `021` adds `contact_requests`, for the website's contact form.
   - `022` adds the job board's columns to `jobs`: `posted_by` (`recruiter` or `small_business`, taken from the employer's workspace when the job is posted and never changed afterwards; existing jobs get their company's), `work_arrangement` (`onsite`, `hybrid`, `remote`; existing jobs are read from their location text), `salary_min`/`salary_max`/`salary_currency`/`salary_period`, `visibility` (`public` or `private`), `published_at` (the first time it opened; existing open and closed jobs get their creation time) and `expires_at` (when it leaves the board). A trigger fills `posted_by` and `published_at` for a backend still on the previous release, so apply `022` first, then deploy.
   - `023` adds `audit_events` and `ai_generations`; `024` `job_sources` and `external_jobs`; `025` the candidate's own career records (saved jobs, alerts, drafts, projects, tracker) and `candidate_resumes.purpose`, with every existing résumé marked as sent with its application; `026` the screening tables with `jobs.blind_review`, `applications.assigned_to` and `review_flag`; `027` the gig tables; `028` `applications.phone_consented_at`. They add tables, and columns that are nullable or have a default, so the previous release keeps working on a database that has them: apply `023`–`028`, then deploy.
   - `029` adds invitation-only onboarding: `companies.status` (every existing workspace stays `active`), `companies.verified_at` (existing companies count as verified), `companies.members_can_invite`, `users.is_platform_admin` and `workspace_invitations`. Columns only, with defaults, and a new table: apply it, then deploy. See [docs/access-and-onboarding.md](docs/access-and-onboarding.md).
   - `031` adds the model router's ledger: `ai_budget_periods`, `ai_reservations`, `ai_provider_status` and `ai_model_evaluations`, with row-level security, and changes no existing table ([docs/ai-router.md](docs/ai-router.md)).
   - `032` adds applications described in the candidate's own words: `jobs.guided_applications` (default off), `applications.shortlisted_at`, `shortlisted_by` and `withdrawn_at` (empty), and seven new tables with row-level security (drafts, recordings, career profiles, frozen submissions, evidence per criterion, verifications and requests to open a recording). Nothing is offered until `VIDEO_APPLICATIONS_ENABLED` is on ([docs/video-applications.md](docs/video-applications.md)).

   Each one's backfill leaves `updated_at` as it was, and `e2e/make_db.py` applies them all to an empty database on every end-to-end run.
2. Set `DATABASE_URL` in `backend/.env` to the project's connection string (direct or pooler), replacing `[YOUR-PASSWORD]` including the brackets.
3. Load the demo data: `python -m app.db.seed` (or `--reset` to replace existing data). The API also loads it into an empty database on startup while `SEED_DEMO_DATA=true`. A database seeded before newer demo data was added gets just the rows it's missing with `--add-missing`, which never changes or deletes what's there.

Row-level security is on with no policies: the browser only talks to the API, which connects as the database owner.

## Sign-in

Supabase Auth (email and password, Google, or a one-time link by email) proves who someone is; the API decides what they may do. The frontend sends the session's access token as `Authorization: Bearer` on every API call (`frontend/services/api.ts`), and the API verifies it against the project's public signing keys (signature, issuer, audience, expiry) before loading the `users` row it's linked to (`users.auth_user_id`). **The role on that row is the only source of access**: nothing the browser sends, and nothing in the token's metadata, can change it.

- **Recruiters and admins** hire for one company, their workspace (`users.company_id`), and use the staff endpoints for it only: `/recruiter` in a full workspace, `/hire` in Simple Hire, and only while Hirvello has the workspace **active**. A small business can create its own Simple Hire workspace and become its admin (below); **recruiting workspaces are set up by Hirvello after a demo and joined only by invitation** ([docs/access-and-onboarding.md](docs/access-and-onboarding.md)).
- **Platform admins** (`users.is_platform_admin`, granted with `python -m app.db.platform grant`) open `/admin`: organizations, approval, invitations and the audit trail.
- **Candidates** use `/candidate` and `/api/v1/candidate/*` only, always scoped to their own record (`candidates.user_id`); the API never takes a candidate id from the browser.
- No token or an invalid one is `401`; a valid token without a linked account, or with the wrong role, is `403`. `users.disabled_at` revokes access immediately.

Pages: `/start` (the header's **My Hirvello** when signed out) shows the three ways in (candidate, small business, recruiting team); `/login` is the one sign-in page (`?as=candidate|business|recruiter` changes only its words; the old `/signin` redirects there); `/account` sends a signed-in person to their place, lets someone with more than one choose, and explains a workspace that's waiting for approval or closed; `/onboarding/recruiter` is where the recruiter sign-in sends anyone without a workspace (Book a demo); `/invite/<token>` accepts an invitation; `/signup` (candidates), `/signup/business` and `/onboarding/workspace` (small businesses; the old `/signup/employer` redirects), `/forgot-password`, `/reset-password`, `/auth/confirm`, where Supabase's confirmation and reset emails land, `/auth/callback`, where portal invitations and activation links land, and `/auth/continue`, where a Google sign-in lands to open the right place, and `/welcome`, where an applicant creates their Hirvello password (or skips it: "Email me a sign-in link" on the business and recruiter sign-in, and the sign-in link emailed after applying, always work). Every page says **Sign in** for an existing account and **Create account** for a new one. A `next` path survives sign-in, account creation, email verification and Google, so a candidate who clicked Apply now comes back to that job's application. Passwords only ever go to Supabase Auth: the API never receives or stores one.

**Configure** (values from Project Settings > API):

- `backend/.env`: `SUPABASE_URL=https://<project-ref>.supabase.co`. No secret key is needed.
- `frontend/.env.local`: `NEXT_PUBLIC_SUPABASE_URL` (the same URL) and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). Never put a secret or service role key in a `NEXT_PUBLIC_` variable.
- In the dashboard, under Authentication > URL Configuration, set the Site URL to `http://localhost:3000` and add `http://localhost:3000/**` to the Redirect URLs, so confirmation and reset links can return to `/auth/confirm` and invitations to `/auth/callback`. Keep **Confirm email** on (the default). In production, set the Site URL to `https://hirvello.com` and add `https://hirvello.com/**` (and `https://www.hirvello.com/**` if that host serves the site, plus a Vercel preview domain if you sign in there).

**Google sign-in.** "Continue with Google" is on the candidate and employer sign-in and account pages. It uses Supabase's Google provider with PKCE: the browser goes to Google through Supabase, comes back to `/auth/confirm` (which turns the code into the session cookie), then `/auth/continue` asks the API who this is and opens their portal, the job they were applying to, `/signup/complete` for a new candidate (the name comes from Google) or, from the employer pages, the workspace setup. Signing in on an employer page never grants employer access by itself: only an existing staff account, or a workspace created on purpose at `/onboarding/workspace`, does. A Google account with the same email as an existing Hirvello account is the same account (Supabase links verified identities), so nobody gets a duplicate. The API counts a Google sign-in's email as verified only when Google says so (`auth.identities`, provider `google`, `email_verified`). Setup:

1. Google Cloud console > Google Auth Platform: Branding (app name Hirvello, support email, `hirvello.com` as an authorised domain, links to `/privacy` and `/terms`), Audience (while it's in Testing, only the listed test users can sign in; publish the app for everyone), and Data Access with the `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile` scopes.
2. Clients > Create client > Web application. Authorised JavaScript origins: `https://hirvello.com` (and `http://localhost:3000` for development). Authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback` (shown on Supabase's Google provider page).
3. Supabase > Authentication > Sign In / Providers > Google: enable it and paste the Client ID and Client Secret. The secret stays in Supabase; nothing Google-related goes in the frontend or backend env.
4. Check the Redirect URLs above include your site's `/**`. If Google is off, the button says "Google sign-in isn't available right now" and email and password still work.

**When Google comes back to the home page.** Supabase only returns to an address on its Redirect URLs list; any other is replaced by the Site URL, so a sign-in started on `www.hirvello.com` while only `https://hirvello.com/**` is listed comes back to `https://hirvello.com/?code=…` (and on to the www home page). The app finishes those anyway: before leaving for Google (or sending a confirmation or reset email) the browser remembers where it was going for 15 minutes (`lib/auth.ts` `authRedirectUrl`, cookie `hirvello_auth_next`), the home page hands any `?code=`, `?token_hash=` or `?error=` to `/auth/confirm` (`proxy.ts`), and `/auth/confirm` goes on to the remembered page. That only works on the same host the sign-in started from (the PKCE cookie is there), so a development sign-in still needs `http://localhost:3000/**` on the list, and the list should carry every host that serves the site.

**Demo accounts.** The demo data has Alex Chen (recruiter), Sophia Martinez (candidate, applications at four companies: Encord, OpenAI, Anthropic and Google) and Rosa Navarro (candidate, applications at three companies: Encord, and the fictional Nova AI and Harbor Robotics, so the portal shows its application selector) but no sign-ins. The OpenAI, Anthropic and Google profiles hold only each company's own public description and links, their recruiters are fictional (`.example` addresses), and their jobs are drafts, so the public careers site never lists them. To give each one:

1. In the Supabase dashboard, open Authentication > Users > Add user > Create new user. Enter `alex.chen@encord.example` and a password of your choice, and tick **Auto Confirm User**. Do the same for `sophia.martinez@example.com`, `rosa.navarro@example.com` and `sam@samscafe.example`. Keep the passwords out of git.
2. Link each account to its person (from `backend/`):

   ```bash
   python -m app.db.accounts link alex.chen@encord.example      # Alex Chen, recruiter
   python -m app.db.accounts link sophia.martinez@example.com   # Sophia Martinez, candidate at four companies
   python -m app.db.accounts link rosa.navarro@example.com      # Rosa Navarro, candidate at three companies
   python -m app.db.accounts link sam@samscafe.example          # Sam Rivera, Sam's Cafe (Simple Hire), admin
   python -m app.db.accounts list                               # who can sign in
   ```

Linking never sets a role: Alex keeps the recruiter role the `users` row has, Sam the admin role, and Sophia's existing candidate record gets a candidate `users` row tied to it. To add another recruiter or an admin, insert their `users` row (with `role`) in the database first, then create and link their account the same way. Resetting the demo data (`POST /api/v1/demo/reset`) keeps these links.

**Trying the three journeys** (local demo data only; none of it is in production logic). A database seeded before Sam's Cafe was added gets it, and nothing else changes, with `python -m app.db.seed --add-missing`.

- **Alex Chen, recruiting team** (`alex.chen@encord.example`): My Hirvello > Recruiter > Sign in. Alex lands on `/recruiter/today` in Encord's full workspace (Today, Candidates, Jobs, Interviews, Messages, Analytics, Ask Bobby, Settings) and sees only Encord's pipeline, never Sam's Cafe's applicants.
- **Sophia Martinez, candidate** (`sophia.martinez@example.com`): My Hirvello > Candidate > Sign in. The portal shows every application, at four employers. Applying to another job on `/jobs` with the same email adds it to the same account; nothing asks for a new one.
- **Sam Rivera, Sam's Cafe** (`sam@samscafe.example`): My Hirvello > Small business > Sign in. Sam lands on `/hire`, Simple Hire, with a Kitchen Assistant job and five applicants (Maria Lopez, John Patel, Amina Yusuf, Tom Becker, Lena Park). Then:
  1. Press the big button and say or type "Post a cashier job paying $16 an hour for weekend shifts.", check the Ready to post card, and press **Post Job**.
  2. Have six fictional people apply to it the way real applicants do (from `backend/`; refuses to run with `ENVIRONMENT=production`): `python -m app.db.demo_applicants "Cashier" --company sams-cafe`
  3. "Show me 3 applicants available weekends with customer service experience." Tick the three, then "Show me their phone numbers."
  4. "Ask them if they can come in Tuesday afternoon." Read the requests, then **Send**: three messages and three interview records, and no calendar claimed.
- **A new candidate**: `/signup` with their full name (or Continue with Google); verify the email; the portal opens. **Applying first**: apply to a job on `/jobs` without an account, with a new email, open the emailed link, and create a password at `/welcome`.

`e2e/` runs all of this in a browser against its own stack ([e2e/README.md](e2e/README.md)).

**Candidate sign-up** (`/signup`): first and last name, email, and a password typed twice (at least 8 characters, letters and a number, not a common one and not the email's name; `frontend/lib/password.ts`). Supabase emails a verification link; opening it lands on `/signup/complete`, which creates the candidate account (`POST /api/v1/accounts/candidate`) and opens the portal. If they had already applied with that email, anywhere, that candidate record becomes theirs with every application on it; otherwise they start with none. Sign-up never creates an application. Nothing is created before the email is verified (403 `email_not_verified`).

**Applying first.** Someone who applies on the careers site without an account gets one email with a one-time link to create their password (see Job board); `/welcome` takes the password twice, and their application is in the portal. Applying again later with the same email, at the same employer or another, never makes a second account: they get a sign-in link instead, and every application is in the one portal.

**Small business sign-up** (`/signup/business`, from "Get started" on the small business card or page): their name, email and a password, or Google; after verifying, `/onboarding/workspace` asks for the business's name, where it is and their name, and that they agree to the Terms and Privacy Policy, then creates a Simple Hire workspace (`POST /api/v1/accounts/workspace`) with them as its admin. It starts unverified, with up to three jobs open on the job board until Hirvello verifies it. Recruiting teams don't sign up: Hirvello invites them after a demo.

**Accounts are never mixed.** One email is one kind of account: an employer's address can't become a candidate account (409 `staff_email`) and a candidate's can't create a workspace (409 `candidate_email`). Signing in on the business or recruiter page with a candidate account, or the other way round, signs them out with "This is a candidate account. Use candidate sign in…" and a link to the right page. Someone who verified but never finished setting up is sent back to finish.

**Email templates** (Supabase dashboard, Authentication > Emails). The defaults work. Two changes help:

- **Confirm signup**: the default link must be opened in the browser that signed up. For one that works anywhere, link to `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email` (`/auth/confirm` accepts both).
- **Invite user**: without an email provider, an applicant's activation link comes in this email, so word it for them: "Your application has been submitted. Create your Hirvello password to follow updates from the hiring team." With Resend set up, Hirvello sends its own confirmation with the link instead, and Supabase sends nothing.

## Workspaces

Each employer is a workspace: its company (`companies`), the people who hire for it (`users.company_id`), its jobs, and the applications to them with everything kept per application (messages, interviews, timeline, drafts, résumés sent with it). One backend and one database serve every workspace; nothing is copied per employer.

**Isolation** (`backend/app/core/tenancy.py`). Every recruiter request runs in a database session scoped to the recruiter's own company before the route runs (`require_workspace`). From then on every ORM read, and every bulk UPDATE or DELETE, sees only that workspace's rows, however the query is written: another employer's job, application, candidate or message isn't there, so a list leaves it out and its id answers 404. A lookup that has to see across workspaces says so in the statement, and only for checks that tell nothing about another employer. `backend/tests/test_workspaces.py` requests every recruiter route as another employer and checks nothing leaks.

**One person, many employers.** Someone who applies to two employers is one candidate record and one sign-in, with both applications in their portal. Each employer sees only its own application and what was given with it: the phone number, availability, experience and LinkedIn from that application, and the résumé sent with it, never what the person gave another employer. Recruiters' private notes, interviewer feedback, internal stages and rejection reasons never reach the candidate, and demographic answers are never used to find or order anyone.

**How a workspace hires** (`companies.workspace_mode`): `full` is the recruiting team's workspace at `/recruiter`; `simple` is Simple Hire at `/hire`. The data and services are the same; only the interface differs. Signing in opens the one the company uses, and each sends the other's users to the right place. Only Hirvello changes it (the admin portal); Settings shows it read-only, and `PATCH /api/v1/workspace` refuses a different mode (`403 mode_change_not_allowed`).

The Ashby integration is connected for one employer, the deployment's own company (the oldest): only its staff see its status or run a sync.

## Ashby (optional)

Hirvello runs on its own (jobs, the careers site, applications, interviews and messages). The Ashby integration from before the refocus still works, but it isn't being developed in this phase. When connected, Ashby is the system of record; Hirvello syncs what it needs and adds the candidate portal and communication on top. Code: `backend/app/integrations/ashby/`.

**1. API key** (Ashby Admin > Integrations > API keys). Give it `candidatesRead`, `jobsRead` and `interviewsRead` (read-only; Hirvello never writes to Ashby). Put it in `backend/.env` as `ASHBY_API_KEY`. `GET /api/v1/integrations/ashby/status?check=true` (or Settings in the recruiter workspace) confirms it works; a missing permission is reported by name.

**2. Webhooks** (Ashby Admin > Integrations > Webhooks > New webhook), one per event type, all with:

- Request URL: `https://<your-backend>/api/v1/integrations/ashby/webhook`. Ashby must reach it over the internet: deploy the backend, or tunnel to your machine (`ngrok http 8000` or `cloudflared tunnel --url http://localhost:8000`) and use that URL.
- Secret token: a long random string, also set as `ASHBY_WEBHOOK_SECRET` in `backend/.env`. Every delivery is verified against its `Ashby-Signature` (HMAC-SHA256 of the body); anything unsigned or wrongly signed gets 401.
- Events: `applicationSubmit`, `applicationUpdate`, `candidateStageChange`, `candidateHire`, `interviewScheduleCreate`, `interviewScheduleUpdate`, and optionally `jobCreate`, `jobUpdate` (closed jobs) and `candidateMerge`. Other events are acknowledged and ignored.

Ashby pings the URL when you save; it must answer 200 or the webhook is created disabled. Redelivered events are applied once (each is recorded under its `webhookActionId` and action), an older event never overwrites a newer one (by Ashby's `updatedAt`), and a failed one returns 5xx so Ashby retries it.

**3. Reconciliation sync.** Webhooks miss things (events from before they were set up, bulk imports, long outages), so sync regularly; it only fetches what changed since the last run and never duplicates anything:

```bash
python -m app.integrations.ashby.sync            # from backend/; --full to refetch everything
```

or the recruiter Settings page's **Sync now** (`POST /api/v1/integrations/ashby/sync`). A daily cron is plenty.

**Stages.** Ashby stages map by their type (pre-interview screen > Screening, active > Interview, offer > Offer, hired > Hired). Map custom stage titles with `ASHBY_STAGE_TITLE_MAP='{"Take-home": "screening"}'`. Ashby's own stage, status and archive reason *type* are kept on the application; the reason's text never is. In the candidate portal an application is **Active**, **No longer under consideration** (rejected by the team) or **Inactive** (withdrawn, hired, or the role closed). The tables live in `integrations/ashby/mapping.py` and `services/candidate_visibility.py`.

**Candidate portal invitations.** Applying through Ashby gives the candidate portal access at the email they applied with. If they already have a Hirvello sign-in it's reused, never duplicated; otherwise Supabase emails them an invitation and they choose their own password (no password is ever generated, stored or sent). One person with several applications has one account. This needs, in `backend/.env`, `SUPABASE_SECRET_KEY` (Project Settings > API: the secret or service role key; server-side only, never in the frontend), and in Supabase, your frontend's `/**` in Authentication > URL Configuration > Redirect URLs (already there for sign-up).

Supabase's default **Invite user** email works as it is, so no custom SMTP or template is needed:

1. Its **Accept the invite** link opens Supabase's own `/auth/v1/verify`.
2. That checks the one-time token, then redirects to `<FRONTEND_URL>/auth/callback?next=/welcome` with the new session in the URL fragment (`#access_token=…&refresh_token=…&type=invite`).
3. `/auth/callback` takes the tokens out of the address bar, has Supabase check them, and opens `/welcome`.
4. On `/welcome` the candidate sees the address the account is for and chooses their password, then lands in `/candidate`.

An expired or already-used link shows "This link has expired or was already used" with sign-in and new-link options. Optionally, once custom SMTP lets you edit templates, you can point the invite link at `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=invite`. That works in any browser and keeps tokens out of the URL entirely, because `/auth/callback` hands it to the server route `/auth/confirm`.

A failed invitation never affects the import: the candidate shows "Invitation failed" to recruiters with a retry button, and the sync retries automatically. The reconciliation sync only invites people who applied in the last 14 days (`ASHBY_SYNC_INVITE_MAX_AGE_DAYS`), so a first sync never emails a backlog. Recruiters can also invite anyone from the Communication card on the candidate's page.

**Trying it without an Ashby account (development only).** A simulator builds the webhooks Ashby would send from the test fixtures and runs them through the same webhook processor, importer, stage mapping and portal provisioning as real ones. It has no HTTP endpoint of its own (only the demo careers site below uses it from the API) and refuses to run when `ENVIRONMENT=production`. From `backend/`:

```bash
python -m app.integrations.ashby.demo apply --email testcandidate1@example.com --first-name Maya --last-name Patel --job "TEST - ML Engineer"
python -m app.integrations.ashby.demo stage --email testcandidate1@example.com --stage interview   # screening, offer, hired, rejected, withdrawn
python -m app.integrations.ashby.demo interview --email testcandidate1@example.com                 # --in-days N, at 16:00 UTC
python -m app.integrations.ashby.demo status
python -m app.integrations.ashby.demo reset                                                         # deletes only what the simulator and the demo careers site made
```

It writes to the database in `DATABASE_URL` and prints which one first. Its records carry `tb-demo-` Ashby ids, and `reset` deletes only those and the applications made on the demo careers site (Supabase Auth accounts are never touched). Rerunning `apply` counts as a redelivery, so nothing is created twice. It won't use an email that belongs to anyone outside the simulator. No invitation email is sent unless you add `--send-invite`, which only works for addresses that can receive mail. To open the candidate portal as the demo candidate, either use `--send-invite` with an address you own and accept the email, or add the user in Supabase (Authentication > Users > Add user, auto-confirmed) and run `python -m app.db.accounts link <email>`. Then sign in at `/login`.

### Demo careers site (development only)

Recruiters can post made-up demo jobs on a public careers page, and anyone can apply to them there. Each application then reaches Hirvello through the simulator above, as a real Ashby application would. It writes to the database in `DATABASE_URL` and sends real Supabase invitations, so turn it on only with a development database.

**Turn it on.**

1. Apply migration `013`. It only adds tables.
2. Set `ENABLE_ASHBY_DEMO=true` in `backend/.env`. It's ignored when `ENVIRONMENT=production`: there, as whenever it's off, every demo route answers 404.
3. Run the API from a source checkout (`uvicorn` from `backend/`, as in the quickstart), not the Docker image. The simulator builds its webhooks from `backend/tests`, which the image doesn't include; without those files the careers site still lists roles, but nobody can apply.
4. Set up portal invitations as for Ashby applicants (above): `SUPABASE_SECRET_KEY`, and your frontend's `/**` in the Redirect URLs. Supabase's default **Invite user** email works as it is.

The frontend needs no setting of its own: the demo shows up when the API has it on (never in mock mode), and from then on everything happens in the browser.

**Recruiters.** On `/recruiter/jobs`, **+ Create Demo Job** opens the editor. Fill in the basics (job title, department, location, work arrangement, employment type, seniority, skills, and short notes for the AI, which never appear on the careers site), then click **Generate with AI**. The AI provider in `backend/.env` (Groq with `AI_PROVIDER=groq` and `GROQ_API_KEY`) drafts the summary, about the role, responsibilities, requirements, preferred qualifications, skills and about the team. Without a provider, or when it fails, a template writes the draft, and the editor says so. Lines that mention personal characteristics, such as age or nationality, are left out. Edit anything, then **Save Draft** or **Publish Demo Job**. Nothing is published until you click it, and publishing needs a summary, a description of the role, and at least one responsibility and one requirement.

The **Demo jobs** section of the Jobs page shows each demo job's status, applicants and publish date, with **Edit**, **Publish**, **Unpublish** (off the careers site; the job stays open for whoever applied), **Close** (off the site and no new applications; existing ones stay, and the candidate portal shows them as "Role closed") and **View public page**. A demo job is an ordinary job too, with its pipeline at `/recruiter/jobs/[id]`.

**Applicants.** `/demo/careers` lists the published demo jobs; no sign-in is needed. Each role's **Apply for this role** opens a form for first and last name, email, phone number, a résumé (PDF, DOC or DOCX, up to 5 MB) and optionally a LinkedIn URL. The résumé is stored privately in the database. The email has to be one that can receive mail (`example.com` and the like are refused) and can't be a staff member's.

**After applying.** The application waits, and recruiters see nothing of it beyond "N awaiting activation" in the demo job's applicants, until the applicant proves they own the email:

- A new email gets a candidate portal invitation. Accepting it opens `/welcome`, where they choose a password.
- An email that already has an account is asked to sign in with it instead. No second account is made.

Either way, the `GET /me` that follows (from `/welcome`, the sign-in page or the portal) submits every application waiting for that email through the Ashby simulator. The same webhook processor and importer as a real Ashby application create the application, and the candidate if they're new, with the source "Ashby Simulator / Demo Careers", at Screening. The sign-in is linked to the candidate, recruiters see them with their phone, résumé and source, and the candidate portal shows the application. An application waits 24 hours: after that, signing in no longer submits it until they apply again.

**Several jobs.** One email is one candidate and one portal account, with one application per role. One invitation covers every role applied for while its link is valid (an hour, Supabase's default); after that, applying again sends a new one. If the email belongs to someone already in Hirvello, the application joins their record without changing their name, phone or a résumé link the hiring team set, and for a role they're already in the pipeline for, the existing application stands.

**Supabase.** Keep **Confirm email** on. With it off, Supabase signs anyone straight in as whatever address they sign up with, so an invitation proves nothing. Its built-in email service also sends only a few emails an hour for the whole project; past that, applying says "Your application is saved" with **Try again**. [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) raises the limit.

**Reset.** `python -m app.integrations.ashby.demo reset` also deletes the demo jobs with their postings, and every application made on the careers site, pending or submitted, with its résumé. Demo jobs that have applications from outside the simulator are kept, and so is anyone who was in Hirvello before applying: only their careers applications go.

## Candidate communication

The core of Hirvello (`backend/app/services/communication/`, migration `015`).

**SLA rules.** Each application is checked against five rules; a recruiter can switch each off or change its threshold in Settings (`GET`/`PUT /api/v1/communication/rules`):

| Rule | Default | Clears when |
|---|---|---|
| Status changed, candidate not told | right away | the candidate gets a message |
| Unanswered message (not a thank-you note) | 24 hours | someone replies |
| Interview done, no follow-up | 72 hours after it ends | the candidate gets a message |
| Interview not confirmed | 24 hours before it | they confirm, or get a reminder in that window |
| No update in a while (active, no interview booked) | 5 days | the candidate gets a message |

An update is any message the candidate received from the hiring team. Archived applications owe nothing; hired and rejected ones are flagged only for the last 30 days. `GET /communication/attention` is **Today**; each pipeline row has a communication summary and the candidate page a **Communication** card (the internal stage next to the status the candidate sees, their last update, unanswered messages, interview confirmation, post-interview follow-up and portal access).

**Drafts.** `POST /communication/drafts` writes an update for the rule that needs attention (a stage-change update, and for a rejection a kind note that never gives a reason; a reply; a post-interview follow-up; a reminder to confirm; a status update). The recruiter edits it (`PATCH`), then approves and sends it (`POST …/send`, once: a second send is a 409) or discards it. Nothing is ever sent automatically. Drafts to candidates get a candidate-safe context: no interviewer feedback, no recruiter's free text from the timeline, no internal activity.

**Candidate messaging.** A candidate can always read what the hiring team sends, but can only write to them about an application once a recruiter turns messaging on for it (`applications.candidate_messaging_enabled`): from the candidate's ⋮ menu or actions, the Messages inbox ("Replies on/off"), or for the candidates ticked on the Candidates page (`PUT /applications/{id}/messaging`, `POST /applications/messaging`). While it's off, the portal shows the thread with "Messaging will become available when the hiring team enables it." instead of the composer, and `POST /candidate/messages` answers 403 `messaging_disabled`. Turning it on for one application never opens another, even for the same person. A message, invitation or outreach from the AI Assistant offers to turn it on (ticked by default) once it's sent, so a candidate asked to reply can; left off, drafts don't ask them to reply, and the email footer and portal only mention replying where it's on.

**Delivery.** Every recruiter message, from Today, the candidate page, the inbox or the assistant, goes the same way (`message_service.send_message`): to the candidate portal and the timeline (the audit entry) at once, with a delivery record; then by email when `RESEND_API_KEY` and `EMAIL_FROM` are set (a sender on a domain verified in Resend). Each message shows whether it was emailed, failed (with the reason) or reached the portal only; a failed email never unsends the portal message. Without Resend, everything still works and the workspace says that email isn't set up.

**Analytics.** `/recruiter/analytics` (`GET /communication/analytics?days=30`): candidates needing an update now, median time between updates (counting silences still going on), updates sent on time per rule, interview confirmation rate, unanswered messages, updates and emails sent, AI drafts generated, sent as written or edited, and discarded, and an estimate of recruiter time saved (5 minutes per AI draft sent; the assumption is shown).

## Finding candidates and reaching out

`/recruiter/candidates` lists every active application (the workspace reads every page of `GET /candidates`, not just the first). Search matches name, job, employer, stage, skills, location and email; **Filters** has job, skills (every one ticked), location, application date, interview status (booked, interviewed, interviewed with no update since, none yet), communication, candidate messaging and portal. Every filter in force shows under the stage chips with its own ×, and a link can carry them (`?job=…&skills=Figma|Design systems&stage=…`).

**Shortlist** asks for job-related criteria (skills or requirements; with a job filter and none typed, the job's own listed requirements) and how many to show (5, 10, 20 or a custom number). `POST /candidates/match` (`backend/app/services/candidate_matching.py`) orders the candidates in view by how many criteria their application shows, then the earliest application, and each row says why: ✓ for each criterion found, with where (listed skills, headline or résumé), and stated experience such as "4 years product design experience", quoted (only years said as experience in a sentence about that kind of work, never an age or time away). There are no scores, nothing personal (demographics, pronouns, portal activity, engagement) is read, a criterion naming a personal characteristic (gender, age, religion, national origin, family status and the like; `services/personal_characteristics.py`) is refused, and nobody is moved or rejected: the recruiter ticks who to act on.

With candidates ticked, the bulk bar moves them, turns candidate messaging on or off, or **Draft personalized outreach**: one draft per ticked candidate (an interview invitation or a message), optionally with interview times proposed back to back in a window. Each can be reviewed and edited or left out; "Approve selected" shows one final look at the candidates, messages and times, and only "Confirm & send" sends the messages (through the one send path) and creates the interviews in Hirvello. Each candidate's outcome is reported, such as "Portal delivered — Email not configured" and "Interview created in Hirvello — Calendar invite not sent".

**Calendars and video.** Interviews go to a calendar provider (`backend/app/integrations/calendar.py`) as events. None is connected, so no invitation is claimed and the workspace says "Calendar integration required to create real calendar events."; Google Calendar or Microsoft Outlook plug in there as another provider. No video meeting link is ever invented: only one the recruiter types is used. Proposed times use the browser's named time zone, so a day after a clock change gets that day's offset.

A candidate's panel and page have Application, Interviews, Messages, Activity and Communication tabs and four actions: Message, Draft with AI, Schedule interview, and Enable or Disable candidate messaging. Someone with several applications is asked which one to act on first, and every action applies to that application only.

## Simple Hire

`/hire` is for small businesses that don't want recruiting software: Home, Jobs, Applicants and Messages (a bottom bar on phones), and Settings from the menu. No pipelines, stages, SLAs or analytics. Home asks "What would you like to do?" with one large button to talk to Hirvello (typed, or spoken with the microphone) and four big choices: **Post a job**, **See applicants**, **Contact candidates** and **Schedule interview**. Every request goes through the same assistant engine as the full workspace (`backend/app/services/assistant/`), read the same way typed or spoken (`simple.py`), and answered in plain words.

- **Posting a job.** "I need two workers for my restaurant. Evening shift, $18 an hour. They should have kitchen experience and be available Friday and Saturday." becomes a **Ready to post** card: Kitchen Assistant (marked as a suggestion, since it wasn't said), $18/hour, Evening shift, Friday + Saturday, 2 openings, kitchen experience, with **Post Job** and **Edit** (a short form, not a big one). Nothing is written by AI into it, and nothing is posted until Post Job. "Make it $19 an hour" changes the same card.
- **Finding applicants.** "Show me 3 applicants with kitchen experience who are available Friday and Saturday." lists people who applied to this business, each with visible reasons (✓ Kitchen experience, ✓ Friday available, or what's missing), from what they wrote and the days they said they can work. No scores and no ranking, and nothing personal is read.
- **Where things are.** Each applicant has plain-word steps (New, Coming in to meet…), private notes, and **Not moving forward**.
- **Phone numbers.** A number is passed on only if the person ticked that this employer may call or text them. "Show me their phone numbers." shows the name, number and job of the ticked applicants: only numbers people gave this business when they applied to it. Hirvello never looks anyone up anywhere else, and says so if asked to.
- **Messages and interviews.** "Message these three." or "Ask them if they can come in Tuesday between 2 and 5." drafts one message each to read, change or leave out; **Send** sends exactly what's shown. Interview requests get a time each in the window and an interview record in Hirvello. No calendar is connected, so none is claimed; whoever doesn't fit is asked when they can come instead.

## Job board

`/jobs` is Hirvello's public job board: **Find your next opportunity.**, a search bar (keywords and location), three tabs (**All Jobs**, **Recruiter Jobs**, **Small Business Jobs**, with counts) and filters for work arrangement, employment type, salary and date posted. Everything lives in the URL, so a search can be shared. Each card shows the title, company and logo, location, arrangement, employment type, pay when given, when it was posted, and who posted it ("Posted by Recruiter" for a recruiting team's job, "Posted by Small Business" for a Simple Hire job); nothing is labelled verified. The board shows a job only when it was made in Hirvello, is open, is public and hasn't passed its closing date: drafts, private, closed, expired and Ashby jobs never appear (`services/careers.py` `public_job_criteria`). Recruiters set the arrangement, salary, closing date and "Show on the Hirvello job board" when they create or edit a job; who posted it is never theirs to choose. The salary thresholds compare yearly pay in US dollars (hourly ×2080, monthly ×12) without converting currencies, so a job paid in euros counts under "Salary listed" but not "$80k+". API: `GET /careers/search` (`q`, `location`, `arrangement`, `type`, `salary`, `posted_within`, `source`, `limit`, `offset`; returns the page, its total and each tab's count).

**Applying.** Anyone can browse without signing in. **Apply now** offers to sign in or create an account first (and comes back to the same job), or to apply without an account as before. A signed-in candidate applies with their account's name and email, a résumé and what the job asks (`POST /candidate/jobs/{id}/apply`): no email link is needed, it's in their candidate portal at once, and applying twice adds nothing. A signed-in employer is asked to switch to a candidate account. Either way the application belongs to the job's employer, so it reaches that recruiting team or that small business only.

**Sample employers.** `python -m app.db.board_samples` adds five fictional recruiting companies (Fernbrook Analytics, Halcyon Health, Ridgeline Freight, Lanternfish Learning, Solvane Energy) and five fictional small businesses (Bluebird Coffee Co., Greenleaf Landscaping, Elm Street Auto Repair, Sunny Paws Pet Care, Harbor Lane Dental), each with one open, public job with pay, so the board shows more than one employer on both tabs. Running it again adds nothing. `--owner EMAIL` makes that person the owner of Bluebird Coffee Co., a Simple Hire workspace, linked to the Supabase account with that email (a test login for small businesses); `--hide` closes the ten jobs again, keeping any applications.

**Jobs from employers' own careers sites.** With an employer's permission, their public Greenhouse, Lever or Ashby job feed is collected next to Hirvello's own jobs, under a fourth tab, **From Career Sites**. Public access isn't permission to republish, so `python -m app.db.job_sources add` asks for the basis and who agreed, a source starts disabled, and none is registered by default. The feed's own dates are kept apart from when Hirvello first saw a job, the same job on Hirvello and in a feed shows once, one that leaves the feed leaves the board, and applying opens the employer's site. Collect with `python -m app.db.job_sources run` on a scheduler, or `JOB_FEED_REFRESH_MINUTES`.

### Career Copilot

On every job page, for a signed-in candidate (`/api/v1/candidate/copilot/*`, `backend/app/services/copilot/`). It works with no AI provider; with one, what the model writes is checked against its sources before it's shown.

- **Your résumé**: each requirement as shown, partly shown, related or not shown, with the lines of the résumé quoted. Counts, never a score.
- **Skills to build** and **Projects**: what the posting asks for that the résumé doesn't mention, with official learning links, and project plans to save.
- **Contacts**: the posting's own contact details and the company's site. Never a guessed name or address.
- **Messages**: outreach, follow-ups and cover letters built on lines of the résumé the draft names. Copied and sent by the candidate; Hirvello sends nothing.
- **Interview**: likely questions and a schedule, saying that Hirvello doesn't know the employer's process.

The portal keeps the rest: résumé versions, saved jobs and gigs, alerts (shown in the portal, not emailed), drafts, projects, and a tracker that keeps an employer's status apart from the candidate's own notes. All of it is the candidate's alone and can be deleted under Privacy.

### Applying without an account

The board lists the open jobs made in Hirvello (`/recruiter/jobs` → **Create job**, or Post Job in Simple Hire), with a small business's pay, shift, days and openings. Applying takes first and last name, email, phone, an optional LinkedIn profile and a résumé (PDF, DOC or DOCX, up to 5 MB), and what the job asks: the days they can work, for a job with set days, and their experience in their own words. **No account and no password.** The application is created at once, at Applied with the source "Careers site", and the employer sees it with the résumé (`GET /resumes/{id}`, its staff only) and what was given with it.

The applicant gets one email that confirms the application and carries a one-time link: to create their Hirvello password for a new account, or to sign in for an existing one. With Resend set up, Hirvello sends it ("Your application has been submitted. Create your Hirvello password to follow updates from the hiring team."); without it, Supabase sends its own invitation or sign-in email. Both need `SUPABASE_SECRET_KEY`. Applying again adds nothing and sends a fresh sign-in link (at most three an hour to one inbox), the same email at another employer adds that application to the same account, and an email that can't be sent never undoes the application. One address can apply ten times in ten minutes before being asked to wait. API: `GET /careers/jobs`, `GET /careers/jobs/{id}`, `POST /careers/jobs/{id}/apply`, all public; the signed-in path is `POST /candidate/jobs/{id}/apply`.

## Screening

`/recruiter/screening` has the applicants on the left, one applicant's résumé with the evidence marked in the middle, and the criteria and actions on the right (`backend/app/services/screening/`, `services/evidence/`). Fifteen rules hold it together; the page lists them, and `backend/tests/test_screening.py` and `test_evidence.py` check them.

- **Criteria** come from the job, are edited and approved by a person with a reason, and are versioned: a change makes a new version and never rewrites an earlier result. One about a person rather than the job (age, family, origin, health…) is refused.
- **Evidence** is the applicant's own words, quoted, with where they were used and for how long (overlapping roles counted once; time between roles isn't shown). *Not shown* means not found in what they sent, and nothing more. There's no score.
- **People decide.** A reading can be changed and a decision recorded, with a name and a reason. Neither moves or rejects anyone.
- **The applicant** can be asked a job-related question, sees what was read if the employer shares it, and can correct it or add material. The résumé they sent never changes.
- **Blind review** has the API withhold names, contact details and addresses. Revealing someone is recorded. It covers this page only: the rest of the workspace still shows names.
- **The audit trail** (`audit_events`) keeps ids, statuses and versions, never résumé text. `python -m app.db.audit_purge` removes what's past `AUDIT_RETENTION_DAYS`.

## Hirvello Gigs

`/gigs` is where people ask other people for help: tutoring, coaching, design, editing and more (`backend/app/services/gigs/`). It uses the candidate account, gives nobody workspace rights, and no workspace reads it.

- A request can be drafted from one sentence, and nothing is listed until **Publish**. Others see a first name and last initial, never an email or phone.
- Responses open a private conversation between two people; the requester can shortlist, choose or decline. Either can block or report. Three reports by different people, or an unusual budget, hold a request for `python -m app.db.gig_moderation`.
- Requests involving children, medical, legal or other high-risk services, and things Hirvello doesn't allow are refused, saying why (`policy.py`).
- There are no payments, escrow, background checks, dispute handling or ratings, and the pages say so.

## Website

The website has two home pages, one for each of Hirvello's two experiences: **Personal** (`/`, for anyone looking for work: the job board, Career Copilot and the candidate portal) and **Business HQ** (`/business`, for anyone hiring: Simple Hire and the recruiting workspace). They're plain links with their own address, title and description (`frontend/lib/experiences.ts`), switched in the middle of the header (above the headline on a phone). Signed in, `/` still opens your own portal or workspace; `/business` never redirects.

Each opens with its hero (`frontend/components/site/home/Hero.tsx`), as in the owner's skyline reference video (2026-12-30): a centred headline whose last words are in Playfair Display Italic (Personal: **The hiring agent that finds real ones.**; Business HQ: **Busy day? Bobby’s got you.**), one line on what Hirvello does and two buttons (Personal: **Get started**, `/start`, and **See how it works**, the walkthrough below; Business HQ: **Book a demo**, the booking page below, and **Get started**). There's no waitlist. Under them a silver laptop, drawn in CSS, stands on a pale sky that fades into a blue New York skyline (`public/images/hero/skyline-blue.webp`, the owner's illustration). Its display plays a 10-second demo: a recruiter drags Maya Chen into Shortlisted on a Product Designer board, schedules her interview for Tuesday at 10:00 and sees it confirmed. Three white cards (94% match, Shortlisted, Interview set) come out of the screen, circle the laptop and go back in, in time with the demo (`HeroOrbit.tsx`). The board, its "% match" scores and the cards are the reference's, illustrative rather than the product as it is (`media/hero-demo/README.md` says so, and how to render the demo again). It's silent and looping, loads only after the page and only once the laptop is in view, pauses off screen and with the button in the display's corner (which stops the cards too), and never plays with reduced motion or Save-Data: the picture of its first frame stays, with no cards (`HeroLaptop.tsx`, `HeroDemoVideo.tsx`). The home page sits on the ice (#F3F9FF), and its header and hero use the site's blues: royal blue #0F4BA3 for Get started, deep navy #092344 for My Hirvello.

Below the hero: **How it works** (where the footer's link lands): three steps, each under a drawn picture of the screen where it happens (`components/site/home/previews/`, sample data only, each one labelled image for screen readers). Personal shows roles found on employer career sites, a job's requirements beside what the résumé says, and an application's updates; Business HQ shows Simple Hire's job draft, the evidence for two candidates and the updates. Business HQ goes on to **The product** (a photograph of a team around a laptop, by Jud Mackrill on Unsplash under the Unsplash License, `frontend/public/images/product/`, with a small still of Today on it that reads no one's data, beside four features) and **Who it's for** (Recruiters, Candidates and Small business). The home page's **Different needs. One connected platform.** shows a photograph in each audience row, between its words and its arrow (beside the words when the row has room, under them on a phone): a recruiter interviewing a candidate by Tima Miroshnichenko, a small business owner at his counter by Los Muertos Crew, and a young professional at a laptop by Zen Chung, all on Pexels and free under the Pexels License, in `frontend/public/images/who-its-for/` with their sources in `components/site/home/audience-photos.ts`. Both then ask **Not sure where to start?** (`components/site/home/Concierge.tsx`): what's typed is read in the browser (`lib/intent.ts`: a short list of phrases, no model, no request, nothing kept) for whether it's a recruiter, a small-business owner or a job seeker, and that flow opens: the recruiter sign-in (`/login?as=recruiter`), Simple Hire's sign-up (`/signup/business`) or the candidate sign-in (`/login?as=candidate`). When the words don't say ("I want to find talent"), a small dialog asks which of the three you are. None of it signs anyone in or changes a role. Last comes a closing panel with Bobby, two ways in (Personal: Find jobs and Create account; Business HQ: Book a demo and Get started) and a link across to the other experience.

The header (`components/site/SiteHeader.tsx`) is the logo, Personal and Business HQ in the middle with a blue line under the one you're on, then Find jobs, the light/dark switch, Sign in and **Get started** (`/start`; **My Hirvello** once signed in). It's clear at the top of the page and takes the page's colour and a hairline once the page scrolls under it. Below 1024px everything but the logo and Get started folds into one menu: the two experiences, Find jobs, Product, How it works, Pricing, Sign in, Book a demo, the theme switch and Get started. The footer (`components/site/SiteFooter.tsx`) has one last invitation (**Better hiring starts here.**, Get started; left off on the home pages, which end on their closing panel), the mark with where to follow Hirvello (LinkedIn and Instagram, from `HIRVELLO_LINKEDIN_URL` and `HIRVELLO_INSTAGRAM_URL`; one that isn't set shows by name without a link), the places on the site in three columns (Product, led by Business HQ; For you; Company), then the year, the policies and the theme switch. Every other website page (`components/site/SitePage.tsx`) uses the same header and footer. The inner pages are written and laid out like an editorial page rather than a template: each section opens with a plain label in blue (no dot, no capitals), and what the product does is set as numbered rows (Product), short grouped lists (For recruiters), plain lines (For candidates) and numbered steps (For small businesses), with no grid of icon tiles; sample content is believable and labelled as an example. Every website page starts with a Skip to content link for keyboard users, which jumps to `main#main`. `/pricing` shows the plans for candidates, small businesses and recruiting teams, monthly or annual. It reads them from the generated catalog, never from typed-in prices, and recruiting teams book a demo there ([docs/billing.md](docs/billing.md)). **Book a demo** (Business HQ's hero and closing panel, and the phone menu) opens Hirvello's Google Calendar appointment schedule, `https://calendar.app.google/J6jctDawSDETaLWX7` ("Hirvello | Product Demo", 30 minutes; `frontend/lib/booking.ts`), in a new tab. Visitors pick a time there with no Hirvello account; Google Calendar adds the Google Meet link and sends the invitation and confirmation, so the meeting length, availability, Meet and booking form are all set in Google Calendar, not here. The old `/book-a-demo` address redirects to the same page.

**Light and dark.** Every page, the website and the portals, has a light and a dark theme (`frontend/lib/theme.ts`). It follows the device's setting until someone picks one with a switch: in the website's footer and phone menu, and in the account menu of the candidate portal, Simple Hire and the workspace. The choice is kept on that device (`localStorage` `hirvello-theme`), and a small script in `<head>` (`THEME_SCRIPT`, from `app/layout.tsx`) sets `data-theme` on `<html>` before the first paint, so a dark page never flashes light. The browser's toolbar takes the page's colour in either theme (`THEMED_VIEWPORT` in `lib/site.ts`, used by every layout).

**Design tokens** live in `frontend/app/globals.css`: `canvas` (the page), `surface`, `surface-raised` and `overlay` (panels, cards, menus and dialogs), `ink` for text with `charcoal`, `stone` and `faint` below it, royal blue `brand` for primary actions, `brand-ink` for links and the logo, steel blue `accent` for a headline's accent words and focus, deep navy `brand-deep` for the dark panels, `mist` for the website's pale blue pages, coral `highlight` for what's unread, and `success`, `caution` and `danger`. The dark theme redefines the same names under `[data-theme="dark"]`, so components name a token, not a colour, and the `dark:` variant is there for the few places that need more (a company's logo on a light tile, Google's button). Surfaces are solid; the only blur is the header once the page scrolls under it and the veil behind a dialog. Photographs are dimmed a touch in the dark; Bobby isn't (`data-keep-bright`). Buttons take `loading` to show a spinner and stay disabled while a form is sent; skeletons shimmer, and stand still with reduced motion. The mark is the H from www.hirvello.com (`components/shared/HirvelloLogo.tsx`, the favicon `app/icon.svg`).

**Search engines.** Pages name their canonical address against `NEXT_PUBLIC_SITE_URL` (default `https://www.hirvello.com`, the host that serves the site while `hirvello.com` redirects to it; read in `lib/cms/config.ts`); `app/sitemap.ts` lists the public pages, both home pages included, and the blog's articles (`lib/cms/sitemap.ts`), and `app/robots.ts` keeps the portals, sign-in and the demo out. Only Vercel's Production deployment is indexed: on a Preview (`VERCEL_ENV`) robots.txt and a `noindex` tag ask search engines to stay out, and anywhere with `HIRVELLO_NOINDEX=true` the `noindex` tag does, so staging never shows up in results. The home pages describe Hirvello in JSON-LD (Organization and WebSite: facts only), and the social card (`app/opengraph-image.tsx`) shows Bobby.

**Typeface.** Hirvello is set in DM Sans (`frontend/app/fonts.ts`, self-hosted by `next/font`): regular-weight headlines, medium for subheadings and buttons. A headline's accent words are Playfair Display Italic (`font-serif`, through `components/site/AccentText.tsx`). Nothing else names the fonts; everything reads `--font-sans` and `--font-serif`. The palette, type, layout and components of the December 2026 redesign are described in `docs/design-system.md`.

**Size.** The interface is sized against a 15px root (`html { font-size: 93.75% }` in `frontend/app/globals.css`), in line with product sites like Linear, Stripe and Ashby (body 14–16px, buttons 36–44px, a 64px header). Type, spacing, buttons and cards are in rem, so that one value scales them together; only labels of 13px and below are in px, so small text never drops under 12px (`text-xs` is pinned at 12px). Write new sizes in rem (`text-[0.9375rem]`, not `text-[15px]`) so they follow it. Breakpoints are unaffected: media queries always read the browser's 16px.

**Contact** (`/contact`, `POST /api/v1/contact`): two ways in, **Business inquiries** (business@hirvello.com: partnerships, investors and sales) and **Customer support** (support@hirvello.com), each shown with its address as a mailto link, beside one form: what it's about (business or support), full name, email, subject and message. The footer lists the same two addresses on every page, and About names the founders with their work addresses only (`components/site/contact.ts` holds all of them). Every message is kept (`contact_requests`; the subject is the first line of the stored message, so the table needed no change). With Resend set up it's also emailed: support requests to support@, everything else (business inquiries, partnerships, Book a demo) to business@. The backend picks the address from the topic; the browser can't. The email comes from `EMAIL_FROM` with the visitor as Reply-To, so the Zoho groups only ever receive, and nothing is sent back to the address someone typed. Names and subjects lose line breaks and control characters before they reach an email. Without Resend, `python -m app.db.contact_requests` (`--not-emailed` for those still waiting) prints them. A hidden field turns away form fillers, and one address can send five in ten minutes. See **Contact email setup** below for the Zoho, DNS and environment steps.

## Plans and billing

Candidates, small businesses and recruiting teams each have Basic, Plus and Pro plans, sold through Stripe Checkout and the Customer Portal.
- **Free to look for work.** Job discovery and applications are free on every candidate plan, and a candidate's plan never affects how they're evaluated.
- **Billing pages** are `/candidate/billing`, `/hire/billing` and `/recruiter/billing`; Hirvello's admins have `/admin/billing`.
- **One source of truth.** Plans, limits and AI credits live in one catalog (`backend/app/billing/catalog.py`), and only verified Stripe webhooks start or change a paid plan.
- **Off by default.** Payments stay off until a Stripe test key is configured, and limits are shown but not enforced until `BILLING_ENFORCED=true`.

Setup, the entitlement matrix, AI cost estimates and the activation checklist: [docs/billing.md](docs/billing.md).

## Marketing Studio and blog

The marketing team builds and edits the public website and writes the blog (`/blog`) in the Marketing Studio (`studio/`, a Sanity Studio for studio.hirvello.com): pages from approved sections (reorder, hide and add them on the home page; landing pages at `/<address>`; reusable sections), navigation and footer links to approved pages, Design & Branding's checked tokens, an SEO Manager (titles, descriptions, social cards, canonical addresses, noindex, redirects, robots.txt within safe limits, search previews that are not rankings) and an AEO Manager (short answers, definitions, comparisons, sources, review dates, `/llms.txt`). A change is saved as a draft, previewed on the real site at desktop, tablet and phone widths, approved by a publisher (a site-wide change with the pages it affects) and published; a signed webhook (`/api/revalidate`) then refreshes the site, with no commit or deploy. There is no field for HTML, scripts or CSS, prices come only from the billing catalog, and the Studio has no access to Supabase, the API, sign-in or billing. Every field falls back to the copy in the code, so with no Sanity project configured (`NEXT_PUBLIC_SANITY_PROJECT_ID` empty) or Sanity unreachable, the website looks exactly as it does without the Studio. Sections, roles and what each Sanity plan can enforce, security, and the setup still to do (Sanity project, Vercel, DNS, webhook): [docs/marketing-studio.md](docs/marketing-studio.md).

## Candidate portal and preparation

The portal home opens on **My applications**: one card per application (the employer's logo and name, the role and the candidate-safe stage), in a row that scrolls sideways, with arrows on wider screens, touch on phones and a search by company or role. The chosen card is the application the whole portal shows (dashboard, applications, interviews, messages, company, Ask Bobby and preparation), read through application → job → company; the sidebar's switcher and opening another application's interview change it too, and it's remembered while the candidate moves around. Below the cards, the home answers four questions about that application from the portal's candidate-safe record: **Where am I** (the plain status), **What happens next**, **Do I need to do anything** (confirm an interview, read new messages, review an offer, or nothing) and **How should I prepare**, with the last update from the hiring team. Candidate responses are built in `backend/app/services/candidate_visibility.py`, which never returns internal notes, interviewer feedback, scores, rejection reasons or the hiring team's internal stage names.

Preparation (`/candidate/prep`) opens once the candidate is invited to interview and draws on the job posting, the profile that application's employer approved (the `companies` table, read through application → job → company; `services/company_profile.py`), the interview being prepared for (`?interview=` makes its application the portal's context) and the candidate's own résumé (its text is read from PDF and DOCX at upload): what to expect, role focus, topics, questions to ask, practice questions and **From your résumé**, the experiences worth having a story ready about. The **mock interview** asks one practice question at a time and gives a few coaching points on the typed answer; nothing is stored or shared, and it never scores. Ask AI answers from the same candidate-safe record and nothing else. How candidates use the portal isn't recorded.

## AI Assistant

The assistants go by one name, **Bobby**, and one face (`components/bobby/`): **Ask Bobby** in the workspace's navigation, Simple Hire's big Talk to Bobby button, and Ask Bobby in the candidate portal. While he works, the avatar's eyes look around and three dots say so (`components/ai/BobbyThinking.tsx`).

`/recruiter/ai` is one assistant for typed and spoken requests, through one action engine (`POST /api/v1/assistant/requests`, `backend/app/services/assistant/`): speech → text → one structured action (the hosted model, or the offline rules in `rules.py`) → the existing services → a preview → explicit approval → execution. It handles:

- **Communication:** "Who needs an update today?", "Which candidates have unanswered questions?", "Which interviews need confirmation?", "Who interviewed this week and hasn't had a follow-up?", "Draft Sarah an update" (through the drafts ledger), "Send Sophia an interview invitation for next Tuesday", and questions about one candidate's application or next interview.
- **Jobs:** "Create a Senior Product Designer role in New York, hybrid, requiring Figma, design systems and user research" writes an **AI Job Draft** with the AI job writer: no job exists yet. Anything not said (salary, department) is left empty and flagged. "Add Kubernetes and model monitoring" changes the same draft, "Looks good" asks "Create this job?", and "Yes", "Approve" or the Approve & Create button creates it, open on the careers site.
- **Candidates:** "Show applicants for that role", "Filter for candidates with Python, PyTorch and AWS", "Show 10 matching", "Show candidates currently in screening" and "Show candidates who interviewed but haven't received an update" become visible filters and criteria, kept as the conversation narrows the list. Each candidate shows the evidence, and the list links to the same view on the Candidates page. "The top 10 for the ML Engineer role" is answered as a search on the job's listed requirements, saying it isn't a ranking.
- **Outreach:** the recruiter ticks candidates (or says "Select Sophia, Maya and James"). "Draft interview invitations for the selected candidates" writes one personal draft each, and "Make these 30-minute interviews next Tuesday afternoon" proposes the times and rewrites each draft to name its own. "Send them" shows one final confirmation of the candidates, messages and times, and only "yes" (or Confirm & send) runs it, once. What the recruiter changed on the card (who's unticked, edited messages, replies on or off, the job's fields) goes with every request, so a typed or spoken "yes" approves exactly what they see. Approval is a plain "yes": "Okay, remove James first" unticks him, "Perfect, but make them Wednesday morning" proposes new times, "No" or "not yet" leaves it waiting, and "don't…" never does what it says not to.

Names are matched against the active pipeline and never guessed: someone with several applications, like Sophia, gets "Which one?" with each role and employer, unless the request comes from one application's page. Every proposal runs exactly once.

The AI never evaluates, scores, ranks or rejects candidates, lists strengths or concerns, judges culture fit or recommends a hiring decision; those requests are declined, and searches use only job-related criteria. **Voice** stays inside the assistant (the microphone beside Send): the recording is transcribed (Groq Whisper with `AI_PROVIDER=groq`, else the browser's own recognition) and never stored. It takes exactly the same path as typed text, so a first spoken "send it" or "looks good" only shows the final confirmation.

All `/assistant/*` routes check the recruiter role on the server; a candidate's token gets 403.

## Contact email setup

The contact form works without any of this: every message is kept and readable with
`python -m app.db.contact_requests`. To have it emailed to the Zoho groups, all of the following are needed, and
none of them can be done from the code:

1. **Resend sending domain (DNS).** Verify a domain in Resend, preferably a subdomain such as one you choose under
   hirvello.com rather than hirvello.com itself, so Zoho's MX records for the root domain are never touched. Resend
   lists the records to add (a DKIM TXT record at `resend._domainkey`, and an MX and SPF TXT record on its `send`
   host). Keep Zoho's existing MX, SPF and DKIM records as they are.
2. **Backend environment** (Railway, never the frontend): `RESEND_API_KEY` (from Resend) and `EMAIL_FROM`, a sender on
   the verified domain, for example `Hirvello <name@your-verified-domain>`. Not business@ or support@: those are
   Zoho groups and may not be authorised to send. `CONTACT_BUSINESS_EMAIL` and `CONTACT_SUPPORT_EMAIL` can stay empty
   in production (they default to the real groups); set them to test addresses anywhere else.
3. **Zoho groups.** In Zoho Mail's admin console, let business@ and support@ receive mail from outside the
   organisation (the group's "who can send" permission set to everyone, the public setting), or add the
   `EMAIL_FROM` address or domain to the group's allowed senders. Otherwise Zoho holds the form's emails for
   moderation or bounces them. Replies are sent by each member from their own mailbox to the visitor (Reply-To);
   replying *as* the group address needs Zoho's own permission for that, which this setup doesn't require.
4. **Check it.** Send one message from `/contact` for each topic; it should arrive in the group with the visitor as
   Reply-To. If it doesn't, `python -m app.db.contact_requests --not-emailed` shows what's waiting, and the
   backend log has a line `email.send_refused provider=resend` with the reason.

`EMAIL_FROM` and `RESEND_API_KEY` also send candidate emails, so setting them turns those on too.

## Environment

- `backend/.env` (see `backend/.env.example`) — database URL, Supabase project URL and secret key (portal invitations and sign-in links), AI provider (`AI_PROVIDER`) and keys, with the model router's providers, budgets and guards ([docs/ai-router.md](docs/ai-router.md)), guided applications and where their recordings are kept (`VIDEO_APPLICATIONS_ENABLED`, `MEDIA_*`; [docs/video-applications.md](docs/video-applications.md)), `RESEND_API_KEY` and `EMAIL_FROM` (email delivery; optional), `CONTACT_BUSINESS_EMAIL` and `CONTACT_SUPPORT_EMAIL` (where the contact form delivers; empty means business@hirvello.com and support@hirvello.com), Ashby keys and options, CORS, and billing (`BILLING_ENFORCED`, `STRIPE_*`; [docs/billing.md](docs/billing.md)). Server-side only.
- `frontend/.env.local` (see `frontend/.env.example`) — the API URL, the Supabase URL and publishable key, the mock-mode switch, the site's address and the Marketing Studio's project. Only public values (`NEXT_PUBLIC_`) reach the browser; the two Sanity secrets (`SANITY_API_READ_TOKEN`, `SANITY_REVALIDATE_SECRET`) are read on the server only.
- `studio/.env` (see `studio/.env.example`) — the Marketing Studio's Sanity project, dataset and preview address. All public; the Studio holds no token.

Never commit real secrets.

**Checks.** From the root: `npm run lint`, `npm run typecheck`, `npm run test:unit`, and with a local Postgres
`npm run test:integration`, `npm run test:db` and `npm run test:e2e` ([docs/testing.md](docs/testing.md) lists every
level). Backend alone: `python -m pytest` in `backend/` (in-memory SQLite; `TALENT_BRIDGE_TEST_POSTGRES_URL` runs it on
a throwaway Postgres) and `ruff check app tests`. Website: `npm test`, `npm run lint`, `npm run typecheck`,
`npm run build` in `frontend/`. Studio: `npm run typecheck`, `npm run validate`, `npm test`, `npm run build` in
`studio/`. End to end: `bash e2e/run.sh` ([e2e/README.md](e2e/README.md)).

**Branches and releases.** Paused since 2026-12-21: work is done locally, checked locally and pushed to `main`,
which Vercel and Railway deploy ([docs/ci-cd-paused.md](docs/ci-cd-paused.md)). Once restored: work on `feat/*` or `fix/*` from `staging` and open pull requests into `staging`; a release
is a pull request from `staging` into `main`. CI must pass (*Required Quality Gate*), and production deploys only from
`main` ([docs/CI-CD.md](docs/CI-CD.md)).

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); section 24 describes the communication refocus.
