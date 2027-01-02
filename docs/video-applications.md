# Applying by describing your experience

A candidate can apply to a job by describing work they have done: a short video, a voice recording or a written
answer, beside the résumé form, which stays. Hirvello turns the answer into work examples the candidate checks and
corrects, asks at most three short follow-up questions about facts the answer left out, and freezes what they send.
Recruiters review that material against the job's approved criteria without watching anything: recordings stay
closed unless a person shortlists the applicant, a recruiter asks, and the candidate agrees.

Interviewing is a separate, later step. Nothing here is an interview, a test or a quiz, and nothing in it rates how a
person speaks, looks or sounds.

Code: `backend/app/services/intake/` (drafts, media, the reading pipeline, follow-up questions, submission, access to
recordings, retention), `backend/app/services/evidence/support.py` (how a statement supports a criterion),
`backend/app/services/screening/evidence.py` (the recruiter's view), `backend/app/integrations/media_storage.py`,
`backend/app/db/media.py` (the operators' command line); `frontend/components/apply/`, `components/media/`,
`components/screening/{EvidenceReview,CompareView,GuidedSwitch}.tsx`, `components/candidate/{SubmissionCard,
CareerExamples}.tsx`, `lib/{intake,recording,evidence-review}.ts`. Migration `032_guided_applications.sql`.

Small Business jobs can instead ask applicants **the employer's own questions**, answered on video on one page
(below, "Small Business: the employer's own questions"): `backend/app/services/questions/` (library, safeguards,
versions, Bobby's suggestions), `backend/app/services/video_apply/`, `backend/app/api/{application_questions,
video_apply}.py`; `frontend/components/apply/{VideoApply,QuestionRecorder,VideoReview}.tsx`,
`components/hire/{QuestionsEditor,VideoAnswers}.tsx`, `lib/{video-apply,application-questions}.ts`. Migrations
`033_application_questions.sql` and `034_application_self_identification.sql`.

## Switching it on

Off by default. With it off no route offers it, no job shows it, and nothing changes for anyone.

| Setting | Default | What it does |
| --- | --- | --- |
| `VIDEO_APPLICATIONS_ENABLED` | `false` | The feature as a whole. Server only. |
| `MEDIA_STORAGE` | `local` | Where recordings are kept: `local` (a folder; development, tests, e2e; never in production) or `supabase` (a private bucket). |
| `MEDIA_STORAGE_DIR` | `./media_storage` | The folder, for `local`. |
| `MEDIA_BUCKET` | `application-media` | The private bucket, for `supabase`. Reached with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from the backend only. |
| `MEDIA_MAX_SECONDS`, `MEDIA_MAX_VIDEO_MB`, `MEDIA_MAX_AUDIO_MB` | 180, 60, 12 | Limits on one recording. |
| `MEDIA_RETENTION_DAYS`, `SUBMISSION_RETENTION_DAYS`, `DRAFT_RETENTION_DAYS`, `ORPHAN_UPLOAD_HOURS`, `MEDIA_GRANT_DAYS` | 180, 730, 14, 24, 14 | Retention and how long a candidate's approval lasts (below). |

It is on (`settings.guided_applications_on`) when the flag is true and a store is usable: `supabase` with its
settings, or `local` outside production. `python -m app.db.media status` says which.

Per job, a recruiter turns it on in Screening ("Applicants can describe their experience"), and only once the job's
criteria are approved: the switch waits for them, because every applicant to a job version is read against the same
approved criteria. API: `PUT /jobs/{id}/guided-applications {"enabled": true}`.

The AI steps (turning a recording into text, reading examples out of an answer, wording a follow-up question) go
through the model router (`docs/ai-router.md`). When no provider qualifies (none configured, the budget spent, every
route failed, an answer that doesn't check out), the candidate is told plainly and adds their examples themselves:
the application never depends on a model.

### Going live (the owner's decisions, in this order)

1. Migration 031 (the router's ledger), then 032, then 033 (application questions), then 034 (self-identification),
   on the environment's database. Both must be in place before the flag goes on. With the flag off nothing reads
   033's table, and the only code that touches the demographic answers 034 widens is a video application's submit.
2. `MEDIA_STORAGE=supabase` and `python -m app.db.media ensure-bucket` (creates the bucket, private).
3. A provider for transcription and for structured reading, approved for applicant data
   (`AI_CANDIDATE_DATA_PROVIDERS`), with a live quality measurement recorded (`docs/ai-router.md`, live-test checklist).
4. The retention periods agreed (they are hiring records: the employer's and the law's to say), and
   `python -m app.db.media sweep` on a scheduler.
5. The consent and retention wording read by whoever answers for privacy. Its version is `CONSENT_VERSION` in
   `services/intake/drafts.py`; every draft and approval records the version it was given under.
6. `VIDEO_APPLICATIONS_ENABLED=true` on the API, then one job switched on.

### Rollback

Set `VIDEO_APPLICATIONS_ENABLED=false`: the next request offers nothing, the candidate routes answer 404, and the
résumé form is what every job shows. Applications already sent stay ordinary applications in the pipeline, with
their frozen material. Migration 032 is additive (new tables, new nullable columns, one column with a default) and
needs no reversal; removing it later is an expand-and-contract change of its own.

## The candidate's side

1. **Choose how to apply**: a short video, a voice recording, a written answer, or the résumé form. A résumé is
   optional with the first three. Consents are separate and explicit: having the answer read with the help of an AI
   service (always), being recorded (video and voice), and, later and only if asked, sharing the recording with an
   employer. "What happens to my answer" explains processing, who sees what and how long things are kept.
2. **Record or write.** The camera or microphone starts only when asked for. A live preview (muted), a timer
   against the limit, stop, play back, record again, cancel. A refused permission says how to allow it and offers
   another way to answer. Nothing is uploaded until "Use this recording".
3. **Upload.** In 2 MiB parts, each retried up to five times with a growing wait; offline is said plainly and the
   recording kept in the page for Try again. The server checks each file's real type from its first bytes, its size
   and its duration from the container, and that it belongs to this candidate and draft.
4. **Reading.** The recording becomes text with timestamps; work examples are read from it into typed fields (title,
   role, employer, period, situation, what they did themselves, tools, result, how it was measured, a link). Every
   example must quote the answer exactly; anything that doesn't is dropped and the page says how many were. The
   answer reaches the model fenced as data, never as instructions. Progress is shown; a refresh, a second tab or a
   double click doesn't start a second reading.
5. **Follow-up questions**: zero to three, one at a time, only for a missing fact the job needs: their own part in
   work credited to a team, or how a stated result was measured. Skip, "I don't know or can't share" and a typed
   reply are all fine; nothing is guessed in their place, and a question they declined isn't asked again, in this
   application or a later one. A model may only reword a question; a wording that asks for numbers, quizzes, or
   touches anything personal is refused and the plain question stands.
6. **Check what will be sent.** Every field says whose words it is (from the answer, a reply, typed by them, from
   their career profile). A correction keeps what was read beside it, with "Put it back". Examples can be left out,
   added by hand, or the whole answer skipped in favour of filling in examples by hand.
7. **Send.** Needs a tick that they checked the details. Sending twice (a double click, two tabs, a retry) makes one
   application. What was sent is frozen as a versioned snapshot; the candidate portal shows exactly that, its status,
   and lets them withdraw it or delete their recording.

Drafts live on the server (one per candidate and job), save as they type, when the page is hidden, and when the
connection comes back, and open where they were left. A **career profile** keeps the examples a candidate confirmed
in earlier applications; a later application offers to start from it, brings in the examples that relate to the job
already ticked, and asks only for what is still missing. It is theirs alone to change or delete.

## Evidence

Read by fixed rules (`services/evidence/support.py`), against the job's approved criteria version, the same for
every applicant to that version. A row per criterion (`application_evidence`):

| Field | |
| --- | --- |
| `criterion_id`, `criteria_version_id`, `position` | which requirement, in which approved version |
| `statement`, `context`, `individual_action`, `tools`, `outcome`, `metric` | the candidate's own account, as sent; nullable |
| `source_type`, `source_id` | transcript, typed answer, a reply to a question, an entry they typed, a résumé, accepted material |
| `excerpt`, `span_start`/`span_end` or `document_location`, `t_start_ms`/`t_end_ms` | the exact passage, where it is, and when in the recording |
| `candidate_corrected`, `unresolved_gaps` | whether they corrected it before sending; what is still not stated |
| `support_level`, `mapped_by`, `match` | below; `rules` or `ai` |

Support levels, in words, never a score: **no information** (unknown, not a no), **mentioned only**, **described
with an example**, **artifact supplied** (a link alone doesn't show who made the work), **independently verified**.
The last exists only as a row in `evidence_verifications`, recorded by an authorised reviewer with how they checked.
A row can't claim it, and the database refuses an excerpt without a source or a "no information" row with one.

The rules: a recognised skill counts only where it is named; other words also count in another form ("cache" for
Caching). A list of tools or skills is a mention. A concrete example supports what it shows. So a résumé that lists
Redis four times is "mentioned only"; "I added Redis caching and median latency went from 500 ms to 300 ms" shows
caching and Redis with their own part, the team's result and the measurement told apart, self-reported; a caching
example that never says "Redis" supports Caching and leaves Redis at no information. Counts of words, prestige of a
college or an employer's name decide nothing. A model may suggest a mapping; a suggestion is labelled as one, and
its citation is checked against the frozen material before it is kept.

## The recruiter's side

Screening (`/recruiter/screening`): the queue per job with filters by support per criterion, shortlisted, decision,
flags, assignment and dates; earliest first, never ordered by merit. An application shows the criteria with their
support and sources (expandable, no recording needed), the examples as sent with corrections marked, the transcript
with cited passages highlighted, notes, decisions and the stage history. Compare puts up to four applicants side by
side, criterion by criterion. Shortlisting is a person's decision and moves no stage. In blind review, names, contact
details, links and addresses are withheld from every excerpt by the server, and recordings stay closed.

## Recordings: who can open one

Raw media is closed by default. Playback needs all of these, checked by the server on every request:

1. the job's company is the recruiter's, and the application is active (not withdrawn or archived);
2. a person shortlisted the applicant (`not_shortlisted`);
3. a recruiter asked, with a reason (at most three requests per application) (`not_approved` until answered);
4. the candidate approved, with their sharing consent recorded (`declined`), and hasn't taken it back (`revoked`);
5. the approval is within its time (`expired`, `MEDIA_GRANT_DAYS`), blind review is off (`blind_review`), and the
   recording exists (`deleted`).

A refusal is 403 `recording_not_available` with the reason; another company gets 404. A recording is served only by
the API, in ranges, `Cache-Control: no-store, private`, with no link, no download button, no thumbnail and no export.
There are no public objects and no signed URLs. Requests, approvals, refusals, views, revocations, expiries and
deletions are in the audit trail (`media.*`), with who did them. Logs and the AI usage ledger carry ids only: never a
candidate's words, a recording, a key or a storage address.

## Retention

`python -m app.db.media sweep` (run it on a scheduler; nothing runs on its own):

| What | Deleted |
| --- | --- |
| an upload that never finished | after `ORPHAN_UPLOAD_HOURS` |
| a draft never sent, with its recordings | `DRAFT_RETENTION_DAYS` after its last change |
| a recording | `MEDIA_RETENTION_DAYS` after the application was sent |
| what was sent (the answer, the transcript, excerpts) | `SUBMISSION_RETENTION_DAYS` after; the application and its decisions stay |
| an approval to open a recording | on its date |
| a file in the store no record names | at once, unless that is most of the store (then it stops and says so) |

`hold <application id> --reason …` keeps an application's recording and submission past their dates until
`release <application id>`; a held recording still can't be opened. A candidate can delete their own recording at any
time; the written evidence stays. Every deletion is audited by `system` with the reason, never the content.

## Storage

`local` keeps `<root>/<candidate id>/<media id>` (with `.part-NNNNN` files while uploading). `supabase` keeps each
recording as the parts it arrived in plus a small index, so nothing depends on large single uploads or ranged
downloads. Its requests, from Supabase's Storage API reference, read on 2026-12-28:

| Request | Used for | Source |
| --- | --- | --- |
| `POST /storage/v1/object/{bucket}/{name}`, `x-upsert: true` | write a part (a resend replaces it) | [upload a new object](https://supabase.com/docs/reference/self-hosting-storage/upload-a-new-object), [standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) |
| `GET /storage/v1/object/authenticated/{bucket}/{name}` | read a part or the index | [retrieve an object](https://supabase.com/docs/reference/self-hosting-storage/retrieve-an-object), [downloads](https://supabase.com/docs/guides/storage/serving/downloads) |
| `DELETE /storage/v1/object/{bucket}` with `{"prefixes": [...]}` | delete a recording | [delete multiple objects](https://supabase.com/docs/reference/self-hosting-storage/delete-multiple-objects) |
| `POST /storage/v1/object/list/{bucket}` | the sweep's listing | [search for objects under a prefix](https://supabase.com/docs/reference/self-hosting-storage/search-for-objects-under-a-prefix) |
| `GET /storage/v1/bucket/{bucket}`, `POST /storage/v1/bucket` (`public: false`) | `ensure-bucket` | [get details of a bucket](https://supabase.com/docs/reference/self-hosting-storage/get-details-of-a-bucket), [create a bucket](https://supabase.com/docs/reference/self-hosting-storage/create-a-bucket) |

Keys: `apikey` with the project's secret key, and `Authorization: Bearer` too for a legacy `service_role` JWT
([API keys](https://supabase.com/docs/guides/api/api-keys)). **Not yet run against a live project**: the tests run
these requests against a stand-in.

## Who pays

Candidates never pay to apply. The four AI steps (`application.transcription`, `.extraction`, `.clarification`,
`.speech`) are paid by Hirvello's platform budget (`backend/app/billing/catalog.py`), never by the candidate or the
employer, and a plan never changes how an application is read or what counts as evidence.

## Small Business: the employer's own questions

A Small Business owner adds application questions while posting a job in Simple Hire, or later from Jobs
("Application questions"). Applicants then answer those questions, each in a live recording of up to a minute,
instead of filling in the résumé form. The rest of this document (consents, chunked private uploads, the model
router, frozen snapshots, the recording gate, retention) applies unchanged.

**Writing the questions** (`QuestionsEditor`). A library of 22 everyday questions by topic, Bobby's suggestions,
or the owner's own. Each can be edited, made optional, moved up or down and removed; "Preview what applicants
see" shows them as the applicant will. The editor recommends 3 to 5 (at most 10, 10 to 300 characters each).

**Safeguards** (`services/questions/guard.py`). Every question passes the same rules, whoever wrote it, when it is
typed, when Bobby suggests it and when it is saved: a question about age, origin, citizenship, race or accent,
religion, sex or gender, marriage, children or family plans, health or disability, arrests, pay history, finances,
military discharge, politics or union membership, or appearance (a photo included), or one that asks for identity
numbers, bank details, passwords or a home address, is refused with the reason and a job-related way to ask instead ("Are you at least 18?", "Are you legally authorized to
work in [country]?", "Which days and times can you work?"). Notes, not refusals, for yes/no questions, long ones and ones that ask several things.
These are cautious word lists, not legal advice: hiring law differs by place, and the owner remains responsible for
what they ask. A refused question means a 422 `questions_refused` with every problem by position; nothing is saved
or posted.

**Versions** (`job_application_question_sets`, migration 033). Each save is a new version (1, 2, …); earlier
versions are kept. An application records the version and a copy of the questions it answered, so changing the
questions later never changes what an applicant was asked. Saving an empty list puts the job back on the résumé
form. Reads are filtered by the company (`core/tenancy.py`); another company's job is 404.

**Applying** (`VideoApply`), signed in or as a guest, all on one page, in this order:

1. **Your details.** First name, last name, email and phone number, all required (a signed-in candidate's name and
   email come from their account). No résumé, no LinkedIn, no typed experience box. A guest's email is fixed once the
   application starts (it is saved under it); a change to the name or phone afterwards is saved when the field is
   left, and again just before sending.
2. **Your video answers.** The questions as cards, with the two consents above them until the application starts
   (reading with the help of an AI service; being recorded). "Record your answer" on any card checks the details and
   consents, starts the application the first time, and opens the camera and microphone for that question only: a
   muted preview, a 3-second countdown, the time left against 60 seconds, stop, watch the take back, record again,
   delete the take, "Use this answer". Nothing is uploaded before that, and there is no file picker. As soon as the
   answer is up, the same card shows it back (below, "Review") with "Record it again" (as often as they like; "Keep
   my earlier answer" closes the camera without a change) and "Delete this answer". One camera at a time: the other
   cards wait while one records. Optional questions can be left.
3. **Adjustments** ("Need an adjustment?", before or after starting): more time (2 minutes per answer), answering by
   voice without the camera, writing the answers, or something else, with an optional note. The employer sees what
   was asked for; it never changes how the answers are read.
4. **Reading** (`services/video_apply/reading.py`), per answer, in the background: the recording becomes text with
   word timings (`application.transcription`), then one model call reads what it says in answer to that question
   (`application.extraction`): a short answer, the passage it rests on, facts by kind (experience, skills,
   qualifications, availability, other), and what the answer leaves out. Every quote must appear in the transcript
   word for word, and anything that doesn't is dropped; nothing is invented to fill a gap. A failed transcription or
   reading is retried, then the applicant is told and can try again, record again, or write the answer in their
   own words. A network drop during an upload retries the part; offline is said plainly.
5. **Review**, in each card (`AnswerReview` in `VideoReview.tsx`): the recording, "What you said, word for word",
   "What we read from it" (facts can be left out and put back), and what the answer leaves out. The applicant can
   try the reading again or change how it reads. Their own wording is kept apart from the transcript and from what
   was read: a change that adds something the recording doesn't say is labelled **"Your clarification"** (the
   employer sees "Candidate-provided clarification"); a rewording is "Your wording". An edit is never shown as a
   quote.
6. **Voluntary self-identification (optional).** Gender, veteran status, and race or ethnicity, each a choice with
   "I don't wish to answer", each one skippable. What is chosen is sent with the application but goes only to the
   candidate's own voluntary answers (`candidate_demographics`, migrations 014 and 034), replacing an earlier answer
   to the same question. It is not in the snapshot, the audit event or the logs, and nothing the employer sees, no
   search, sort, filter, score, ranking or AI context reads it (`tests/test_demographics.py`,
   `tests/test_video_apply.py`). No endpoint reads it back.
7. **Terms and conditions, then Submit.** One tick: they agree to the Terms and Conditions and the Privacy Policy
   (opened in a new tab) and confirm their answers are their own and accurate (`terms_accepted` and `confirmed`;
   without it, `terms_required` or `confirmation_required`). Submitting an incomplete page lists what's missing and
   marks the fields. One application, however many times it is sent. The snapshot (schema 2) freezes the questions,
   transcripts, readings, edits, the accommodation, the question version and the terms version agreed to
   (`TERMS_VERSION`, with the time); the candidate portal shows it question by question. The work-days picker of the
   earlier, stepped page is gone: a job's work days are no longer asked for on a video application.

**Guests.** Starting as a guest creates (or reuses) a candidate without an account and returns a random token once;
only its SHA-256 is stored. The page keeps it in the tab's session storage and sends it as `X-Application-Token`;
every guest route without the right token is 404. An email that belongs to an account (signed up or invited) must
sign in instead (`sign_in_required`); a staff email is refused.

**What the employer reads** (`VideoAnswers`, under "Their answers" in Applicants). For each question: the status in
words, why, the answer and whose words it is (from the recording, written by them, read by AI), the passage and when
it was said, the facts, what's missing, any clarification, and the full transcript. Then each of the job's
requirements against all the answers. Statuses, by fixed rules (`services/video_apply/evidence.py`), the same for
every applicant and recomputed on every read, so an edit is always reconciled with the recording:

| Status | When |
| --- | --- |
| Evidence provided | the answer takes the question (or requirement) up, and the passage that says so is quoted |
| Partial evidence | it takes up part of it |
| Not mentioned | it doesn't, or there is no answer |
| Requires clarification | the recording couldn't be read, no passage could be pointed to, or the candidate wrote something the recording doesn't say |

A notice says everything is self-reported and unchecked. Nothing scores, ranks, orders or rejects anyone, and nothing
looks at the picture or listens to how anyone sounds. Recordings stay closed under the rules above (shortlist, ask,
the candidate agrees); once open, a passage's time jumps the player to that moment
(`GET /applications/{id}/recording?media={media id}`).

API: `GET /application-questions/library`, `POST /application-questions/check`, `POST
/application-questions/suggest`, `GET|PUT /jobs/{id}/application-questions`, `GET /applications/{id}/video-answers`;
for applicants `/candidate/...` and `/careers/...` (`jobs/{id}/video-application`, `video-applications/{draft id}`,
its answers, media parts, processing and submit). All of it answers 503 or "not offered" while the flag is off.

## Tests

- Backend: `tests/test_intake*.py`, `test_evidence_review.py`, `test_evidence_support.py`, `test_screening.py`; the
  access rules are in the security suite (`tests/SECURITY_SUITE.txt`).
- Frontend: `tests/intake.test.mjs`, `recording.test.mjs`, `evidence-review.test.mjs`, `security-headers.test.mjs`.
- Questions mode: `tests/test_application_questions.py`, `tests/test_video_apply.py`, two cases in
  `tests/test_simple_hire.py`; frontend `tests/video-apply.test.mjs`; browser `bash e2e/run.sh videoQuestionsDesktop
  videoQuestionsPhone` (`e2e/video-questions-journeys.mjs`): Sam writes, checks, reorders and previews questions and
  posts; a guest fills the one page (details, each answer recorded and shown back in place, one recorded again,
  a clarification, self-identification, the terms) and submits; the self-identification lands only in the
  candidate's own answers; Sam reads the statuses and never sees it; on a phone, a signed-in candidate
  asks for a voice-only adjustment, then the recording gate opens and plays from a passage; another company and a
  missing guest token are refused. Stand-in AI and Chrome's test camera.
- Browser: `bash e2e/run.sh applicationDesktop applicationPhone` (`e2e/application-journeys.mjs`), against the AI
  stand-in (`e2e/fake-ai.mjs`) and a fake camera. The desktop pass (1440 px) goes from a recruiter creating the job to
  a candidate's recording, questions, corrections and sending, then the evidence, the recording gate (refused,
  asked, approved, played, taken back), the audit trail and usage. The phone pass (390 px, touch) covers a refused
  camera, a written answer, drafts on another device, a spent budget, a refused key, malformed AI answers, an
  instruction hidden in an answer, skipped questions, repeated sends, withdrawal, a voice answer through a dropped
  connection, an approval that expires, deleting a recording, the career profile, a second applicant, other
  companies refused, spoofed plan fields ignored and the retention sweep with a hold. Stand-in results, not live
  provider results.

## Known limits

- "3+ years of …" criteria show the example that describes the work; years are counted only from a résumé.
- A recording isn't kept in the browser: a refresh during an upload means recording again.
- A fragmented MP4 without a duration in its header keeps the length the browser declared (the size cap still
  bounds it, and the transcript's length is checked again).
- A recording open in a recruiter's page keeps playing until the page next checks (within about 30 seconds) after
  the candidate takes their approval back; the next range request is refused at once.
- Reading runs in the API process; a reading interrupted by a restart is picked up again after four minutes.
- After withdrawing, a candidate can't apply to the same job again.
- Questions mode: a guest who starts and never sends leaves a candidate row without an account (its draft and
  recordings go with the draft sweep; the row stays, like any careers-site applicant's). Starting again as a guest
  with the same email starts that open guest draft over (its recordings deleted, a new token), so a draft can't be
  opened by knowing an email.
- The safeguards are English word lists: a question in another language isn't checked by them.
- Requirement statuses come from the words of the answers (a requirement is "provided" when a sentence names it);
  a requirement put in other words may show as "partial" or "not mentioned". The employer reads the answers.
