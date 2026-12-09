-- Hirvello migration 027: Hirvello Gigs, people hiring people for services (tutoring, coaching, design...)
-- Purpose: any candidate account can post a request and respond to others'. Separate from employers' jobs: a gig
-- never gives anyone workspace rights, and no workspace ever reads these tables.
--   gigs            a request: what, where, budget, schedule; draft, published, under review, closed or removed
--   gig_responses   one person's response to a request, and where it stands
--   gig_messages    the private conversation between the requester and one responder
--   gig_reports     reports of a request, response or message, for moderation
--   gig_blocks      people a person has blocked: they can't respond to or message each other
--   saved_gigs      requests a person saved
-- Only the backend reads or writes them. Needs 001-026 first.

create table public.gigs (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references public.candidates (id) on delete cascade,
  title              text not null check (length(trim(title)) between 3 and 120),
  category           text not null check (category in ('tutoring', 'academic', 'sports_coaching', 'language', 'fitness',
                       'design', 'video', 'web', 'admin', 'part_time', 'other')),
  description        text not null check (length(trim(description)) between 20 and 4000),
  mode               text not null default 'remote' check (mode in ('remote', 'in_person', 'either')),
  location           text check (location is null or length(location) <= 120),
  budget_min         integer check (budget_min is null or budget_min >= 0),
  budget_max         integer check (budget_max is null or budget_max >= 0),
  currency           text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  payment_unit       text not null default 'hour' check (payment_unit in ('hour', 'session', 'week', 'month', 'fixed')),
  recurrence         text not null default 'one_time' check (recurrence in ('one_time', 'recurring')),
  sessions_per_week  integer check (sessions_per_week is null or sessions_per_week between 1 and 14),
  duration           text check (duration is null or length(duration) <= 120),
  schedule           text check (schedule is null or length(schedule) <= 200),
  skills             jsonb not null default '[]'::jsonb,
  contact_preference text not null default 'in_app' check (contact_preference in ('in_app', 'video_call', 'phone_after_agreement')),
  deadline           date,
  status             text not null default 'draft' check (status in ('draft', 'published', 'under_review', 'closed', 'removed')),
  moderation_note    text,
  report_count       integer not null default 0 check (report_count >= 0),
  published_at       timestamptz,
  closed_at          timestamptz,
  close_reason       text check (close_reason is null or close_reason in ('filled', 'no_longer_needed', 'other')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (budget_min is null or budget_max is null or budget_min <= budget_max)
);

create index gigs_listed_idx on public.gigs (status, published_at desc);
create index gigs_owner_idx on public.gigs (owner_id, updated_at desc);

create table public.gig_responses (
  id            uuid primary key default gen_random_uuid(),
  gig_id        uuid not null references public.gigs (id) on delete cascade,
  responder_id  uuid not null references public.candidates (id) on delete cascade,
  message       text not null check (length(trim(message)) between 10 and 2000),
  proposed_rate text check (proposed_rate is null or length(proposed_rate) <= 80),
  availability  text check (availability is null or length(availability) <= 200),
  status        text not null default 'submitted' check (status in ('submitted', 'shortlisted', 'selected', 'declined', 'withdrawn')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (gig_id, responder_id)
);

create index gig_responses_responder_idx on public.gig_responses (responder_id, created_at desc);

create table public.gig_messages (
  id          uuid primary key default gen_random_uuid(),
  response_id uuid not null references public.gig_responses (id) on delete cascade,
  sender_id   uuid not null references public.candidates (id) on delete cascade,
  body        text not null check (length(trim(body)) between 1 and 2000),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);

create index gig_messages_response_idx on public.gig_messages (response_id, created_at);

create table public.gig_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.candidates (id) on delete cascade,
  gig_id      uuid references public.gigs (id) on delete cascade,
  response_id uuid references public.gig_responses (id) on delete cascade,
  reason      text not null check (reason in ('spam', 'scam', 'inappropriate', 'unsafe', 'other')),
  details     text check (details is null or length(details) <= 1000),
  status      text not null default 'open' check (status in ('open', 'reviewed')),
  created_at  timestamptz not null default now(),
  check (num_nonnulls(gig_id, response_id) = 1)
);

create unique index gig_reports_once_idx on public.gig_reports (reporter_id, coalesce(gig_id, response_id));

create table public.gig_blocks (
  id         uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.candidates (id) on delete cascade,
  blocked_id uuid not null references public.candidates (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.saved_gigs (
  id           uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates (id) on delete cascade,
  gig_id       uuid not null references public.gigs (id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (candidate_id, gig_id)
);

alter table public.gigs enable row level security;
alter table public.gig_responses enable row level security;
alter table public.gig_messages enable row level security;
alter table public.gig_reports enable row level security;
alter table public.gig_blocks enable row level security;
alter table public.saved_gigs enable row level security;
