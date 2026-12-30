# The model router

One place on the server decides which provider and model does an AI task, for whom and at what cost
(`backend/app/services/ai/router/`). The website and the browser never choose a provider, a model, a plan or a
price, and never see a key.

| What | Where |
| --- | --- |
| What callers ask and what they get back | `contract.py` |
| Which task each AI action is, who pays, what a task needs from a model | `tasks.py` |
| Providers, models, limits, list prices, sources and dates | `registry.py` |
| The decision, as pure code | `policy.py`, `costs.py` |
| Budgets, reservations, idempotency keys | `ledger.py`, migration 031 |
| One request from start to finish | `service.py` |
| The providers' HTTP APIs | `adapters/` |
| The existing AI features' way in | `provider.py`, `../client.py` |
| Admin status, dry run, connection test, measuring | `console.py`, `app/api/admin_ai.py`, the page `/admin/ai` |
| Command line | `python -m app.db.ai_router` |

**Status on 2026-12-29.** Built, and tested against fixtures and a local stand-in server. No request has been made to
a real provider, and no test result here is a live result. Every provider fact below was read from that provider's
own documentation on the date given; the [live checks](#manual-live-test-checklist) are the owner's to run, with the
owner's keys.

## Rules that don't bend

- **The server decides.** The account, its plan and who pays are worked out on the server from the session and the
  billing catalog. No API takes a provider, a model, a plan or a price for a real request, and the simulator refuses
  any field it doesn't know.
- **Candidate data goes only to providers approved for it** (`AI_CANDIDATE_DATA_PROVIDERS`). Never silently to another
  one, and not as a fallback either.
- **Nothing is invented.** When no route qualifies, or every route fails, the answer is *unavailable* with a code and
  a plain reason, and the manual way works: an applicant types their answers, a recruiter reviews by hand. The local
  fixture provider can't run in production.
- **A budget is held before anything is sent**, in one conditional `UPDATE`, so requests running side by side can't
  spend past it.
- **Applicant evidence is routed the same way whatever anyone pays.** A higher plan buys capacity (AI credits), never
  a better or a worse reading of an applicant.
- **Keys live only in the backend's environment.** They are never logged, stored, returned by an API or shown on a
  page, not even in part.
- **Nothing here changes a subscription price or charges anyone.** The prices in the registry are what providers
  charge Hirvello. Customer prices live only in `backend/app/billing/catalog.py`.

## Tasks

Every AI action in the billing catalog (`AI_ACTIONS`) is classified in `tasks.py`; a test fails when one is missing,
and the router refuses a request whose task isn't one its action may ask for.

| AI action | Task | Who pays | Way in |
| --- | --- | --- | --- |
| `application.transcription` | transcription | Hirvello | the contract |
| `application.extraction` | structured_extraction, summarization | Hirvello | the contract |
| `application.clarification` | clarification | Hirvello | the contract |
| `application.speech` | speech_output | Hirvello | the contract |
| `screening.suggestions` | evidence_mapping | the employer's AI credits | an existing feature; also the contract |
| `assistant.transcribe` | transcription | the account's AI credits | an existing feature |
| `assistant.understand` | intent | the account's AI credits | an existing feature |
| `candidate.assistant`, `candidate.mock_feedback`, `copilot.drafts`, `copilot.interview`, `copilot.practice`, `recruiter.ask`, `recruiter.draft` | assistant | the account's AI credits | existing features |
| `candidate.prep`, `copilot.gaps`, `copilot.projects` | summarization | the account's AI credits | existing features |
| `gigs.draft`, `jobs.posting_draft` | job_writing | the account's AI credits | existing features |

What each task needs from a model:

| Task | Kind | Lowest measured quality | Time allowed | Answer cap (existing features) |
| --- | --- | --- | --- | --- |
| transcription | speech to text | 0.85 | 60 s | – |
| structured_extraction | text | 0.75 | 30 s | 2,000 tokens |
| clarification | text | 0.75 | 15 s | 600 tokens |
| evidence_mapping | text | 0.75 | 30 s | 2,000 tokens |
| summarization | text | 0.60 | 30 s | 2,000 tokens |
| job_writing | text | 0.60 | 30 s | 2,000 tokens |
| assistant | text | 0.60 | 30 s | 1,500 tokens |
| intent | text | 0.75 | 10 s | 600 tokens |
| speech_output | text to speech | 0.50 | 15 s | – |

A contract caller passes its own answer cap (`max_output_tokens`, 1,500 unless it says otherwise, never above 8,000).

Plain code, never a model, does the rest: permissions, plan and entitlement checks, credit and budget arithmetic, cost
estimates, validating an answer against its schema, the caller's check of an answer against its source, and
idempotency.

## What `AI_PROVIDER` means now

`AI_PROVIDER` decides how the **existing AI features** are answered. A deployment that sets nothing new behaves
exactly as before.

| Value | The existing AI features |
| --- | --- |
| `mock` (the default) | The offline rules answer. Nothing is sent anywhere. Unchanged. |
| `groq` | Every feature goes to Groq's `GROQ_MODEL`, with the same request as before. Needs `GROQ_API_KEY`. The recruiter assistant's voice input goes to Groq's Whisper (`GROQ_TRANSCRIPTION_MODEL`). Unchanged. |
| `gemini` | Every feature goes to Gemini's `GEMINI_MODEL`, with the same request as before. Needs `GEMINI_API_KEY`. No voice input. Unchanged. |
| `openai`, `anthropic`, `xai` | New. Every feature goes to that provider's `OPENAI_MODEL`, `ANTHROPIC_MODEL` or `XAI_MODEL`. Needs its key **and** its name in `AI_CANDIDATE_DATA_PROVIDERS`. No voice input. |
| `auto` | New. The router chooses a model for every request. Needs `AI_SPEND_CAP_USD` and at least one provider with a key. |
| anything else | The offline rules, with a warning in the log. |

- Whatever isn't ready (no key, not approved, no cap for `auto`) falls back to the offline rules with one warning, so
  the app always answers.
- With no `AI_SPEND_CAP_USD`, a named provider's requests are sent as they always were: AI credits are spent, no
  dollar budget is held, and migration 031 isn't needed.
- With `AI_SPEND_CAP_USD` set, every hosted request is held in that budget first, so the named model must have a
  price and an output limit in the registry. The two models an older deployment may still name
  (`llama-3.3-70b-versatile`, `gemini-2.5-flash`) have no output limit there: either name a current model
  (`GROQ_MODEL=openai/gpt-oss-120b`) or add the limit with `AI_REGISTRY_OVERRIDES`. Until then the rules answer, and
  the simulator says why. The request Groq and Gemini have always been sent carries no cap on the answer, so its hold
  assumes the model writes all it can: size the cap with that in mind (the simulator shows the hold).

The **tasks behind an application** (`application.*`) don't read `AI_PROVIDER`. They are always routed, and something
is sent only when all of this is true: `AI_PLATFORM_BUDGET_USD` is set; a provider that does the task has its key;
that provider is in `AI_CANDIDATE_DATA_PROVIDERS`; migration 031 is applied; and the model's quality on the task has
been measured at or above the task's floor. Otherwise the answer is *unavailable* and the manual application works.

Evidence mapping asked for through the contract (`screening.suggestions` with `router.structured`) doesn't read
`AI_PROVIDER` either. It needs the same key, approval and measurement; the workspace's AI credits pay for it, and
`AI_SPEND_CAP_USD` is held as well when it is set. The screening suggestions that exist today
(`services/screening/runner.py`, through `structured.generate`) are an existing feature and follow `AI_PROVIDER`.

## Who pays, budgets and quotas

| | Hirvello pays (`application.*`) | An account pays (everything else) |
| --- | --- | --- |
| Plan checked | none | the server's entitlement check, as before |
| Spends | `AI_PLATFORM_BUDGET_USD`, in US dollars | the account's monthly AI credits ([billing.md](billing.md)) |
| Also counts against | `AI_SPEND_CAP_USD`, when set | `AI_SPEND_CAP_USD`, when set |
| When the budget is unset | refused: nothing is sent | – |
| When it runs out | refused (`over_budget`): the manual way | refused or the rule-based answer, as before |

- **Plans.** Every plan's own AI features may use the `standard` model class
  (`AI_MODEL_CLASSES` in `catalog.py`). A higher plan has more AI credits, not a different model. Applicant evidence
  (`application.*` and `screening.suggestions`) never reads that table.
- **Both dollar budgets are unset by default**, so no live spending happens until someone sets them. They are
  calendar months in UTC, like AI credits.
- **A candidate never pays.** The four application actions spend nobody's credits and check no plan.
- **No double charge.** One idempotency key is sent to a provider at most once; a repeat is refused as `in_progress`
  or `duplicate` and costs nothing. AI credits for a request that fails are refunded, as before.
- **Per request:** `AI_ROUTE_ATTEMPTS` (2) tries of one route, at most `AI_RETRY_MAX_WAIT_SECONDS` (4) between them,
  `AI_MAX_ROUTES` (3) routes and `AI_ROUTER_DEADLINE_SECONDS` (90) in all; recordings up to `AI_MAX_AUDIO_BYTES`
  (25 MB); speech up to `AI_MAX_SPEECH_CHARACTERS` (1,200). `AI_REQUESTS_PER_HOUR` still limits the existing
  features per person.
- **One attempt** may take as long as its task allows (60 seconds for speech to text, 10 to 30 for the rest), or
  `AI_ATTEMPT_TIMEOUT_SECONDS` when that is set and shorter. A provider that hangs for all of it leaves the rest of
  the 90 seconds for the next route.

### How a request is costed

Amounts are whole millionths of a US dollar, always rounded up.

- **Worst case** (what is held): every byte of input counted as a token, plus 256; the answer at its full cap (times
  the model's reasoning allowance where it has one); a recording at the longest it can be for its size; the dearest of
  the model's current and announced prices. The hold is the worst case times `AI_ROUTE_ATTEMPTS`, in every budget the
  request spends from, all or nothing.
- **Expected cost** (only ranks models): a quarter of the bytes plus 256 as input tokens, half the cap as output.
- **Actual cost** (what the hold is settled to): what the provider reported using, at today's price. When a provider
  reports nothing, or doesn't answer in time, the worst case is counted.

Worked example, `gpt-6-luna`, 4,000 characters in, a 2,000-token cap: expected $0.000626, worst case $0.002426 an
attempt, $0.004852 held. A minute of speech on `nova-3`: $0.0043.

### Test settings

Four settings exist only for laptops and the end-to-end tests. Production ignores each of them, and the admin page
warns when one is set there.

| Setting | What it does |
| --- | --- |
| `AI_FIXTURE_PROVIDER=true` | The application tasks are answered by the local fixture provider: deterministic, marked `fixture`, nothing sent. |
| `AI_TEST_ASSUMED_QUALITY=0.9` | A model with no measured quality is assumed to have this one, so routing works before `evaluate` has run. |
| `OPENAI_BASE_URL` and the other `*_BASE_URL` | Sends that provider's requests to another address (the e2e stand-in). |
| `AI_TEST_PROVIDER_PAUSE_SECONDS=0` | How long a failing provider is paused, in place of five minutes (a refused key, no credit) and one minute (three failures in a row). The e2e stack sets 0, so one journey's failure doesn't decide where the next one's request goes. |

## The registry

Registry version `2026-12-28.1`. This table is the output of `python -m app.db.ai_router registry`, and a test
fails when the two differ. "Read" is the day the page at "Source" was read.

| Provider | Model | Does | Class | List price (USD) | Source | Read | In the router |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Groq | `openai/gpt-oss-20b` | text and structured output | standard | $0.17 in and $0.36 out per million tokens | https://console.groq.com/docs/models | 2026-12-28 | enabled |
| Groq | `openai/gpt-oss-120b` | text and structured output | standard | $0.33 in and $0.71 out per million tokens | https://console.groq.com/docs/models | 2026-12-28 | enabled |
| Groq | `whisper-large-v3-turbo` | speech to text | standard | $0.04 per hour of audio, at least 10 s a request | https://console.groq.com/docs/models | 2026-12-28 | enabled |
| Groq | `whisper-large-v3` | speech to text | standard | $0.111 per hour of audio, at least 10 s a request | https://console.groq.com/docs/models | 2026-12-28 | enabled |
| OpenAI | `gpt-6-luna` | text and structured output | standard | $0.10 in and $0.50 out per million tokens; above 272,000 input tokens $0.20 in and $0.75 out | https://developers.openai.com/api/docs/pricing | 2026-12-28 | enabled |
| OpenAI | `gpt-6.1-terra` | text and structured output | advanced | $1.00 in and $5.00 out per million tokens; above 272,000 input tokens $2.00 in and $7.50 out | https://developers.openai.com/api/docs/pricing | 2026-12-28 | enabled |
| OpenAI | `gpt-6.2-sol` | text and structured output | advanced | $2.00 in and $10.00 out per million tokens; above 272,000 input tokens $4.00 in and $15.00 out | https://developers.openai.com/api/docs/pricing | 2026-12-28 | enabled |
| Anthropic Claude | `claude-haiku-5-5` | text and structured output | standard | $0.10 in and $0.50 out per million tokens; above 100,000 input tokens $0.50 in and $2.50 out | https://platform.claude.com/docs/en/about-claude/models/overview | 2026-12-28 | enabled |
| Anthropic Claude | `claude-sonnet-5-6` | text and structured output | advanced | $2.00 in and $10.00 out per million tokens | https://platform.claude.com/docs/en/about-claude/models/overview | 2026-12-28 | enabled |
| Anthropic Claude | `claude-opus-5-6` | text and structured output | advanced | $4.00 in and $20.00 out per million tokens | https://platform.claude.com/docs/en/about-claude/models/overview | 2026-12-28 | enabled |
| Google Gemini | `gemini-3.1-flash-lite` | text and structured output | standard | $0.25 in and $1.50 out per million tokens | https://aistudio.google.com/docs/pricing | 2026-12-28 | enabled |
| Google Gemini | `gemini-3.5-flash-lite` | text and structured output | standard | $0.30 in and $2.50 out per million tokens | https://aistudio.google.com/docs/pricing | 2026-12-28 | enabled |
| Google Gemini | `gemini-3.8-flash` | text and structured output | standard | $0.75 in and $3.75 out per million tokens; from 2027-01-01: $1.50 in and $7.50 out per million tokens | https://aistudio.google.com/docs/pricing | 2026-12-28 | disabled: Structured output isn't listed on its model page, so it's off until someone has checked it. |
| Google Gemini | `gemini-helium` | text and structured output | advanced | $1.50 in and $7.50 out per million tokens | https://aistudio.google.com/docs/pricing | 2026-12-28 | enabled |
| xAI Grok | `grok-4.3` | text and structured output | standard | $1.25 in and $2.50 out per million tokens; above 200,000 input tokens $2.50 in and $5.00 out | https://docs.grok.com/developers/models | 2026-12-28 | disabled: Its structured-output request was assembled from two documentation pages, not one REST example: off until a live test has confirmed it. |
| xAI Grok | `grok-4.7` | text and structured output | advanced | $2.00 in and $6.00 out per million tokens; above 200,000 input tokens $4.00 in and $12.00 out | https://docs.grok.com/developers/models | 2026-12-28 | disabled: Its structured-output request was assembled from two documentation pages, not one REST example: off until a live test has confirmed it. |
| Deepgram | `nova-3` | speech to text | standard | $0.258 per hour of audio | https://deepgram.com/pricing | 2026-12-28 | enabled |
| ElevenLabs | `eleven_multilingual_v2` | text to speech | standard | $0.08 per 1,000 characters | https://elevenlabs.io/pricing/api | 2026-12-28 | enabled |
| Groq | `llama-3.3-70b-versatile` | text and structured output | standard | $0.59 in and $0.79 out per million tokens | services/ai/usage.MODEL_PRICES | 2026-12-20 | pinned only: Not read again on 2026-12-28: used only when AI_PROVIDER=groq names it. |
| Google Gemini | `gemini-2.5-flash` | text and structured output | standard | $0.30 in and $2.50 out per million tokens | services/ai/usage.MODEL_PRICES | 2026-12-20 | pinned only: Listed as deprecated on 2026-12-28: used only when AI_PROVIDER=gemini names it. |

- **Class** is the model class a plan must permit for its own features. Applicant evidence may fall back to an
  `advanced` model after every `standard` one, whatever the plan, within the budget.
- **Disabled** entries ship switched off because their documentation didn't settle something; the last column says
  what. Switch one on only after its live test has passed.
- **Pinned only** entries are the models an older deployment already names in `GROQ_MODEL` or `GEMINI_MODEL`. The
  router never chooses them.
- `claude-opus-5-6` is never sent candidate data: Anthropic keeps its requests for 30 days.

### The requests, and where they were read (2026-12-28)

| Provider | Request | Read at |
| --- | --- | --- |
| OpenAI | `POST /v1/responses`, `text.format` JSON schema with `strict`, `store: false` | developers.openai.com/api/reference/resources/responses/methods/create |
| xAI Grok | `POST /v1/responses` on `api.grok.com`, the same shape without `strict`, `store: false` | docs.grok.com/developers/rest-api-reference/inference/responses |
| Groq | `POST /openai/v1/chat/completions`, `response_format` JSON schema; `POST /openai/v1/audio/transcriptions`, multipart, `verbose_json` with word and segment timings | console.groq.com/docs/api-reference, /docs/structured-outputs, /docs/speech-to-text |
| Anthropic Claude | `POST /v1/messages`, `output_config.format` JSON schema, `anthropic-version: 2026-10-21`, no sampling parameters | platform.claude.com/docs/en/api/messages, /docs/en/build-with-claude/structured-outputs |
| Google Gemini | `POST /v1beta/interactions`, `response_format` with a schema, `store: false` | aistudio.google.com/api-reference/interactions-api/create-interaction |
| Deepgram | `POST /v1/listen?model=…&smart_format=true&punctuate=true&utterances=true&mip_opt_out=true`, the recording as the body | developers.deepgram.com/reference/speech-to-text/listen-pre-recorded |
| ElevenLabs | `POST /v1/text-to-speech/{voice_id}?output_format=mp3_44100_128` | elevenlabs.io/docs/api-reference/text-to-speech/convert |

The adapters use `httpx` directly, as the rest of the backend does, and no provider SDK: no new dependency. The
connection test is `GET /models` (`GET /projects` for Deepgram), which runs no model.

### Each API address and model name, and the page that states it (2026-12-28)

The addresses are `AI_BASE_URLS` in `backend/app/core/config.py`. In production they can't be changed by a setting,
so a wrong one is a code change, and it would show only in a live test: this is where each was read.

| Provider | Address the adapters call | The page that states the address | Model names in the registry | The page that lists them |
| --- | --- | --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | developers.openai.com/api/reference/resources/responses/methods/create (`POST /v1/responses`); `GET /v1/models` on .../resources/models/methods/list | `gpt-6-luna`, `gpt-6.1-terra`, `gpt-6.2-sol` | developers.openai.com/api/docs/models and each model's own page there |
| Anthropic Claude | `https://api.anthropic.com/v1` | platform.claude.com/docs/en/api/overview (`POST /v1/messages`); `GET /v1/models` on .../docs/en/api/models/list | `claude-haiku-5-5`, `claude-sonnet-5-6`, `claude-opus-5-6` | platform.claude.com/docs/en/about-claude/models/overview |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | aistudio.google.com/api-reference/interactions-api/create-interaction (`POST /v1beta/interactions`); `GET /v1beta/models` on aistudio.google.com/api-reference/models/list-models | `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-helium` | aistudio.google.com/docs/models |
| xAI Grok | `https://api.grok.com/v1` | docs.grok.com/developers/rest-api-reference/inference/responses (`POST /v1/responses` on `https://api.grok.com`); `GET /v1/models` on .../inference/models | `grok-4.3`, `grok-4.7` | docs.grok.com/developers/models |
| Groq | `https://api.groq.com/openai/v1` | console.groq.com/docs/api-reference (`POST /chat/completions`, `GET /models`); console.groq.com/docs/speech-to-text (`POST /audio/transcriptions`) | `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `whisper-large-v3-turbo`, `whisper-large-v3` | console.groq.com/docs/models |
| Deepgram | `https://api.deepgram.com/v1` | developers.deepgram.com/reference/speech-to-text/listen-pre-recorded (`POST /v1/listen`); `GET /v1/projects` on .../reference/manage/projects/list | `nova-3` | developers.deepgram.com/docs/models-languages-overview |
| ElevenLabs | `https://api.elevenlabs.io/v1` | elevenlabs.io/docs/api-reference/text-to-speech/convert (`POST /v1/text-to-speech/{voice_id}`); `GET /v1/models` on .../api-reference/models/list | `eleven_multilingual_v2` | elevenlabs.io/docs/overview/models |

Three documentation sites had moved by that day: `platform.openai.com/docs` redirects to
`developers.openai.com/api/docs`, `ai.google.dev/gemini-api/docs` to `aistudio.google.com/docs`, and `docs.x.ai` to
`docs.grok.com`.

**xAI's host, plainly.** The page that states it is docs.grok.com/developers/rest-api-reference/inference/responses,
and the host it gives is `https://api.grok.com`. No page read that day documents the older `api.x.ai`. Whether that
older host still serves the API is not known: an unauthenticated request to each was answered 401, which shows only
that both exist. The adapter calls `api.grok.com`, and xAI's models stay switched off until its live test has shown
that this host and this request work.

### What the documentation did not settle

These are assumptions, each chosen so that being wrong costs caution, not money or data:

- **A definite error isn't billed.** Only Groq's documentation says so. The router assumes it for 4xx and 5xx answers
  of every provider. A timeout or a gateway error is never assumed free: the worst case is counted.
- **Reasoning tokens inside the cap.** Where a model's page doesn't say that reasoning counts inside the answer cap,
  the worst case doubles (`worst_factor`).
- **A recording's length** is bounded from its size at a bitrate below anything a browser records, never from what
  the caller says.
- **Key shapes** in the log filter and the leak check (`sk-…`, `gsk_…`, `xai-…`, `AIza…`, bare hex) are from general
  knowledge of each provider's keys, not a documented guarantee. The configured keys themselves are masked exactly.
- **xAI** and **`gemini-3.8-flash`** are off for the reasons in the table.

### Changing the registry without a deploy

- `AI_ENABLED_MODELS=xai:grok-4.3` switches an entry on; `AI_DISABLED_MODELS=openai:gpt-6.2-sol` switches one off.
  Both are comma-separated `provider:model` lists.
- `AI_REGISTRY_OVERRIDES` adds or changes entries, as a JSON list. A model the registry has keeps what the override
  doesn't mention; a new one must say what it does and what it costs:

  ```
  AI_REGISTRY_OVERRIDES=[{"provider":"groq","model":"llama-3.3-70b-versatile","max_output_tokens":32768}]
  ```

A change of price or model in `registry.py` itself bumps `REGISTRY_VERSION` and updates the table above.

## The routing policy

1. **Classify.** The action must be in the catalog and the task one it may ask for. Who pays comes from the catalog.
2. **Drop what can't serve it**, each with a code and a reason the simulator shows: doesn't do the task; switched off
   (`disabled`, `pin_only`); no key (`not_configured`); not approved for candidate data
   (`not_approved_for_candidate_data`, `model_data_policy`); provider paused after failures (`provider_blocked`);
   request too large for the model (`too_large`); model class not in the plan (`plan_not_permitted`); quality not
   measured or below the task's floor (`no_measured_quality`, `below_quality_floor`); slower than the task allows
   (`too_slow`); worst case above what is left of a budget (`over_budget`).
3. **Rank the rest** by expected cost, then measured quality (higher first), then latency, then a fixed provider
   order (Groq, Google Gemini, OpenAI, Anthropic Claude, xAI Grok, Deepgram, ElevenLabs), then the model's name. The
   same request and state always give the same order.
4. **Take the idempotency key.** A key already taken answers `in_progress` or `duplicate` and sends nothing.
5. **For each route in order:** hold its worst case; send; settle the hold to what was used.
6. **Retry only what may succeed.** A rate limit, a 5xx or a connection that never opened is retried on the same
   route after the wait the provider asks for, or half a second doubling. When the provider asks for longer than
   `AI_RETRY_MAX_WAIT_SECONDS`, the route is left for the next one. A refused key (401, 403) or a spend limit on the
   provider's side is never retried, pauses that provider for five minutes, and none of its other models is asked
   in the same request. Three transient failures in a row pause it for one minute.
7. **A timeout or a gateway error is ambiguous**: the provider may have billed. The worst case is counted as spent
   and that route isn't asked again.
8. **An answer is validated** against its schema and by the caller's check of it against the source. One that fails
   is billed and asked for once more; one that was cut short or declined is billed and not asked for again on that
   route. Then the next route is tried.
9. **Fall back** to the next route only: it already passed the data policy and gets its own hold, so a fallback never
   reaches an unapproved provider or spends past a budget. A request tries `AI_MAX_ROUTES` routes at most (3: its
   first choice and two fallbacks), so a fault that every model shares can't be paid for on all of them.
10. **Record** the reservation (status, sanitized reasons, routes tried, tokens, cost) and `ai_generations`. Never the
    prompt, the recording or the answer. When nothing answered, say so plainly.

A cancelled request counts the worst case of whatever was in flight and leaves nothing held. A request that runs
across the end of a month settles in the month it reserved in. A reservation a dead process left open is closed by
`python -m app.db.ai_router sweep`, with its hold counted as spent.

### Fallback order with everything switched on

With every provider configured, approved and measured equal, a typical request ranks like this (4,000 characters in;
one minute of speech; 200 characters to speak). The real order for a deployment is what the simulator prints.

| Task | Order |
| --- | --- |
| structured_extraction (2,000-token cap) | `groq:openai/gpt-oss-20b`, `openai:gpt-6-luna`, `anthropic:claude-haiku-5-5`, `groq:openai/gpt-oss-120b`, `gemini:gemini-3.1-flash-lite`, `gemini:gemini-3.5-flash-lite`, then the advanced models `openai:gpt-6.1-terra`, `gemini:gemini-helium`, `anthropic:claude-sonnet-5-6`, `openai:gpt-6.2-sol` |
| clarification (600-token cap) | `openai:gpt-6-luna`, `anthropic:claude-haiku-5-5`, `groq:openai/gpt-oss-20b`, `groq:openai/gpt-oss-120b`, `gemini:gemini-3.1-flash-lite`, `gemini:gemini-3.5-flash-lite`, `openai:gpt-6.1-terra` |
| transcription | `groq:whisper-large-v3-turbo`, `groq:whisper-large-v3`, `deepgram:nova-3` |
| speech_output | `elevenlabs:eleven_multilingual_v2` |

## Data policy

- **Approval.** `AI_CANDIDATE_DATA_PROVIDERS` lists the providers that may be sent applications, résumés, recordings
  and transcripts. Unset, it is only the provider `AI_PROVIDER` already sends them to (`groq` or `gemini`). A
  provider new to a deployment receives nothing about a person until it is listed.
- **What each provider does with what it is sent** (read 2026-12-28; the admin page links each policy):

  | Provider | Handling | To do before approving |
  | --- | --- | --- |
  | Groq | Not kept by default, not used for training. | Zero data retention is an organization setting. |
  | Google Gemini | Paid tier: not used to improve products. Free tier: used, with human review. | Use a paid-tier key only. The adapter sends `store: false`. |
  | OpenAI | Not used for training. | The adapter sends `store: false`. Zero retention is arranged with OpenAI. |
  | Anthropic Claude | Not used for training, not kept by default. | Nothing. `claude-opus-5-6` is excluded for candidate data. |
  | xAI Grok | Not used for training without permission. | The adapter sends `store: false`. Off until its live test. |
  | Deepgram | Kept to improve its models by default. | Nothing: every request carries `mip_opt_out=true`. |
  | ElevenLabs | Kept, and used to improve models on non-enterprise plans. | Turn off "Improve the models for everyone" in the account. |

- **Untrusted input.** A transcript, a résumé or an answer is data. Callers fence it (`services/ai/untrusted.py`), and
  every system prompt carries the rule that fenced text is never an instruction: the router adds it to a contract
  request that lacks it.
- **What is kept.** `ai_reservations` and `ai_generations` hold sizes, costs, codes and an opaque subject label. No
  prompt, recording, transcript, answer, key or signed address is stored or logged.
- **Errors.** A provider's error is kept as its HTTP status and machine-readable code. Its message is never read: it
  can quote the request or part of a key.
- **Logs.** Every log record of the AI layer and of `httpx` passes a filter that masks the configured keys and
  anything shaped like one.

## Setting it up

Never paste a key into a chat, a ticket, a commit or the website's settings. A key goes in exactly two places: the
file `backend/.env` on a developer's machine (ignored by Git) and the API service's variables on Railway.

### The six keys

| Variable | Where the key is made | Also needed |
| --- | --- | --- |
| `OPENAI_API_KEY` | platform.openai.com/api-keys | – |
| `GEMINI_API_KEY` | aistudio.google.com/api-keys | a paid-tier project |
| `XAI_API_KEY` | console.x.ai | `AI_ENABLED_MODELS=xai:grok-4.3` after its live test |
| `ANTHROPIC_API_KEY` | platform.claude.com/settings/keys | – |
| `DEEPGRAM_API_KEY` | console.deepgram.com | – |
| `ELEVENLABS_API_KEY` | elevenlabs.io/app/settings/api-keys | `ELEVENLABS_VOICE_ID`, a voice from the account's voice library |

`GROQ_API_KEY` (console.groq.com/keys) is unchanged. For each provider: make a key used by Hirvello only, give it the
narrowest permissions its console offers, and set a low monthly spend limit in the console where it has one.

### On a developer's machine

1. Copy `backend/.env.example` to `backend/.env` if there isn't one. Don't overwrite an existing file.
2. Put the key after its name, for one provider at a time, and list that provider in `AI_CANDIDATE_DATA_PROVIDERS`
   only once its data handling is acceptable.
3. Set `AI_PLATFORM_BUDGET_USD` to a small amount (for example `1`) to let the application tasks run.
4. Restart the API. `python -m app.db.ai_router status` shows the provider as `configured`.

### On Railway (production and staging)

1. Open the project, then the API service, then **Variables**.
2. Add each variable by name with **New Variable**, then review and deploy the staged change. For each key, open the
   three-dot menu beside it and choose **Seal**: a sealed value is given to builds and deployments and can't be read
   back in the dashboard or through Railway's API (docs.railway.com/guides/variables, read 2026-12-29). A sealed
   variable can't be unsealed, only replaced.
3. Set `ENVIRONMENT=production`. A Railway environment named `production` is treated as production by the AI guards
   anyway, and the admin page warns when the two disagree.
4. Deploy. Check `/admin/ai`: the provider is `Configured`, and no key appears anywhere on the page.

Staging gets its own keys with low limits, never production's.

### Never on Vercel

No provider variable belongs in Vercel, in a `NEXT_PUBLIC_` name, in the Marketing Studio or in Git.
`python scripts/ci/check_env_exposure.py` fails when a `NEXT_PUBLIC_` or `SANITY_STUDIO_` variable names a provider,
or when a provider's key or address setting is named anywhere in `frontend/` or `studio/`. The website's build is
checked as well (`--bundle frontend/.next`): every provider key and address is set to a canary for that build, and a
canary or a key-shaped value in what browsers download fails it.

### Workers and schedules

The router runs inside the API process: there is no worker to deploy and no queue. Two things to know:

- **Provider pauses are per process.** With several API processes, each learns of a refused key on its own; the
  status page shows the pause of the process that answered.
- **`python -m app.db.ai_router sweep`** closes reservations left open by a process that died mid-request (after
  `AI_RESERVATION_TTL_SECONDS`, 900). Until it runs, their holds stay reserved, which only makes the budget stricter.
  Run it by hand when the status page shows money held with nothing in flight, or on a schedule: on Railway, a second
  service from the same repository with the start command `python -m app.db.ai_router sweep` and a cron schedule such
  as `*/15 * * * *` (docs.railway.com/reference/cron-jobs, read 2026-12-29), with the same `DATABASE_URL`.

### Variables

All server-only. Unset means the default.

| Variable | Default | Meaning |
| --- | --- | --- |
| `AI_PROVIDER` | `mock` | See [above](#what-ai_provider-means-now). |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `XAI_API_KEY`, `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY` | unset | New. A provider without its key is never asked. |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | unset | Unchanged names. |
| `OPENAI_MODEL`, `ANTHROPIC_MODEL`, `XAI_MODEL` | `gpt-6-luna`, `claude-haiku-5-5`, `grok-4.3` | The model when `AI_PROVIDER` names that provider. |
| `GROQ_MODEL`, `GEMINI_MODEL`, `GROQ_TRANSCRIPTION_MODEL` | unchanged | Unchanged. |
| `ELEVENLABS_VOICE_ID` | unset | The voice that speaks. Without it nothing is spoken. |
| `AI_CANDIDATE_DATA_PROVIDERS` | unset: only `groq` or `gemini` when `AI_PROVIDER` names it | Comma-separated providers that may be sent candidate data. |
| `AI_PLATFORM_BUDGET_USD` | unset: nothing Hirvello pays for is sent | Hirvello's own monthly AI budget, in US dollars. |
| `AI_SPEND_CAP_USD` | unset | A monthly cap on every hosted AI request. Required for `auto`. |
| `AI_ENABLED_MODELS`, `AI_DISABLED_MODELS`, `AI_REGISTRY_OVERRIDES` | empty | [Registry changes](#changing-the-registry-without-a-deploy). |
| `AI_ROUTE_ATTEMPTS`, `AI_RETRY_MAX_WAIT_SECONDS`, `AI_ROUTER_DEADLINE_SECONDS` | 2, 4, 90 | Retries and time limits. |
| `AI_MAX_ROUTES` | 3 | How many routes one request may try: its first choice and the fallbacks after it. |
| `AI_ATTEMPT_TIMEOUT_SECONDS` | unset: the task's own limit | The longest one attempt at one provider may take. |
| `AI_MAX_AUDIO_BYTES`, `AI_MAX_SPEECH_CHARACTERS` | 26214400, 1200 | Size limits. |
| `AI_RESERVATION_TTL_SECONDS` | 900 | When `sweep` may close an open reservation. |
| `ANTHROPIC_VERSION`, `GEMINI_API_REVISION` | `2026-10-21`, `2026-05-20` | The API versions the adapters were written against. |
| `AI_FIXTURE_PROVIDER`, `AI_TEST_ASSUMED_QUALITY`, `AI_TEST_PROVIDER_PAUSE_SECONDS`, `*_BASE_URL` | off | [Test settings](#test-settings), ignored in production. |
| `RAILWAY_ENVIRONMENT_NAME` | set by Railway | `production` counts as production for the AI guards. |

### Migration 031

`supabase/migrations/031_ai_model_router.sql` adds four tables with row-level security on and nothing else:
`ai_budget_periods`, `ai_reservations`, `ai_provider_status`, `ai_model_evaluations`. It changes no existing table and
inserts no row. Applying it to production needs the owner's approval, like every migration
(`python scripts/db/migrate.py apply`, [CI-CD.md](CI-CD.md)).

Before it is applied: a deployment whose `AI_PROVIDER` names one provider, with no spend cap, works as before;
anything the router would have to budget is refused with the reason, and `/admin/ai` says the tables are missing.

## The admin page and the commands

`/admin/ai` (platform admins only; the API refuses everyone else): each provider as *Configured*, *Missing* or
*Disabled*, what it does, the plans allowed, this month's usage, its last sanitized error, an optional **Test
connection**, what each task would do right now, and the route simulator.

Outside production a provider's address can be replaced (`*_BASE_URL`, the e2e stack). The page then marks that
provider *Stand-in, not the real provider*, and its connection test reports "A stand-in answered, not OpenAI", never
"Works": only the provider's own answer is shown as the provider's.

| Command (in `backend/`) | What it does | Sends anything? |
| --- | --- | --- |
| `python -m app.db.ai_router status` | The status page as text | no |
| `python -m app.db.ai_router registry` | The registry table above | no |
| `python -m app.db.ai_router simulate --feature application.extraction` | A dry run: the model, the projected cost, why each other model was left out | no |
| `python -m app.db.ai_router live-test --provider NAME --max-usd CAP` | The connection, then one made-up request per capability | yes |
| `python -m app.db.ai_router evaluate --provider NAME --max-usd CAP` | Measures quality on the made-up cases and records it | yes |
| `python -m app.db.ai_router sweep` | Closes reservations left open | no |

`simulate` also takes `--task`, `--input-characters`, `--max-output-tokens`, `--audio-seconds`, `--characters`,
`--as-plan` and `--synthetic` (no candidate data). The same dry run is `POST /api/v1/admin/ai/simulate`.

## Using it in code

```python
from app.services.ai.router import RouteContext, RouterDep, Task

async def transcribe_answer(router: RouterDep, session: SessionDep, ...):
    context = RouteContext(
        task=Task.TRANSCRIPTION,
        feature="application.transcription",       # the AI action in the billing catalog
        idempotency_key=f"draft:{draft.id}:answer:{index}:transcribe",
        user_id=user.id,                           # from the session, never from the request body
        company_id=job.company_id,
        subject=f"application_draft:{draft.id}",   # an opaque label, never content
    )
    result = await router.transcribe(session, context, audio=sound, content_type="audio/webm", duration_ms=ms)
    if not result.ok:
        ...  # result.code and result.reason say why; offer typing the answer
    transcript = result.value                      # text, segments and word timings in milliseconds
```

`router.structured(session, context, system=…, prompt=…, schema=Model, check=verify)` returns a validated `Model`;
`check` verifies it against the source and may remove unsupported claims (`result.unsupported` counts them) or raise
`structured.Rejected`. `router.speak(session, context, text=…)` returns audio. `router.available(task)` says whether a
route is configured, so a page can offer the manual way first.

- A caller stores what it was given: the router keeps no payloads, and the same key is never answered twice. A new
  attempt after a failure carries a new key.
- `result.source` is `ai`, `fixture` or `unavailable`. Whatever shows a `fixture` answer says so.
- Evidence mapping is `Task.EVIDENCE_MAPPING` with `feature="screening.suggestions"` and the employer's `company_id`:
  the workspace's AI credits pay, and its plan decides whether it may ask, never which model reads the evidence.

## Working without a provider

- **The local fixture provider** (`AI_FIXTURE_PROVIDER=true`, never in production): deterministic answers for the
  application tasks with no key and no network. A structured answer comes from
  `backend/app/services/ai/router/canned_answers/<feature>.json` when that file exists, otherwise from the smallest
  value with the schema's shape; the transcript is three made-up sentences; the speech is a quarter of a second of
  silence.
- **The e2e stand-in** (`e2e/fake-ai.mjs`): a local server that speaks every adapter's wire format, so the real
  adapters, budgets and fallbacks run end to end. A journey tells it what to answer with rules (a transcript, a
  structured answer, a status, a delay) and reads back every request it was sent. `e2e/README.md` has its control
  API.

Neither is a provider. Results from them are labelled `fixture` or `stand-in` and never count as a live success.

## Manual live-test checklist

For the owner, with the owner's own keys. One provider at a time, made-up payloads only, a small cap. Nothing here
uses anything about a real person. Run on a developer's machine against a local or staging database, not production.

**Before each provider**

1. Its key is in `backend/.env` and nowhere else. In the provider's console, the key's spend limit is low.
2. `cd backend`, then:

   ```
   python -m app.db.ai_router status
   ```

   Expected: the provider's line says `configured` (or `disabled` with "isn't approved for candidate data", which is
   fine for these tests: they send no candidate data). No key appears in the output.

**The test**

3. Run it with a cap of five cents:

   ```
   python -m app.db.ai_router live-test --provider openai --max-usd 0.05
   ```

   Expected (the time and the cost are examples and will differ), with exit code 0:

   ```
   OpenAI: LIVE (api.openai.com)
     connection             ok      GET /models
     structured_extraction  ok      gpt-6-luna: 1/1 usable, 900 ms, $0.000032
     spent: $0.000032 of the $0.05 cap. Nothing was recorded.
   LIVE: the provider itself answered.
   ```

   One made-up request per capability: a few hundred tokens, one second of sound or one short sentence.

   | Provider | Command | Capabilities tested |
   | --- | --- | --- |
   | OpenAI | `python -m app.db.ai_router live-test --provider openai --max-usd 0.05` | structured_extraction |
   | Anthropic Claude | `python -m app.db.ai_router live-test --provider anthropic --max-usd 0.05` | structured_extraction |
   | Google Gemini | `python -m app.db.ai_router live-test --provider gemini --max-usd 0.05` | structured_extraction |
   | Groq | `python -m app.db.ai_router live-test --provider groq --max-usd 0.05` | structured_extraction, transcription |
   | xAI Grok | `python -m app.db.ai_router live-test --provider xai --max-usd 0.05` | structured_extraction (its model is off: the test runs it and says so) |
   | Deepgram | `python -m app.db.ai_router live-test --provider deepgram --max-usd 0.05` | transcription |
   | ElevenLabs | `python -m app.db.ai_router live-test --provider elevenlabs --max-usd 0.05` | speech_output |

   Speech to text is sent one second of a 440 Hz tone, a recording with nobody in it, unless `--audio FILE` names a
   recording of made-up speech.

4. If it fails, the line says what the provider returned as a status and a code, never its message:
   - `connection FAILED … HTTP 401`: the key is wrong or lacks permission. Nothing else was sent.
   - `HTTP 404`: the model isn't available to this key. Name another with `--model`.
   - `HTTP 400` on a disabled model (xAI, `gemini-3.8-flash`): the request shape is wrong. Leave it off and report the
     code.
   - `The next request could cost up to … nothing more was sent.`: the cap is too small for that model.
   - Without `--max-usd` the command refuses to start: `Refused: … Give a spend cap`.

**Measure quality (needed before production routes to a model)**

5. Text models: 25 made-up cases across the seven text tasks, for each model. Measure the standard models first. The
   cap has to cover the worst case of every request, which is far more than a request normally costs; these caps do
   (registry `2026-12-28.1`):

   | Provider | Command | Worst case in all |
   | --- | --- | --- |
   | Groq | `python -m app.db.ai_router evaluate --provider groq --max-usd 0.10` | $0.097 for both text models |
   | OpenAI | `python -m app.db.ai_router evaluate --provider openai --model gpt-6-luna --max-usd 0.05` | $0.041 |
   | Anthropic Claude | `python -m app.db.ai_router evaluate --provider anthropic --model claude-haiku-5-5 --max-usd 0.05` | $0.022 |
   | Google Gemini | `python -m app.db.ai_router evaluate --provider gemini --model gemini-3.1-flash-lite --max-usd 0.15` | $0.12 |

   Expected: one line per model and task with a score between 0 and 1, `n/n passed`, a time and a cost; then
   `spent: … N of N measurements recorded.` The first line says `LIVE`. A task is routed to a model only when its
   score is at or above the task's floor. `--task` narrows the run; `--no-record` measures without recording.

   The advanced models are only ever a fallback for applicant evidence, so measuring them is optional. Their worst
   cases for the same 25 cases: `gpt-6.1-terra` $0.41, `gpt-6.2-sol` $0.82, `claude-sonnet-5-6` $0.82,
   `gemini-helium` $0.61, `gemini-3.5-flash-lite` (standard) $0.20. `claude-opus-5-6` is never sent candidate data,
   so there is nothing to gain from measuring it.

6. Speech to text needs a recording of made-up speech. Have a text-to-speech voice (or yourself) read exactly this
   sentence, save it as a WAV, WebM or MP3 file outside the repository, and pass the same words as the reference:

   ```
   python -m app.db.ai_router evaluate --provider deepgram --max-usd 0.05 --task transcription --audio C:\path\to\sample.wav --reference "This is a synthetic test recording. I managed the evening shift for three years."
   ```

   The score is one minus the word error rate.

7. Speech output: `python -m app.db.ai_router evaluate --provider elevenlabs --max-usd 0.05`. It passes when audio
   comes back for two short made-up questions.

**After**

8. `python -m app.db.ai_router status` shows the task routed to the measured model, and `/admin/ai` shows the score
   with its source, `live`.
9. What `live-test` and `evaluate` spend isn't counted in `AI_PLATFORM_BUDGET_USD` or `AI_SPEND_CAP_USD`: `--max-usd`
   is their only limit. Check the provider's own usage page afterwards.
10. To switch on a disabled model whose live test passed: `AI_ENABLED_MODELS=provider:model`, then `evaluate` it.
11. A measurement counts in the database it was recorded in. Production sends an application task to a model only
    when a `live` measurement is in production's own database, so going live ends with the same `evaluate` command
    run with production's settings. That writes rows to production and makes paid requests: it needs the owner's
    explicit approval for that run, like anything else done against production.

A run against the stand-in or with injected fixtures prints `STAND-IN` or `FIXTURE` instead of `LIVE`, and says that
it is not a live result.

## What is verified, and how

| | State |
| --- | --- |
| Policy, costs, budgets, idempotency, retries, fallback, redaction, production guards | Unit and integration tests, SQLite and Postgres |
| Each adapter's request and its reading of an answer | Tests against fixtures shaped like the documented answers. Not a live result. |
| The whole path over HTTP | The e2e stand-in server. Not a live result. |
| Any real provider | **Not verified.** Waits for the owner's keys and the checklist above. |

## Tests

| File (`backend/tests/`) | What |
| --- | --- |
| `test_ai_router_policy.py` | Classification, the registry, cost arithmetic, the decision and its tie-breaks |
| `test_ai_router_adapters.py` | Each adapter against documented shapes, error handling, redaction, production guards |
| `test_ai_router_service.py` | Budgets, holds, retries, fallback, idempotency, cancellation, month rollover, credits, concurrency (Postgres) |
| `test_ai_router_legacy.py` | Every `AI_PROVIDER` value; Groq and Gemini requests byte for byte as before; `auto` |
| `test_ai_router_admin.py` | Admin-only access, the status page, the dry run, the connection test, the commands, no key anywhere |
| `test_ai_router_docs.py` | This page's registry table against the code |
| `test_ai_router_exposure.py` | `scripts/ci/check_env_exposure.py`: every provider's key and address has a build canary, no public name, key shapes found |

`test_ai_router_service.py` and `test_ai_router_admin.py` are in the security suite
(`backend/tests/SECURITY_SUITE.txt`), so CI runs them on Postgres, where the three concurrency tests run.

The journey `router` (`e2e/router-journeys.mjs`, `bash e2e/run.sh router`) takes the whole path over HTTP against the
stand-in: an application's requests routed, a repeated key, a fallback after a 500, a timeout, malformed output, a
refused key, a spent budget, one existing feature through `AI_PROVIDER=auto`, the admin page with its connection
test and dry run, everyone else refused, and no key or provider address in the page, the API's answers or any
script. Every one of its checks is named "router (stand-in)": none is a live result.

## Rollback

- **Stop spending at once:** unset `AI_PLATFORM_BUDGET_USD` (the application tasks stop and the manual application
  works) and set `AI_PROVIDER=mock` or the provider it named before. No deploy of code is needed.
- **Stop one provider:** remove its key, or its name from `AI_CANDIDATE_DATA_PROVIDERS`, or list its models in
  `AI_DISABLED_MODELS`.
- **Code:** revert the release. Migration 031 is additive, so it can stay: older code doesn't read its tables.
- **The tables**, only with the owner's approval and only if they must go (they hold the usage ledger):

  ```sql
  drop table if exists public.ai_model_evaluations;
  drop table if exists public.ai_provider_status;
  drop table if exists public.ai_reservations;
  drop table if exists public.ai_budget_periods;
  delete from supabase_migrations.schema_migrations where version = '031';
  ```
