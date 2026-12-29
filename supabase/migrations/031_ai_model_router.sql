-- Hirvello migration 031: the AI model router's ledger
-- Purpose:
--   ai_budget_periods     what one budget has held and spent in one calendar month (UTC), in millionths of a US
--                         dollar. A budget is 'platform' (the AI Hirvello pays for itself: the AI behind an
--                         application) or 'total' (every hosted AI request, when a spend cap is set). A request holds
--                         its worst-case cost here in one conditional UPDATE before anything is sent to a provider, so
--                         requests running side by side can never spend past the limit.
--   ai_reservations       one row per routed request, by its idempotency key: what it was (feature, task, who pays),
--                         where it went (provider, model), what was held and what it actually cost, and the sanitized
--                         reasons. A key is sent to a provider at most once. Never a prompt, a transcript, an answer,
--                         a recording or a key.
--   ai_provider_status    per provider: when it last answered, its last sanitized error, and the last manual
--                         connection test an administrator ran. Never a key, not even part of one.
--   ai_model_evaluations  measured quality of one provider's model on one task, written by
--                         `python -m app.db.ai_router evaluate`. A model is routed to only with a measurement at or
--                         above the task's floor.
--
-- Provider prices and plan rules are not stored: app/services/ai/router/registry.py is the registry and
-- app/billing/catalog.py the catalog. Additive only: nothing existing is changed, dropped or rewritten, and no row is
-- inserted. With these tables empty and no new setting, every existing AI feature behaves exactly as before.
-- Only the backend reads or writes these tables. Needs 001-030 first.

create table public.ai_budget_periods (
  id              uuid primary key default gen_random_uuid(),
  scope_key       text not null check (scope_key in ('platform', 'total')),
  period_start    timestamptz not null,
  period_end      timestamptz not null,
  reserved_micros bigint not null default 0,
  spent_micros    bigint not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint ai_budget_periods_scope_month unique (scope_key, period_start),
  constraint ai_budget_periods_reserved_nonnegative check (reserved_micros >= 0),
  constraint ai_budget_periods_spent_nonnegative check (spent_micros >= 0),
  check (period_end > period_start)
);

create table public.ai_reservations (
  id               uuid primary key default gen_random_uuid(),
  idempotency_key  text not null unique check (length(idempotency_key) between 1 and 200),
  feature          text not null check (length(feature) <= 100),
  task             text not null check (task in ('transcription', 'structured_extraction', 'clarification',
                                                 'evidence_mapping', 'summarization', 'job_writing', 'assistant',
                                                 'intent', 'speech_output')),
  payer            text not null check (payer in ('account', 'platform')),
  account_id       uuid references public.billing_accounts (id) on delete set null,
  user_id          uuid references public.users (id) on delete set null,
  company_id       uuid references public.companies (id) on delete set null,
  subject          text check (length(subject) <= 200),
  provider         text,
  model            text,
  status           text not null default 'reserved' check (status in ('reserved', 'settled', 'released', 'ambiguous',
                                                                      'refused')),
  code             text,
  reason           text not null default '' check (length(reason) <= 500),
  period_start     timestamptz not null,
  scopes           jsonb not null default '[]'::jsonb,
  held_micros      bigint not null default 0,
  estimated_micros bigint not null default 0,
  actual_micros    bigint not null default 0,
  attempts         integer not null default 0,
  routes           jsonb not null default '[]'::jsonb,
  input_tokens     integer,
  output_tokens    integer,
  audio_seconds    integer,
  characters       integer,
  latency_ms       integer,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  settled_at       timestamptz,
  expires_at       timestamptz not null,
  constraint ai_reservations_held_nonnegative check (held_micros >= 0),
  constraint ai_reservations_estimated_nonnegative check (estimated_micros >= 0),
  constraint ai_reservations_actual_nonnegative check (actual_micros >= 0)
);
create index ai_reservations_status_idx on public.ai_reservations (status, expires_at);
create index ai_reservations_feature_idx on public.ai_reservations (feature, created_at);
create index ai_reservations_provider_idx on public.ai_reservations (provider, created_at);

create table public.ai_provider_status (
  id                   uuid primary key default gen_random_uuid(),
  provider             text not null unique check (length(provider) <= 40),
  last_ok_at           timestamptz,
  last_error_at        timestamptz,
  last_error_code      text check (length(last_error_code) <= 80),
  last_error           text check (length(last_error) <= 300),
  consecutive_failures integer not null default 0,
  last_test_at         timestamptz,
  last_test_ok         boolean,
  last_test_detail     text check (length(last_test_detail) <= 300),
  last_test_by         uuid references public.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.ai_model_evaluations (
  id               uuid primary key default gen_random_uuid(),
  provider         text not null check (length(provider) <= 40),
  model            text not null check (length(model) <= 120),
  task             text not null check (task in ('transcription', 'structured_extraction', 'clarification',
                                                 'evidence_mapping', 'summarization', 'job_writing', 'assistant',
                                                 'intent', 'speech_output')),
  score            double precision not null check (score >= 0 and score <= 1),
  passed           integer not null check (passed >= 0),
  total            integer not null check (total > 0),
  latency_ms       integer check (latency_ms >= 0),
  fixtures_version text not null,
  source           text not null check (source in ('live', 'stand-in', 'fixture')),
  measured_by      uuid references public.users (id) on delete set null,
  measured_at      timestamptz not null default now(),
  check (passed <= total)
);
create index ai_model_evaluations_route_idx on public.ai_model_evaluations (provider, model, task, measured_at);

alter table public.ai_budget_periods enable row level security;
alter table public.ai_reservations enable row level security;
alter table public.ai_provider_status enable row level security;
alter table public.ai_model_evaluations enable row level security;
