-- Hirvello migration 029: invitation-only recruiting workspaces, organization approval, platform admins
-- Purpose:
--   companies.status              where a workspace stands with Hirvello: pending (an organization being verified),
--                                 active, suspended or rejected. Only an active workspace opens.
--   companies.verified_at         when Hirvello verified the business. A small business that sets itself up starts
--                                 unverified, with a limit on its open jobs, until Hirvello verifies it.
--   companies.members_can_invite  whether the workspace's own admins may invite their team (otherwise only Hirvello).
--   users.is_platform_admin       a Hirvello employee who approves organizations and invites their recruiters.
--                                 Granted from the command line only (python -m app.db.platform grant).
--   workspace_invitations         one invitation to one workspace, for one email address and role. Only the SHA-256
--                                 of the link's token is kept. It works once, until it expires.
--   audit_events.actor_role       may also be platform_admin (a change made in the admin portal) or operator (one made
--                                 with python -m app.db.platform), so those changes reach the audit trail.
--
-- Every existing workspace stays as it is: active and verified, with its people and data. The new columns' values
-- for existing rows come from their defaults (verified_at's default is dropped afterwards, so new workspaces start
-- unverified), so no row is updated and no updated_at moves. Additive only: nothing is dropped or renamed, except
-- audit_events' actor_role check, which is replaced by a wider one that every existing row still meets.
-- Only the backend reads or writes these. Needs 001-028 first.

alter table public.companies
  add column status text not null default 'active' check (status in ('pending', 'active', 'suspended', 'rejected')),
  add column verified_at timestamptz default now(),
  add column members_can_invite boolean not null default false;
alter table public.companies alter column verified_at drop default;

alter table public.users add column is_platform_admin boolean not null default false;

alter table public.audit_events drop constraint audit_events_actor_role_check;
alter table public.audit_events add constraint audit_events_actor_role_check
  check (actor_role in ('recruiter', 'admin', 'candidate', 'system', 'platform_admin', 'operator'));

create table public.workspace_invitations (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies (id) on delete cascade,
  email            text not null check (email = lower(email) and position('@' in email) > 1),
  full_name        text not null default '',
  role             public.user_role not null default 'recruiter' check (role <> 'candidate'),
  token_hash       text not null unique check (length(token_hash) = 64),
  invited_by       uuid references public.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  accepted_at      timestamptz,
  accepted_user_id uuid references public.users (id) on delete set null,
  revoked_at       timestamptz,
  check (expires_at > created_at),
  check (accepted_at is null or revoked_at is null)
);
create index workspace_invitations_company_idx on public.workspace_invitations (company_id, created_at);
create index workspace_invitations_email_idx on public.workspace_invitations (email);

-- Private to the API, like every other table (009): with RLS on and no policies, Supabase's anon and authenticated
-- keys can read and write nothing here.
alter table public.workspace_invitations enable row level security;
