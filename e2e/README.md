# End-to-end journeys

Hirvello's journeys, run in a real (headless) browser against the whole stack: a database built
from every migration, the demo seed, the backend and a production build of the frontend. Nothing is mocked
in Hirvello itself. Only Supabase Auth is replaced: `fake-auth.mjs` is a small stand-in that signs real
tokens and puts every email in an outbox the journeys read, so no one's inbox is involved. The Marketing Studio's
Sanity project is replaced by `fake-sanity.mjs`, a stand-in content lake that answers the website's GROQ queries with
[groq-js](https://github.com/sanity-io/groq-js) over documents the journeys put there, drafts and tokens handled the way
Sanity's API handles them. The real Studio (`studio/`) is built against it (`SANITY_STUDIO_API_HOST`) and signed in as
four made-up people, one per Sanity role (`studio-users.mjs`), with each role allowed exactly what Sanity allows it.
The AI providers are replaced by `fake-ai.mjs`, which answers the model router's requests in each provider's own
format and runs no model ([The AI providers](#the-ai-providers)).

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
| `applicationDesktop` | Applying by describing experience at 1440 px, against the AI stand-in, never a live result: a job's criteria approved and these applications switched on; what happens to an answer explained, and two separate agreements, before anything is recorded; a video from Chrome's test camera, retaken and played back; follow-up questions, one skipped; what was read corrected, each detail with its source; the frozen snapshot sent; the recruiter's evidence with its excerpts and no score; the recording closed until the candidate is shortlisted, asked and agrees, then played, then taken back; the audit trail; axe on every screen |
| `applicationPhone` | The same at 390 px by touch, through what goes wrong: the camera refused, a written answer that says Saved only when it is and is found again on another device, the AI budget used up, providers that refuse, answer nonsense or hang, finishing by hand, an upload that drops and resumes, two submits at once; withdrawal, deleting a recording, an approval that expires, a hold and the retention sweep, other candidates and companies refused, a plan or provider sent from the browser ignored; a second application from the career profile with a résumé beside it |
| `boardSamples`    | The sample employers, one per tab, and hiding them                                                  |
| `studio`          | The Marketing Studio in the browser: missing documents created from the live copy (Administrators only), an edit, the private preview, a Contributor's review request, an Editor's approval and publish, the webhook, the change live, a restore from history that needs a new review, a design change approved with its affected pages, the SEO and AEO Managers, a phone, and what Contributors and Viewers are refused by the Studio and by Sanity's API |
| `siteBuilder`     | What the page builder, Design & Branding, the SEO Manager and the AEO Manager publish reaching the site: home page sections reordered, hidden and added, definitions and comparisons with their structured data, checked design tokens (a value that tries to inject CSS is dropped), landing pages, redirects (308 and 307, never off the site), robots.txt within safe limits, /llms.txt, the sitemap, accessibility, a phone |
| `marketing`       | What the Marketing Studio publishes reaching the site: drafts private, the authorized preview, publish through the signed webhook only, metadata, structured data, sitemap, robots, the blog, a CMS outage, secrets out of the browser, a phone |
| `router`          | The model router against the AI stand-in, never a live result: an application's requests routed to an approved provider, a recording transcribed and a question spoken, a repeated key refused, an existing AI feature answering through the router, a fallback after a 500, a timeout, malformed output, a refused key asked once, the budget used up with nothing sent, a ledger with no content; the three admin routes refused to everyone else; `/admin/ai` as a platform admin (each provider configured, missing or disabled, the connection test reported as the stand-in's, the dry run, a spoofed provider, model, plan or price refused or ignored), accessibility, a phone; and no provider key or address in the page, the API's answers or any script |

`careerCopilot` to `accessibility` are in `platform-journeys.mjs`, `waysIn` to `headerDoors` in `access-journeys.mjs`,
`applicationDesktop` and `applicationPhone` in `application-journeys.mjs` (in that order, on a database where Sophia
and Rosa haven't applied this way yet: each first application expects an empty career profile),
`studio` in `studio-journeys.mjs`, `siteBuilder` in `site-builder-journeys.mjs` and `marketing` in
`marketing-journeys.mjs` (each leaves the content lake empty, as the other journeys expect), and `router` in
`router-journeys.mjs` (it runs last and leaves the AI stand-in without rules and the budget as it found it). `screening` and `simpleHireSteps` build on the people the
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

The stack uses ports 8200 (auth), 8300 (backend), 8400 (content lake), 8500 (the AI providers), 3500 (the Studio, built only when the `studio`
journey runs) and 3100 (frontend), so it runs beside a dev setup on 3000 and 8000. `E2E_AUTH_PORT`, `E2E_API_PORT`,
`E2E_SANITY_PORT`, `E2E_AI_PORT`, `E2E_STUDIO_PORT` and `E2E_WEB_PORT` move them, so two runs can share a machine. The backend runs from `e2e/` with every setting given by `run.sh`: `backend/.env` is never read,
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

## The AI providers

`fake-ai.mjs` stands in for every provider the model router can use ([docs/ai-router.md](../docs/ai-router.md)). It
answers each provider's endpoint in that provider's wire format, so the backend's real adapters, budgets, retries and
fallbacks run against it unchanged. It runs no model and needs no network.

| Provider      | Answers                                                                              | What `run.sh` gives the backend                                                         |
| ------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| OpenAI        | `POST /openai/v1/responses`                                                          | `OPENAI_API_KEY=e2e-openai-key`, `OPENAI_BASE_URL`                                      |
| Anthropic     | `POST /anthropic/v1/messages`                                                        | `ANTHROPIC_API_KEY=e2e-anthropic-key`, `ANTHROPIC_BASE_URL`                             |
| Groq          | `POST /groq/openai/v1/chat/completions` and `POST /groq/openai/v1/audio/transcriptions` | `GROQ_API_KEY=e2e-groq-key`, `GROQ_BASE_URL`                                         |
| Deepgram      | `POST /deepgram/v1/listen`                                                           | `DEEPGRAM_API_KEY=e2e-deepgram-key`, `DEEPGRAM_BASE_URL`                                |
| ElevenLabs    | `POST /elevenlabs/v1/text-to-speech/{voice}`                                         | `ELEVENLABS_API_KEY=e2e-elevenlabs-key`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_BASE_URL`   |
| xAI           | `POST /xai/v1/responses`                                                             | `XAI_API_KEY=e2e-xai-key`, `XAI_BASE_URL`. Its models are off in the registry: nothing is routed to it |
| Google Gemini | `POST /gemini/v1beta/interactions`                                                   | `GEMINI_BASE_URL` and no key, so the admin page has a missing provider to show          |

Each also answers the read its connection test makes (`GET …/models`; Deepgram's `GET /deepgram/v1/projects`). The
keys are made up and valid only here. A request without its provider's key is answered 401 before any rule sees it.

`run.sh` also sets `AI_CANDIDATE_DATA_PROVIDERS=openai,anthropic,groq,deepgram,elevenlabs`, `AI_PLATFORM_BUDGET_USD=5`,
`AI_ATTEMPT_TIMEOUT_SECONDS=4` and `AI_ROUTER_DEADLINE_SECONDS=10` (a provider that hangs costs four seconds, and a
fallback still fits in the ten a request may take), and two test settings that production ignores:
`AI_TEST_ASSUMED_QUALITY=0.9` (a model counts as measured) and `AI_TEST_PROVIDER_PAUSE_SECONDS=0` (a provider that
failed in one journey isn't paused for the next).

`AI_PROVIDER` stays `mock`, so the AI features that existed before the router answer from their rules and never reach
the stand-in. Only requests made through the router's contract do: `application.transcription`,
`application.extraction`, `application.clarification`, `application.speech`, and `screening.suggestions` when it is
asked for with `router.structured`.

With no rule, a recording gets a fixed three-sentence transcript with word timings, a structured request gets the
smallest object its schema allows (`{}` when it sent no schema), and a speech request gets a quarter of a second of
silent MP3.

### Rules

`POST /__rules` with `{"rules": [...]}` replaces every rule and answers `{"rules": n}`. A field it doesn't know is a
400 that lists the fields. The first rule that fits a request and has uses left answers it. `POST /__reset` removes
the rules and empties the request log. `GET /__rules` shows the rules with what is `left` of each.

| Field                  | What it does                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `provider`             | Fits only requests to `openai`, `anthropic`, `groq`, `deepgram`, `elevenlabs`, `xai` or `gemini`          |
| `kind`                 | Fits only `text`, `transcription`, `speech` or `connection` requests. Left out, the answer decides: `transcript` fits recordings, `audioBase64` speech, and `json`, `text`, `truncated` and `refusal` text. A rule with only `status`, `delayMs` or `raw` fits everything, connection tests included |
| `match`                | Fits only requests whose address, body, system prompt or prompt contains this text (for Groq's Whisper, the form's fields) |
| `times`                | How many requests it answers. Left out: every one                                                         |
| `status`               | The HTTP status, 200 unless given. From 400 up the body is the provider's error envelope with its code for that status: 401 and 403 the key is refused, 402 the account can't pay, 429 a rate limit, 5xx a failure |
| `code`                 | That error's code instead: `insufficient_quota` with 429 is a spend limit, which the router doesn't retry  |
| `retryAfter`           | A `retry-after` header, in seconds                                                                        |
| `delayMs`              | Wait this long before answering. More than 4000 is a timeout on this stack                                |
| `transcript`           | Plain text, which gets even timings (320 ms a word, 400 ms between sentences), or `{segments: [{text, startMs, endMs, words: [{text, startMs, endMs}]}], durationMs?, language?}`, or `{words: [...]}` |
| `json`                 | The model's structured answer                                                                             |
| `text`                 | The model's text as it is, inside a valid response: `"not json"` is an answer that doesn't validate       |
| `raw`, `contentType`   | The whole response body as it is: a response that isn't the provider's format                             |
| `truncated`, `refusal` | `true`: the answer stops at its cap, or the model declines                                                |
| `audioBase64`          | The audio a speech request gets                                                                           |

```js
const AI = process.env.E2E_AI_URL; // http://127.0.0.1:8500
const rules = (...list) =>
  fetch(`${AI}/__rules`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rules: list }) });

// What the applicant "said", and what the model "read" in it.
await rules(
  { transcript: "I ran the bar at Juniper for two years. I trained six new starters." },
  { match: "You read a job applicant's own answer", json: { title: "Bar lead", years: 2 } },
);
await rules({ kind: "text", status: 500, times: 2 });               // the first route fails twice, the next one answers
await rules({ kind: "text", status: 401, times: 1 });               // a refused key: asked once, then the next provider
await rules({ kind: "text", delayMs: 6000, times: 1 });             // the first route hangs: given up after 4 s, the next answers
await rules({ kind: "text", status: 429, retryAfter: 1, times: 1 }); // a rate limit: the same route again after a second
await rules({ provider: "groq", status: 429, code: "insufficient_quota" }); // Groq's quota is used up: asked once, never again in that request
await rules({ kind: "text", text: "not json at all" });             // no model gives a valid answer: invalid_output after 3 routes, 2 tries each
await rules({ kind: "text", raw: "<html>502</html>", contentType: "text/html", times: 1 }); // a broken response, asked for once more
await rules({ status: 503 });                                        // everything is down: provider_failed, and the manual way
```

### What was asked

`GET /__requests` answers a list, oldest first, of every request since the last reset. `?provider=groq` and
`?kind=text` narrow it. An empty list is the proof that nothing was sent.

| Field                                         | What it is                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------- |
| `n`, `at`                                     | Its number and time                                                       |
| `provider`, `kind`, `method`, `path`, `model` | Who was asked for what                                                    |
| `authorized`                                  | Whether the right made-up key came with it. The key itself is never kept  |
| `bytes`                                       | The size of the request body                                              |
| `status`                                      | What was answered; `null` when the backend hung up first                  |
| `rule`                                        | The place in the list of the rule that answered, or `null` for the default |
| `closed`                                      | `true` when the backend hung up before the answer: its timeout            |
| text requests                                 | `system`, `prompt`, `schema`, `schemaName`, `maxOutputTokens`, `store`    |
| recordings                                    | `language`, `audioBytes`, `contentType`, `options`                        |
| speech                                        | `text`, `voice`, `outputFormat`                                           |

### Which model is asked

The router ranks routes by expected cost, so the order depends on the size of the request. On this stack a recording
goes to Groq's `whisper-large-v3-turbo` first (then Groq's `whisper-large-v3` and Deepgram's `nova-3`; for a recording
of a few seconds Deepgram comes second). A structured request goes to Groq's `openai/gpt-oss-20b` or OpenAI's
`gpt-6-luna` first, with Anthropic's `claude-haiku-5-5` next. Speech has one route, ElevenLabs. One request tries
three routes at most and each of them twice at most. So leave `provider` out of a rule that should fit whichever
route comes first, and read `/__requests` to see who was asked. With the stack's settings,
`python -m app.db.ai_router simulate --feature application.extraction` prints the order.

### Running the budget out

What Hirvello pays for the application tasks is one row of `ai_budget_periods`, which the API reads on every request.
A journey changes it with `sql()`; nothing is restarted.

```sql
-- used up: every application.* request is refused as over_budget and nothing reaches the stand-in
insert into ai_budget_periods (scope_key, period_start, period_end, spent_micros)
values ('platform', date_trunc('month', now() at time zone 'utc') at time zone 'utc',
        (date_trunc('month', now() at time zone 'utc') + interval '1 month') at time zone 'utc', 5000000)
on conflict (scope_key, period_start) do update set spent_micros = 5000000;
-- and back
update ai_budget_periods set spent_micros = 0, reserved_micros = 0 where scope_key = 'platform';
```

5,000,000 millionths of a dollar is the $5 that `run.sh` sets. What an employer's workspace may spend
(`screening.suggestions`) is its AI credits: [docs/billing.md](../docs/billing.md).

### One request without a page

`route_ai.py` makes the call the application flow makes, with made-up content, and prints what came back as one line
of JSON: `ok`, `source`, `provider`, `model`, `code`, `reason`, `value`.

```bash
python route_ai.py structured --key a-new-key [--feature application.clarification] [--system TEXT] [--prompt TEXT]
python route_ai.py transcribe --key a-new-key [--bytes 2048]
python route_ai.py speak --key a-new-key [--text "Which shift did you lead?"]
python route_ai.py existing [--text TEXT] [--user EMAIL]
```

It reads the settings `run.sh` exported, so a journey runs it from `e2e/`. It refuses to run in production or where
a provider with a key would answer at its real address. The same key a second time answers `duplicate` and asks
nothing.

`existing` is one of the AI features Hirvello already had, a gig request drafted from someone's words, asked the
way the API asks it. The stack's `AI_PROVIDER` is `mock`, so its rules answer (`source: "rules"`) and nothing is
sent. Started with `AI_PROVIDER=auto` and `AI_SPEND_CAP_USD` in that one process's environment, the router answers
from the stand-in (`source: "ai"`), one AI credit of that person's is spent and the cap is the budget held.
