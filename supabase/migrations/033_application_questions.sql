-- Hirvello migration 033: the questions an employer asks applicants to answer on video, per job, versioned
-- Purpose:
--   job_application_question_sets   the questions a job's applicants answer, one short recording per question, and
--                                   the job's requirements the answers are read against. A set is never edited: a
--                                   change is a new version, so every application keeps the questions it answered
--                                   (its draft and its submitted snapshot carry a copy of the version they used).
--                                   The newest version is the one in force; an empty one switches the job back to
--                                   the résumé form.
--
-- Additive only: one new table, nothing existing is changed, dropped or rewritten, and no row is inserted. The
-- answers themselves live in the draft and the frozen submission (application_drafts.details,
-- application_submissions.snapshot, migration 032), and their recordings in application_media. With
-- VIDEO_APPLICATIONS_ENABLED unset (the default) no route reads or writes this table (docs/video-applications.md).
-- Only the backend reads or writes it. Needs 001-032 first.

create table public.job_application_question_sets (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references public.jobs (id) on delete cascade,
  version      integer not null check (version >= 1),
  -- [{"id": "q1", "prompt": "...", "required": true, "source": "library" | "bobby" | "custom", "library_key": ...}]
  questions    jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  -- ["Cash handling", "Weekend availability"]: what the hiring team reads every answer against.
  requirements jsonb not null default '[]'::jsonb check (jsonb_typeof(requirements) = 'array'),
  created_by   uuid references public.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (job_id, version)
);

alter table public.job_application_question_sets enable row level security;
