# End-to-end journeys

Hirvello's journeys, run in a real (headless) browser against the whole stack: a database built
from every migration, the demo seed, the backend and a production build of the frontend. Nothing is mocked
in Hirvello itself. Only Supabase Auth is replaced: `fake-auth.mjs` is a small stand-in that signs real
tokens and puts every email in an outbox the journeys read, so no one's inbox is involved. The Marketing Studio's
Sanity project is replaced by `fake-sanity.mjs`, a stand-in content lake that answers the website's GROQ queries with
[groq-js](https://github.com/sanity-io/groq-js) over documents the journeys put there, drafts and tokens handled the way
Sanity's API handles them. The real Studio (`studio/`) is built against it (`SANITY_STUDIO_API_HOST`) and signed in as
four made-up people, one per Sanity role (`studio-users.mjs`), with each role allowed exactly what Sanity allows it.

| Journey           | What it checks                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `website`         | Hero, navigation, every section, the contact form (stored), Privacy and Terms, sign in, phone width |
| `candidateSignup` | Test Candidate signs up, weak and mismatched passwords refused, verifies, signs in to the portal    |
| `applyFirst`      | Applies to Sam's Cafe without an account, gets the activation link, creates a password, sees it     |
| `sophiaElsewhere` | Sophia applies at another employer: no second account, both employers in her portal                 |
| `alex`            | Alex's full workspace: every section, Encord's pipeline only, never Sam's applicants                |
| `sam`             | Sam's Simple Hire: describes a cashier job and posts it, finds 3 applicants with reasons, sees their numbers, asks them to interview (nothing sent before Send), on a phone too |
| `employerSignup`  | A new small business signs up, chooses Simple Hire, lands in an empty workspace                     |
| `jobBoard`        | The board's search, tabs and filters, and applying from it                                          |
| `googleAuth`      | Signing in and up with Google                                                                       |
| `employerJobBoard`| What each kind of employer's posting looks like on the board                                        |
| `passwordReset`   | Asking for a new password and setting it                                                            |
| `careerCopilot`   | A candidate uses the Copilot on a job, applies without sharing a number, and finds it all in the portal |
| `screening`       | Criteria approved, evidence quoted, a question asked and answered, a decision that moves nobody, blind review |
| `gigs`            | A request drafted, published, answered, chosen and closed; one involving a child refused            |
| `simpleHireSteps` | Sam notes and moves along an applicant in plain words                                               |
| `accessControl`   | Sixteen requests across accounts and workspaces that must be refused                                |
| `accessibility`   | axe (serious and critical) and phone width on every new page                                        |
| `waysIn`          | The three ways in and the one sign-in page; existing workspaces keep working                        |
| `recruiterDoor`   | The recruiter sign-in's answers: approved, never invited, waiting, suspended, wrong password (the same words as an unknown address) |
| `invitations`     | Invitation-only onboarding through the admin portal; used, expired and suspended-workspace invitations refused |
| `escalation`      | API requests that try to reach another workspace or raise a role, each refused with its status       |
| `directAccess`    | Typing a portal address: signed out asks to sign in and remembers it; each person lands on their own side |
| `sessions`        | Signing out says so and leaves no session behind                                                    |
| `accessLayout`    | The sign-in and admin pages fit a phone; every link on them answers                                 |
| `headerDoors`     | The header's Recruiters and Small Business links lead a signed-in candidate to the right sign-in      |
| `boardSamples`    | The sample employers, one per tab, and hiding them                                                  |
| `studio`          | The Marketing Studio in the browser: missing documents created from the live copy (Administrators only), an edit, the private preview, a Contributor's review request, an Editor's approval and publish, the webhook, the change live, a restore from history that needs a new review, a design change approved with its affected pages, the SEO and AEO Managers, a phone, and what Contributors and Viewers are refused by the Studio and by Sanity's API |
| `siteBuilder`     | What the page builder, Design & Branding, the SEO Manager and the AEO Manager publish reaching the site: home page sections reordered, hidden and added, definitions and comparisons with their structured data, checked design tokens (a value that tries to inject CSS is dropped), landing pages, redirects (308 and 307, never off the site), robots.txt within safe limits, /llms.txt, the sitemap, accessibility, a phone |
| `marketing`       | What the Marketing Studio publishes reaching the site: drafts private, the authorized preview, publish through the signed webhook only, metadata, structured data, sitemap, robots, the blog, a CMS outage, secrets out of the browser, a phone |

`careerCopilot` to `accessibility` are in `platform-journeys.mjs`, `waysIn` to `headerDoors` in `access-journeys.mjs`,
`studio` in `studio-journeys.mjs`, `siteBuilder` in `site-builder-journeys.mjs` and `marketing` in
`marketing-journeys.mjs` (they run last, and each leaves the content lake empty, as the other journeys expect). `screening` and `simpleHireSteps` build on the people the
journeys before them made, so run those on their own only on a database that has had a full run.

## Running them

You need Python with the backend's requirements, Node, Google Chrome and a PostgreSQL server you can create
a throwaway database on (the run drops and recreates `tb_e2e` there; nothing else is touched).

```bash
E2E_ADMIN_URL=postgresql://postgres@127.0.0.1:5432/postgres \
E2E_PYTHON=backend/.venv/bin/python \
bash e2e/run.sh            # every journey
bash e2e/run.sh sam alex   # only these
```

It prints `PASS` or `FAIL` for each check and exits non-zero if any failed (or if no check ran; an unknown journey name
is refused). Screenshots go to `e2e/shots/`; `E2E_REPORT=results.json` also writes every check as JSON, which CI turns
into its report. `critical-journeys.txt` is the set every pull request runs (while CI/CD is paused: what
`npm run test:e2e` runs before every push); staging and the nightly run do them all.
`E2E_COMMAND` runs something else against the same stack instead of the journeys: `E2E_COMMAND="node browsers.mjs"`
is the Firefox and WebKit smoke (after `npx playwright-core install firefox webkit` here), and CI's load test uses it
too.

The stack uses ports 8200 (auth), 8300 (backend), 8400 (content lake), 3500 (the Studio, built only when the `studio`
journey runs) and 3100 (frontend), so it runs beside a dev setup on 3000 and 8000. `E2E_AUTH_PORT`, `E2E_API_PORT`,
`E2E_SANITY_PORT`, `E2E_STUDIO_PORT` and `E2E_WEB_PORT` move them, so two runs can share a machine. The backend runs from `e2e/` with every setting given by `run.sh`: `backend/.env` is never read,
so no real Supabase project, Sanity project, AI provider or email service is used.

| Setting          | Default                                          |                                               |
| ---------------- | ------------------------------------------------ | --------------------------------------------- |
| `E2E_ADMIN_URL`  | `postgresql://postgres@127.0.0.1:5432/postgres`  | a server to create the e2e database on        |
| `E2E_DB_NAME`    | `tb_e2e`                                         | the database dropped and recreated            |
| `E2E_PYTHON`     | `python`                                         | the Python with the backend's requirements    |
| `E2E_BROWSER`    | `chrome`                                         | or `msedge`                                   |
| `E2E_SKIP_BUILD` | unset                                            | set to reuse the last frontend build          |
| `E2E_SHOTS`      | `e2e/shots`                                      | where screenshots go                          |

`run.sh` builds the frontend in `frontend/.next`, pointed at the e2e stack: run `npm run build` again before
`npm start` against your own setup. On Windows, run it from Git Bash, from a folder OneDrive doesn't sync
(it can lock files in `.next` mid-build).

The seeded people sign in with the password `Demo-pass-2026`, which exists only in the stand-in auth
server. Voice input isn't covered (a headless browser has no microphone).
