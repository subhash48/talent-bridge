# Handoff: Small Business video applications to the employer's own questions (2026-12-30)

The owner asked for Small Business applications to become employer-defined and video-first: the owner writes the
questions, applicants answer each one in a short live recording, Hirvello reads the answers into a structured
application the applicant checks, and the employer reviews evidence per question and per requirement without
watching anything. Built on the existing video application infrastructure (migration 032), the AI model router and
the applicant pipeline. How it works: [video-applications.md](../video-applications.md), "Small Business: the
employer's own questions".

**Off in production**, like the rest of video applications, until `VIDEO_APPLICATIONS_ENABLED=true`. With the flag
off nothing reads the new table, every job shows the résumé form, and Simple Hire shows no questions editor.

## Follow-up: one page (2027-01-01)

The owner asked for the whole application on one page, in this order: first and last name, email, phone, the video
answers, optional veteran status, gender and ethnicity, the terms and conditions, then Submit; and for each answer to
be shown back, corrected or recorded again right after it is recorded, as often as the applicant likes. Done:

- `VideoApply` is one page. Each question is a card: "Record your answer" opens the camera for that question (the
  first one also starts the application), and once the answer is up the card shows it back with "Correct or add to
  how it reads", "Record it again" and "Delete this answer". The stepped details → record → review flow, the
  "Continue to the questions" button and the work-days picker are gone.
- First and last name are asked for apart (`first_name`, `last_name` on the guest start and the draft's contact;
  drafts saved with a full name still read).
- Voluntary self-identification: gender, veteran status, race or ethnicity, each optional with "I don't wish to
  answer". It goes only to the candidate's own demographic answers. Migration
  `034_application_self_identification.sql` adds `gender` and `veteran_status` and two US EEO categories to
  `race_ethnicity` (a wider check, a `migration-review` line). It is never in the snapshot, the audit event, an
  employer view or AI context.
- The terms: one tick sends `terms_accepted` and `confirmed`; the snapshot records `TERMS_VERSION` and when.
- 034 on production is the owner's decision, and must be applied before the flag goes on.

## Gap analysis (what existed, what was missing)

| Area | Before | Now |
| --- | --- | --- |
| Questions | None: one open "describe your experience" prompt per job | Library (22), Bobby's suggestions, the owner's own; edit, reorder, required/optional, preview; 3 to 5 recommended |
| Safeguards | Follow-up questions only were checked | Every question, whoever wrote it, against protected characteristics and data no application should collect, with a lawful way to ask instead |
| Versions | — | `job_application_question_sets` (033); each application keeps the version and a copy of the questions it answered |
| Applicant form | The careers form (contact details, LinkedIn, résumé, an experience note), or one recorded answer | One page: first and last name, email, phone, the answers, optional self-identification, the terms; no résumé, LinkedIn or experience box on a job with questions |
| Recording | One answer of up to 3 minutes | One live recording per question, 60 s (120 s with more time), countdown, timer, replay, re-record, delete; no file upload |
| Guests | Video applications were signed-in only | Guests too, with a per-draft token (only its hash stored); account emails must sign in |
| Accommodations | — | More time, voice without camera, written answers, or something else, with a note; the employer sees what was asked |
| Reading | Work examples from one answer | Per question: transcript with timings, the answer, facts by kind, what's missing; quotes checked word for word, inventions dropped |
| Review | Examples with corrections | Per question: what they said, what was read, their own wording kept apart and labelled "clarification" when it adds something |
| Employer view | Evidence by approved criteria (Screening) | Simple Hire "Their answers": status per question and requirement in words, passage and time, clarifications marked; no score, rank or order |
| Recordings | Shortlist → ask → candidate agrees | The same gate, per answer, and playback from a passage's moment |

## What changed

- Backend: `services/questions/` (library, guard, sets, suggest), `services/video_apply/` (flow, guests, recordings,
  reading, evidence, submit), `api/application_questions.py`, `api/video_apply.py`; the assistant posts a job with
  its questions, checking them before the job exists; single-answer guided routes never open a questions draft;
  the submission view shows questions mode in the candidate portal. Migration `033_application_questions.sql`: one
  table, row-level security on, additive.
- Frontend: `components/apply/{VideoApply,QuestionRecorder,VideoReview}.tsx` on `/jobs/{id}/apply`;
  `components/hire/{QuestionsEditor,VideoAnswers}.tsx` in Simple Hire's job card, Jobs ("Application questions") and
  Applicants ("Their answers"); the portal's submission card. Same blue design system and components.
- Tests and docs: see below.

## Order of release (needs the owner's approval for each step)

1. This push to `main`: safe on production's database as it is (no 033): with the flag off no code path queries the
   new table, and every new endpoint fails soft in the website (no editor, the résumé form).
2. Migration 033 on production (`scripts/db/migrate.py apply`, dry run first): one new table, nothing else changes.
3. The go-live steps in [video-applications.md](../video-applications.md#going-live-the-owners-decisions-in-this-order)
   (private bucket, approved providers, retention, the consent wording read by whoever answers for privacy), then
   `VIDEO_APPLICATIONS_ENABLED=true`.

Not done here, by design: 033 on production and the flag. Both are the owner's decisions.

## Checks that ran on this tree (`docs/ci-cd-paused.md`)

- Configuration: workflows check, env exposure check, `migrate.py lint --base origin/main`, ruff check and format on
  scripts, loadtest and e2e: passed. `actionlint` isn't installed here: not run.
- Website: lint, unit tests (230), build with server secrets set to canaries, typecheck, bundle exposure check:
  passed.
- Backend: ruff on app and tests; full suite, 1480 passed, 23 skipped: passed.
- Database: `db_validate.py --base origin/main --released origin/main` (fresh database, re-applied, upgrade from
  main's migrations with its demo data, integrity): passed.
- Security suite and database tests on Postgres (`check.sh integration`, now including `test_application_questions.py`
  and `test_video_apply.py`): 640 passed.
- Browser: the critical journeys, now including `videoQuestionsDesktop` and `videoQuestionsPhone`: 1055 of 1055
  checks passed (stand-in AI, Chrome's test camera).
- Dependency audits: website and e2e pass; the Studio's (`@sanity/workbench-cli`, `ws`, high) and the backend's
  (`pypdf` 6.21.4, CVE-2026-150312, fixed in 7.2.0) fail on advisories against dependencies this change doesn't
  touch (no lockfile or requirements change): open, for a change of their own. `gitleaks` isn't installed here: not
  run.
- Studio: untouched, not run.

## Choices made without the owner's confirmation

- The editor is in Simple Hire (Small Business). The API itself takes questions for any job its workspace may edit.
- Writing the answers is offered only as an adjustment (the request removed the separate written option, and asked
  for an accessible accommodation). Written answers are read the same way and labelled as written.
- Asking for "voice, without the camera" part-way means every answer is sent as sound only, including ones first
  recorded on camera; the pictures are deleted at sending. The adjustment dialog says so.
- The job's requirements are its "Looking for" list (up to 12). Statuses come from fixed rules, the same for everyone;
  no model decides them.
- The safeguards are cautious English word lists, US-leaning, and not legal advice; an owner with a lawful need (a
  minimum age, the right to work) is shown how to ask it.
- Bobby's suggestions use the existing `jobs.posting_draft` route on the platform budget and fall back to the library
  when no model answers; employers and candidates pay nothing for any of it.

## Known limits

- A guest who starts and never sends leaves a candidate row without an account (the draft and recordings go with the
  draft sweep). Starting again as a guest with the same email starts that guest draft over with a new token.
- Questions in other languages aren't checked by the safeguards.
- A requirement worded differently in the answer may show as partial or not mentioned; the employer reads the answer.
- Live providers, the Supabase bucket and the consent wording are untested here: every AI answer in the tests and the
  browser journeys comes from the stand-in.
