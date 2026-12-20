-- Hirvello migration 030: subscriptions, billing and AI credits
-- Purpose:
--   billing_accounts        one billing scope: a candidate (users.id) or a workspace (companies.id), never both, each at
--                           most once. Holds the Stripe customer id, never a card.
--   billing_subscriptions   the account's Stripe subscription as verified webhooks last reported it. One per account.
--   billing_grants          plans Hirvello gives without payment: no-card trials, promotions, founding-customer and beta
--                           access, administrators' assignments. Each ends or is revoked; none ever charges.
--   billing_history         what happened to an account's plan (subscribed, upgraded, cancelled, a failed payment...).
--   billing_events          Stripe webhook events by Stripe's id, so a repeated delivery is never applied twice.
--   ai_credit_periods       an account's AI credits for one calendar month: allocation, adjustment, used.
--   ai_credit_transactions  every credit movement (usage, refund, adjustment), append-only.
--   ai_generations          gains account_id, credits, input_tokens, output_tokens and cost_micros, so AI cost can be
--                           read per workspace.
--
-- Prices and plan limits are not stored: app/billing/catalog.py is the catalog and rows name a plan by its code.
-- Additive only: nothing existing is changed, dropped or rewritten, and no row is inserted. With no billing rows an
-- account is on its category's default plan, and with BILLING_ENFORCED unset (the default) no limit is enforced, so
-- every existing user keeps exactly the access they have until enforcement is turned on (docs/billing.md).
-- Only the backend reads or writes these tables. Needs 001-029 first.

create table public.billing_accounts (
  id                  uuid primary key default gen_random_uuid(),
  category            text not null check (category in ('candidate', 'small_business', 'recruiter')),
  company_id          uuid unique references public.companies (id) on delete restrict,
  user_id             uuid unique references public.users (id) on delete restrict,
  stripe_customer_id  text unique check (stripe_customer_id like 'cus\_%'),
  checkout_session_id text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint billing_accounts_one_scope check ((company_id is null) <> (user_id is null)),
  constraint billing_accounts_candidate_is_a_person check ((category = 'candidate') = (user_id is not null))
);

create table public.billing_subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  account_id             uuid not null unique references public.billing_accounts (id) on delete restrict,
  stripe_subscription_id text not null unique check (stripe_subscription_id like 'sub\_%'),
  plan_code              text not null check (plan_code ~ '^(candidate|small_business|recruiter)_[a-z0-9_]+$'),
  interval               text not null check (interval in ('month', 'year')),
  status                 text not null check (status in ('trialing', 'active', 'past_due', 'unpaid', 'canceled',
                                                         'incomplete', 'incomplete_expired', 'paused')),
  stripe_price_id        text,
  unit_amount_cents      integer check (unit_amount_cents >= 0),
  currency               text,
  current_period_start   timestamptz,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  cancel_at              timestamptz,
  canceled_at            timestamptz,
  ended_at               timestamptz,
  trial_end              timestamptz,
  past_due_since         timestamptz,
  scheduled_plan_code    text check (scheduled_plan_code ~ '^(candidate|small_business|recruiter)_[a-z0-9_]+$'),
  scheduled_interval     text check (scheduled_interval in ('month', 'year')),
  scheduled_change_at    timestamptz,
  synced_at              timestamptz not null default now(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index billing_subscriptions_status_idx on public.billing_subscriptions (status);

create table public.billing_grants (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.billing_accounts (id) on delete restrict,
  plan_code  text not null check (plan_code ~ '^(candidate|small_business|recruiter)_[a-z0-9_]+$'),
  kind       text not null check (kind in ('trial', 'promotion', 'founding', 'beta', 'admin')),
  starts_at  timestamptz not null default now(),
  ends_at    timestamptz,
  revoked_at timestamptz,
  reason     text not null default '' check (length(reason) <= 500),
  created_by uuid references public.users (id) on delete set null,
  revoked_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index billing_grants_account_idx on public.billing_grants (account_id, created_at);

create table public.billing_history (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid not null references public.billing_accounts (id) on delete restrict,
  kind            text not null,
  from_plan       text,
  to_plan         text,
  from_status     text,
  to_status       text,
  source          text not null check (source in ('stripe', 'admin', 'customer', 'system')),
  stripe_event_id text,
  actor_user_id   uuid references public.users (id) on delete set null,
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
create index billing_history_account_idx on public.billing_history (account_id, created_at);
create index billing_history_kind_idx on public.billing_history (kind, created_at);

create table public.billing_events (
  id              uuid primary key default gen_random_uuid(),
  stripe_event_id text not null unique check (stripe_event_id like 'evt\_%'),
  type            text not null,
  livemode        boolean not null default false,
  stripe_created  timestamptz,
  object_id       text,
  account_id      uuid references public.billing_accounts (id) on delete set null,
  status          text not null default 'received' check (status in ('received', 'processed', 'ignored', 'failed')),
  attempts        integer not null default 0,
  error           text,
  received_at     timestamptz not null default now(),
  processed_at    timestamptz
);
create index billing_events_status_idx on public.billing_events (status, received_at);

create table public.ai_credit_periods (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references public.billing_accounts (id) on delete restrict,
  period_start timestamptz not null,
  period_end   timestamptz not null,
  allocation   integer not null default 0,
  adjustment   integer not null default 0,
  used         integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint ai_credit_periods_account_month unique (account_id, period_start),
  constraint ai_credit_periods_used_nonnegative check (used >= 0),
  constraint ai_credit_periods_allocation_nonnegative check (allocation >= 0),
  constraint ai_credit_periods_balance_nonnegative check (allocation + adjustment >= 0),
  check (period_end > period_start)
);

create table public.ai_credit_transactions (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references public.billing_accounts (id) on delete restrict,
  period_id     uuid not null references public.ai_credit_periods (id) on delete restrict,
  kind          text not null check (kind in ('usage', 'refund', 'adjustment')),
  credits       integer not null,
  action        text,
  user_id       uuid references public.users (id) on delete set null,
  actor_user_id uuid references public.users (id) on delete set null,
  reason        text not null default '' check (length(reason) <= 500),
  created_at    timestamptz not null default now(),
  check ((kind = 'usage' and credits < 0) or (kind = 'refund' and credits > 0) or (kind = 'adjustment' and credits <> 0))
);
create index ai_credit_transactions_account_idx on public.ai_credit_transactions (account_id, created_at);

alter table public.ai_generations
  add column account_id    uuid references public.billing_accounts (id) on delete set null,
  add column credits       integer not null default 0,
  add column input_tokens  integer,
  add column output_tokens integer,
  add column cost_micros   bigint;
create index ai_generations_account_idx on public.ai_generations (account_id, created_at);

-- Private to the API, like every other table (009): with RLS on and no policies, Supabase's anon and authenticated
-- keys can read and write nothing here. Billing data is never read from the browser.
alter table public.billing_accounts enable row level security;
alter table public.billing_subscriptions enable row level security;
alter table public.billing_grants enable row level security;
alter table public.billing_history enable row level security;
alter table public.billing_events enable row level security;
alter table public.ai_credit_periods enable row level security;
alter table public.ai_credit_transactions enable row level security;
