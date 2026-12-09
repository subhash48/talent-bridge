-- Hirvello migration 024: verified jobs from employers' public job feeds
-- Purpose:
--   job_sources    the employer feeds Hirvello may collect (Greenhouse Job Board API, Lever Postings API, Ashby
--                  Job Posting API). Public access is not permission to republish, so each source records the
--                  basis for listing it, and none is collected until enabled.
--   external_jobs  each posting as collected: the source's own dates kept apart from when Hirvello first saw it,
--                  when it was last verified, and when it disappeared from the feed (expired_at).
-- Only the backend reads or writes them. Needs 001-023 first.

create table public.job_sources (
  id                     uuid primary key default gen_random_uuid(),
  provider               text not null check (provider in ('greenhouse', 'lever', 'ashby')),
  -- The board's name in the provider's URL: Greenhouse's board token, Lever's site, Ashby's job board name.
  board                  text not null check (board ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  region                 text not null default 'global' check (region in ('global', 'eu')),
  company_name           text not null check (length(trim(company_name)) between 1 and 200),
  company_website        text check (company_website is null or company_website ~ '^https://'),
  company_logo_url       text check (company_logo_url is null or company_logo_url ~ '^https://'),
  enabled                boolean not null default false,
  permission_basis       text not null check (permission_basis in ('employer_authorized', 'own_company')),
  permission_note        text not null check (length(trim(permission_note)) between 1 and 1000),
  permission_recorded_at timestamptz not null default now(),
  last_run_at            timestamptz,
  last_status            text check (last_status is null or last_status in ('ok', 'failed')),
  last_error             text,
  last_job_count         integer,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (provider, board, region)
);

create table public.external_jobs (
  id                   uuid primary key default gen_random_uuid(),
  source_id            uuid not null references public.job_sources (id) on delete cascade,
  external_ref         text not null,
  title                text not null,
  company_name         text not null,
  company_logo_url     text,
  department           text,
  location             text,
  work_arrangement     text check (work_arrangement is null or work_arrangement in ('onsite', 'hybrid', 'remote')),
  employment_type      text,
  salary_min           integer,
  salary_max           integer,
  salary_currency      text,
  salary_period        text check (salary_period is null or salary_period in ('year', 'month', 'hour')),
  description          text,
  posting_url          text not null check (posting_url ~ '^https://'),
  apply_url            text not null check (apply_url ~ '^https://'),
  -- A recruiter or contact only when the posting itself names one.
  recruiter_name       text,
  recruiter_contact    text,
  application_deadline timestamptz,
  source_posted_at     timestamptz,  -- the provider's own date: Greenhouse first_published, Lever createdAt, Ashby publishedAt
  source_updated_at    timestamptz,
  first_seen_at        timestamptz not null default now(),
  last_seen_at         timestamptz not null default now(),
  last_verified_at     timestamptz not null default now(),
  expired_at           timestamptz,  -- gone from the feed: off the board, kept for saved jobs and history
  dedupe_key           text not null,
  duplicate_of         uuid references public.external_jobs (id) on delete set null,
  unique (source_id, external_ref)
);

create index external_jobs_dedupe_idx on public.external_jobs (dedupe_key);
create index external_jobs_listed_idx on public.external_jobs (expired_at, source_posted_at desc);

alter table public.job_sources enable row level security;
alter table public.external_jobs enable row level security;
