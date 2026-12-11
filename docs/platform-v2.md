# Hirvello platform v2

Branch `feat/hirvello-platform-v2`. This file records what the repository had when the work started, what was
built on top of it, and the decisions that shape it. It is kept current as the work lands.

## Audit (start of the branch, b3be680)

| Area | State | Notes |
|---|---|---|
| Accounts and roles | Working | Supabase Auth proves identity; `users.role` alone decides access. One email is one kind of account (candidate or staff). |
| Workspaces and isolation | Working | `core/tenancy.py` filters every ORM statement to the recruiter's company. Cross-workspace ids answer 404. |
| Native job board (`/jobs`) | Working | Search, location, arrangement, type, salary, freshness (1/3/7/14/30 days), tabs, pagination, signed-in and signed-out apply. |
| Candidate portal | Working | Applications across employers, messages, interviews, interview prep and mock interview, company page, assistant. |
| Recruiter workspace | Working | Today, pipeline, jobs, interviews, messages, analytics, assistant (text and voice), communication rules and drafts. |
| Simple Hire | Working | Plain-language assistant, AI job drafts with review, applicants, contact details, voice. |
| Résumés | Partial | Stored per application; text read from PDF and DOCX. No personal library, and résumés uploaded outside an application would have been visible to employers. |
| Matching | Partial | Recruiter-chosen criteria with quoted evidence and no scores (`candidate_matching.py`). No versioned criteria, no audit, no clarifications or candidate corrections. |
| External job feeds | Missing | The Ashby integration syncs one employer's own ATS; there was no public-feed collector. |
| Career Copilot | Missing | Prep existed for interviews with an employer on Hirvello only. |
| Gigs | Missing | |
| Saved jobs, alerts, tracker | Missing | |
| Audit trail | Partial | Activity timeline per application; no audit of screening decisions. |
| Tests | Working | 837 backend tests (SQLite) plus 12 Postgres-only; 10 frontend unit files; a browser e2e suite (`e2e/`). No CI workflow in the repository. |

## What this branch adds

1. **Hirvello Jobs**: verified jobs from employer-authorised public feeds (Greenhouse, Lever, Ashby) next to native
   jobs, saved jobs, recently viewed, alerts, duplicate detection, expiry.
2. **Career Copilot** on every job page: résumé evidence against the job, verified contact channels, drafts,
   skills gaps, portfolio projects, interview preparation, and an application tracker.
3. **Evidence-first screening** in the recruiter workspace: versioned criteria, evidence with provenance, the
   fifteen screening rules, clarification requests, candidate corrections, blind review and an audit trail.
4. **Hirvello Gigs**: any candidate account can post a request for a service and respond to others'.
5. **Simple Hire**: explicit phone-sharing consent and a fourth onboarding path for hiring someone personally.

## Decisions

- **External feeds need permission, not just access.** The Greenhouse Job Board API, Lever Postings API and Ashby
  Job Posting API are public and documented for an employer's own careers page. Public access is not permission
  to republish, so a feed is only collected when it is registered in `job_sources` with a recorded permission
  basis, and every source is off until enabled. No source is registered by default.
- **Gigs use the candidate account.** "One email is one kind of account" stays: an individual posts requests and
  responds to them from the same candidate account they apply for jobs with. Gig activity never gives anyone
  workspace (ATS) rights, and a workspace never sees a person's gigs.
- **Career activity is private.** Résumés added to the personal library, saved jobs, drafts, projects and the
  tracker are the candidate's alone. The workspace filter excludes library résumés, so an employer only ever sees
  the résumé sent with an application.
- **AI organises evidence; people decide.** Screening shows each criterion as evidenced, related, not evidenced or
  needing verification, with the exact passages. There is no score or ranking. Nothing is rejected, shortlisted
  or moved without a person's action, and every decision records who made it.
- **Claims must be found in the source.** Model output is checked claim by claim against the résumé text; a quote
  that isn't there is dropped and reported as unsupported. A deterministic extractor runs first and works with no
  AI provider at all.
- **Untrusted text stays data.** Résumés, job descriptions and user documents are fenced in prompts, stripped of
  fence markers, and never able to call tools or trigger actions.
- **No invented facts.** Salary, posting dates, contacts and statuses come from the source or are absent. External
  applications in the tracker are labelled as the candidate's own notes.

## Known limits

- **Blind review** covers the screening API and page. Candidates, Messages and Interviews still show names.
- **One email is one kind of account.** Someone on an employer's staff needs another email to use Gigs.
- **Job alerts** show new matches on their page and under the portal's bell. They aren't emailed.
- **Uploads** are checked by content type and size, not scanned for viruses.
- **No job source is registered.** Each needs its employer's agreement (`python -m app.db.job_sources`).
- **The AI paths** are tested with a scripted provider. With no provider the rules answer, and say so.
- **Gigs** have no ratings or feedback.

## Releasing

Apply migrations `023`–`028` first, then deploy: the previous release runs on a database that has them, and this one
doesn't run on a database without them. `backend/tests/test_migrations.py` compares the result with the models on
Postgres.

## Not in scope

Payments, escrow, background checks and dispute resolution do not exist and are not claimed. Gigs involving minors
are refused until safeguarding is in place. Email delivery still depends on a configured provider (Resend), and
calendar booking on a configured calendar provider.
