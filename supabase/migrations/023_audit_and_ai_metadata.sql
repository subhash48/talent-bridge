-- Hirvello migration 023: an audit trail for consequential actions, and metadata about AI generations
-- Purpose:
--   audit_events    who did what, when, to which job or application: screening criteria and their versions,
--                   screening runs, human overrides and decisions, clarifications, candidate corrections,
--                   blind review and identity reveals. Ids and statuses only, never résumé text.
--   ai_generations  one row per AI call: the feature, provider, model, outcome and latency, for debugging and
--                   cost. Never the prompt, the answer or anything personal.
-- Only the backend reads or writes them. Needs 001-022 first.

create table public.audit_events (
  id             uuid primary key default gen_random_uuid(),
  -- The workspace it happened in; null for something a candidate did on their own record.
  company_id     uuid references public.companies (id) on delete cascade,
  actor_user_id  uuid references public.users (id) on delete set null,
  actor_role     text not null check (actor_role in ('recruiter', 'admin', 'candidate', 'system')),
  action         text not null check (length(action) between 1 and 80),
  entity_type    text not null check (length(entity_type) between 1 and 60),
  entity_id      uuid,
  job_id         uuid references public.jobs (id) on delete cascade,
  application_id uuid references public.applications (id) on delete cascade,
  details        jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);

create index audit_events_company_idx on public.audit_events (company_id, created_at desc);
create index audit_events_job_idx on public.audit_events (job_id, created_at desc);
create index audit_events_application_idx on public.audit_events (application_id, created_at desc);

create table public.ai_generations (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid references public.users (id) on delete set null,
  feature            text not null check (length(feature) between 1 and 60),
  provider           text not null,
  model              text not null,
  outcome            text not null check (outcome in ('ok', 'fallback', 'rejected', 'error')),
  attempts           integer not null default 1 check (attempts >= 0),
  latency_ms         integer not null default 0 check (latency_ms >= 0),
  unsupported_claims integer not null default 0 check (unsupported_claims >= 0),
  created_at         timestamptz not null default now()
);

create index ai_generations_created_idx on public.ai_generations (created_at desc);

alter table public.audit_events enable row level security;
alter table public.ai_generations enable row level security;
