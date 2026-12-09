-- Hirvello migration 026: evidence-first screening in the recruiter workspace
-- Purpose:
--   jobs.blind_review                   identity-neutral review for the job's screening: names, contact details and
--                                       addresses are withheld by the API, and every reveal is audited
--   applications.assigned_to            the recruiter responsible for the application
--   applications.review_flag            a reviewer's manual flag ("check portfolio link"), and when it was set
--   screening_criteria_versions         each job's approved screening criteria, versioned: a change makes a new
--                                       version with its reason; versions are never edited
--   screening_runs                      one screening of one application against one criteria version, with the
--                                       parser and model versions, the evidence found and the sources read
--   screening_reviews                   people's overrides, notes and decisions, with who made them
--   clarification_requests              a job-related question to the candidate, and their answer
--   evidence_submissions                corrections or extra material from the candidate, reviewed by the team
-- Only the backend reads or writes them. Needs 001-025 first.

alter table public.jobs add column blind_review boolean not null default false;

alter table public.applications
  add column assigned_to uuid references public.users (id) on delete set null,
  add column review_flag text check (review_flag is null or length(review_flag) between 1 and 300),
  add column review_flagged_at timestamptz;

create index applications_assigned_idx on public.applications (assigned_to);

create table public.screening_criteria_versions (
  id         uuid primary key default gen_random_uuid(),
  job_id     uuid not null references public.jobs (id) on delete cascade,
  version    integer not null check (version >= 1),
  criteria   jsonb not null,
  settings   jsonb not null default '{}'::jsonb,
  reason     text not null check (length(trim(reason)) between 1 and 500),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (job_id, version)
);

create table public.screening_runs (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references public.applications (id) on delete cascade,
  criteria_version_id uuid not null references public.screening_criteria_versions (id) on delete restrict,
  parser_version      text not null,
  model               text not null,
  results             jsonb not null,
  timeline            jsonb not null default '{}'::jsonb,
  conflicts           jsonb not null default '[]'::jsonb,
  sources             jsonb not null default '[]'::jsonb,
  unsupported_claims  integer not null default 0 check (unsupported_claims >= 0),
  created_by          uuid references public.users (id) on delete set null,
  created_at          timestamptz not null default now()
);

create index screening_runs_application_idx on public.screening_runs (application_id, created_at desc);

create table public.screening_reviews (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  run_id         uuid references public.screening_runs (id) on delete set null,
  kind           text not null check (kind in ('override', 'note', 'decision')),
  criterion_id   text,
  status         text check (status is null or status in ('evidenced', 'partially_evidenced', 'related', 'needs_verification', 'not_evidenced')),
  decision       text check (decision is null or decision in ('advance', 'hold', 'decline')),
  note           text not null check (length(trim(note)) between 1 and 2000),
  reviewer_id    uuid references public.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  check ((kind = 'override') = (status is not null and criterion_id is not null)),
  check ((kind = 'decision') = (decision is not null))
);

create index screening_reviews_application_idx on public.screening_reviews (application_id, created_at);

create table public.clarification_requests (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  criterion_id   text,
  question       text not null check (length(trim(question)) between 1 and 1000),
  asked_by       uuid references public.users (id) on delete set null,
  asked_at       timestamptz not null default now(),
  answer         text check (answer is null or length(answer) <= 4000),
  answered_at    timestamptz,
  status         text not null default 'open' check (status in ('open', 'answered', 'withdrawn'))
);

create index clarification_requests_application_idx on public.clarification_requests (application_id, asked_at);

create table public.evidence_submissions (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  kind           text not null check (kind in ('correction', 'additional')),
  criterion_id   text,
  content        text not null check (length(trim(content)) between 1 and 4000),
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  review_note    text check (review_note is null or length(review_note) <= 1000),
  reviewed_by    uuid references public.users (id) on delete set null,
  reviewed_at    timestamptz,
  created_at     timestamptz not null default now()
);

create index evidence_submissions_application_idx on public.evidence_submissions (application_id, created_at);

alter table public.screening_criteria_versions enable row level security;
alter table public.screening_runs enable row level security;
alter table public.screening_reviews enable row level security;
alter table public.clarification_requests enable row level security;
alter table public.evidence_submissions enable row level security;
