-- Hirvello migration 025: a candidate's own career workspace (Hirvello Jobs and the Career Copilot)
-- Purpose: everything here belongs to the candidate alone and no employer ever sees it.
--   candidate_resumes.purpose  'application' (sent with an application: that employer's) or 'library' (kept in
--                              the candidate's own library for the Career Copilot: nobody else's)
--   saved_jobs, job_views      saved and recently viewed jobs, Hirvello's own or from employers' careers sites
--   job_alerts                 saved searches; new matches show in the candidate's notifications
--   copilot_documents          outreach, follow-ups, cover letters and introductions the candidate saved
--   career_projects            portfolio project plans and their progress
--   tracked_applications       applications the candidate records themselves (made elsewhere), with their own
--                              notes and reminders; never shown as an employer's status
-- Only the backend reads or writes them. Needs 001-024 first.

alter table public.candidate_resumes
  add column purpose text not null default 'application' check (purpose in ('application', 'library')),
  add column label text check (label is null or length(label) <= 100);

create table public.saved_jobs (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  job_id          uuid references public.jobs (id) on delete cascade,
  external_job_id uuid references public.external_jobs (id) on delete cascade,
  created_at      timestamptz not null default now(),
  check (num_nonnulls(job_id, external_job_id) = 1),
  unique (candidate_id, job_id),
  unique (candidate_id, external_job_id)
);

create table public.job_views (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  job_id          uuid references public.jobs (id) on delete cascade,
  external_job_id uuid references public.external_jobs (id) on delete cascade,
  viewed_at       timestamptz not null default now(),
  check (num_nonnulls(job_id, external_job_id) = 1),
  unique (candidate_id, job_id),
  unique (candidate_id, external_job_id)
);

create index job_views_recent_idx on public.job_views (candidate_id, viewed_at desc);

create table public.job_alerts (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  name            text not null check (length(trim(name)) between 1 and 100),
  query           jsonb not null default '{}'::jsonb,
  active          boolean not null default true,
  last_checked_at timestamptz not null default now(),
  created_at      timestamptz not null default now()
);

create index job_alerts_candidate_idx on public.job_alerts (candidate_id);

create table public.copilot_documents (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  job_id          uuid references public.jobs (id) on delete set null,
  external_job_id uuid references public.external_jobs (id) on delete set null,
  kind            text not null check (kind in ('outreach_email', 'linkedin_note', 'follow_up', 'cover_letter', 'introduction')),
  title           text not null check (length(trim(title)) between 1 and 200),
  body            text not null check (length(body) between 1 and 8000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index copilot_documents_candidate_idx on public.copilot_documents (candidate_id, updated_at desc);

create table public.career_projects (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  job_id          uuid references public.jobs (id) on delete set null,
  external_job_id uuid references public.external_jobs (id) on delete set null,
  title           text not null check (length(trim(title)) between 1 and 200),
  plan            jsonb not null default '{}'::jsonb,
  status          text not null default 'saved' check (status in ('saved', 'in_progress', 'completed')),
  steps_done      jsonb not null default '[]'::jsonb,
  notes           text check (notes is null or length(notes) <= 4000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index career_projects_candidate_idx on public.career_projects (candidate_id, updated_at desc);

create table public.tracked_applications (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  job_id          uuid references public.jobs (id) on delete set null,
  external_job_id uuid references public.external_jobs (id) on delete set null,
  company         text not null check (length(trim(company)) between 1 and 200),
  title           text not null check (length(trim(title)) between 1 and 200),
  url             text check (url is null or url ~ '^https://'),
  -- The candidate's own record of where it stands, never the employer's.
  status          text not null default 'applied' check (status in ('planning', 'applied', 'interviewing', 'offer', 'closed')),
  applied_on      date,
  interview_at    timestamptz,
  next_action     text check (next_action is null or length(next_action) <= 300),
  next_action_on  date,
  follow_up_on    date,
  notes           text check (notes is null or length(notes) <= 4000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index tracked_applications_candidate_idx on public.tracked_applications (candidate_id, updated_at desc);

alter table public.saved_jobs enable row level security;
alter table public.job_views enable row level security;
alter table public.job_alerts enable row level security;
alter table public.copilot_documents enable row level security;
alter table public.career_projects enable row level security;
alter table public.tracked_applications enable row level security;
