# Access and onboarding

Who can get into Hirvello, how, and what decides it. Everything here is enforced by the API; the frontend only
decides what to show and where to send people.

## The three ways in

`/start` (the header's **My Hirvello** when signed out, and every **Get started**) shows three cards:

| Card | For | Main button | Second line |
| --- | --- | --- | --- |
| I'm looking for a job | Candidates | Get started → `/signup` | Already have an account? Sign in → `/login?as=candidate` |
| I run a small business | Simple Hire | Get started → `/signup/business` | Already have an account? Sign in → `/login?as=business` |
| I'm on a hiring team | Recruiting teams | Sign in → `/login?as=recruiter` | New organization? Book a demo → the booking page (`lib/booking.ts`) |

Candidates and small businesses make their own accounts. **Recruiting teams never do**: Hirvello sets up their
workspace after a demo and invites them. "Hire someone personally" (gigs) is no longer a card on `/start`; posting a
gig still works from the candidate portal (`/candidate/gigs/new`), unchanged.

## One sign-in page

`/login` is the only sign-in page: Google, email and password (with show/hide), Forgot password, an emailed sign-in
link for businesses and recruiters, and support and policy links. `?as=candidate|business|recruiter` only changes the
words and where a new account is made; `?next=` is kept through password sign-in, Google, email verification and
invitations. The old `/signin` chooser redirects to `/login` (keeping `next`), and the old `as=employer` means
"anyone".

Where someone lands is computed from `GET /me`, never from the page they used (`lib/auth.ts`):

| Account (from the API) | Lands in |
| --- | --- |
| Candidate | `/candidate` |
| Staff of an **active** Simple Hire workspace | `/hire` |
| Staff of an **active** recruiting workspace | `/recruiter` |
| Platform admin with no workspace | `/admin` |
| More than one of the above (a platform admin on a team) | `/account`, a chooser |
| Staff of a workspace that's pending, suspended or rejected | `/account`, which says why |
| A sign-in with no Hirvello account | the recruiter sign-in: `/onboarding/recruiter`; otherwise finish the candidate account or the business set-up |

`next` is honoured only inside one of the person's own areas (and `/jobs`, `/gigs` for candidates, `/invite/…` and
`/account` for anyone), after resolving `..` and refusing anything that could leave the site.

A candidate signing in on a business or recruiter page, or the reverse, is signed out and pointed at the right page,
so the two kinds of account are never mixed. A wrong password, or an address with no account, always gets the same
"That email and password don't match" and stays on the page.

### The recruiter sign-in's answers

- **Approved** (active recruiting workspace): straight into `/recruiter`.
- **Never invited** (a real sign-in, password or Google, that no organization invited): `/onboarding/recruiter`,
  "Let's get your team onboarded." with Book a demo, Already invited? Sign in, and support. Nothing is created and
  nothing is granted.
- **Waiting for approval** (invited to an organization that's still pending): `/account`, "Your organization is
  waiting for approval". The workspace and its API answer `403 workspace_pending`.
- **Suspended or rejected**: `/account`, with support. The API answers `403 workspace_suspended|workspace_rejected`
  to everyone in it at once, and its jobs leave the job board. One person's access is suspended with
  `users.disabled_at` (`403 account_disabled`).

## Choosing a password

Every form where someone chooses a new password asks for it twice, through one component,
`components/auth/NewPasswordFields.tsx`:

| Form | Page | Component |
| --- | --- | --- |
| Candidate sign-up | `/signup` | `SignupForm` |
| Small business sign-up | `/signup/business` | `BusinessSignupForm` |
| Recruiter or admin, from an invitation | `/invite/…` | `InviteAccept` (`InviteSignup`) |
| Password reset | `/reset-password` | `ResetPasswordForm` |
| A careers-site applicant's first password | `/welcome` | `ResetPasswordForm` |

- The confirmation sits below the new password. Each field has its own show/hide button ("Show password", "Show
  password confirmation").
- As the confirmation is typed, it says "The passwords don't match." as soon as it can no longer match. A confirmation
  that is still the start of the password waits until the person leaves the field or sends the form. A matching one
  says "Passwords match."
- The form refuses to send until the two are exactly the same (`confirmationProblem` in `lib/password.ts`).
- Both fields are `autocomplete="new-password"`, so a password manager can make a password and fill both. Forms that
  don't ask for the email (`/welcome`, invitations) carry a hidden `autocomplete="username"` field, so the manager files
  the password under the right address.
- The confirmation stays in the browser: only the password goes to Supabase Auth. It is never sent, stored or logged.
- `/login` asks for the password once. Google sign-in has no password here.
- There is no change-password page in the account settings yet. Someone who wants a new password uses Forgot password.
- `frontend/tests/new-password-fields.test.mjs` fails if a form that sets a password with Supabase Auth doesn't use
  the component.

## Invitation-only recruiter onboarding

1. The organization books a demo (the existing Google Calendar booking page). Booking grants nothing.
2. Hirvello verifies it and creates it in the admin portal (`/admin` → New organization), **pending** or **active**.
3. Hirvello invites its first admin (`/admin` → the organization → Invite someone).
4. The invitation is emailed (Hirvello's own email when Resend is set up, else Supabase's invitation email, which also
   makes their sign-in). If neither can send it, or the person already has a sign-in, the admin is shown the link to
   pass on. The link is shown once.
5. The invitee opens `/invite/<token>`, signs in or makes a sign-in **with the invited address**, and accepts.
6. When Hirvello approves the organization (if it was pending), they sign in normally from then on.

Invitations (`workspace_invitations`, migration 029) are:

- **secret**: a 256-bit random token; only its SHA-256 is stored, and the API never returns it again;
- **expiring**: `INVITATION_TTL_HOURS` (default 168, 1–720);
- **single-use**: claimed with a conditional UPDATE, so two simultaneous accepts can't both succeed; reissuing to the
  same address revokes the open one;
- **bound** to one organization, one address (the signed-in, verified Supabase address must match) and one role
  (`recruiter` or `admin`, never `candidate`);
- refused for a candidate's address, someone already in another workspace, and a suspended or rejected organization.

**Team invitations.** An organization's admins may invite their own team only when Hirvello turns it on for that
organization (`companies.members_can_invite`, "Allow team invitations" in the admin portal). They can only invite
into their own workspace, only as recruiters, and the card appears in their Settings only then.

## Small businesses

Self-service and no demo: `/signup/business` (Google, or name, email and password) → verify the email →
`/onboarding/workspace` (business name, where it is, their name, and agreeing to the Terms and Privacy Policy) →
Simple Hire. The API makes only a **simple** workspace here (`mode: "full"` is `403 recruiters_by_invitation`), only
for a verified address, at most 5 per IP address per hour (`429 too_many_workspaces`), and never by silently joining an
existing workspace (`409 added_by_a_team`).

A new business is **active but unverified** (`companies.verified_at` null). Until Hirvello verifies it in the admin
portal, it may keep **3** open, public jobs on the job board (`403 publish_limit`, `services/publishing.py`); drafts and
private jobs are unlimited, and recruiting workspaces are never limited. How a workspace hires can no longer be
changed by the workspace (`403 mode_change_not_allowed`); Hirvello can change it in the admin portal.

Applicant contact details are visible to a small business as before; the limit above is what slows down a fake one.

## Roles and permissions

No new role table: the existing `users.role` and `companies` columns carry it.

| Who | Record | May |
| --- | --- | --- |
| Candidate | `users.role = candidate` + their `candidates` row | `/candidate/*` and their own data only |
| Small business member | `role recruiter/admin` in a `workspace_mode = simple` company | `/hire`, their company's data only |
| Recruiter | `role recruiter` in a `full` company | `/recruiter`, their company's data only |
| Org admin | `role admin` in a company | the above, plus the workspace's name and location; team invitations when allowed |
| Platform admin | `users.is_platform_admin`, granted only from the command line | `/admin` and `/api/v1/admin/*` |

Every staff request runs in a database session scoped to the person's company (`core/tenancy.py`), now including
`workspace_invitations`; a company that isn't **active** opens nothing (`require_workspace`). The admin router is
mounted behind `require_platform_admin`. `workspace_invitations` has row-level security on with no policies, like the
other tables: only the backend (service connection) reads it. The service key never reaches the browser.

Every administrative change is an `audit_events` row (`organization.created`, `organization.status_changed`,
`organization.verified`, `organization.team_invites_allowed`, `organization.mode_changed`, `invitation.created`,
`invitation.accepted`, `invitation.revoked`, `member.suspended`, `member.restored`, `workspace.created`,
`platform.admin_granted`), readable in the admin portal.

## Operating it

```bash
cd backend
python -m app.db.platform grant ops@hirvello.com --name "Hirvello Ops"   # needs an existing Supabase sign-in
python -m app.db.platform list
python -m app.db.platform organization "Northwind Talent" --website https://northwind.example        # pending
python -m app.db.platform status northwind-talent active
python -m app.db.platform invite jordan@northwind.example --organization northwind-talent --admin
python -m app.db.platform revoke ops@hirvello.com
```

Everything except `grant`/`revoke` can be done in `/admin` too.

**Settings.** `FRONTEND_URL` must be the live site on the backend (Railway): invitation emails link to
`$FRONTEND_URL/invite/<token>`. (The admin portal always shows a link on the site it's opened on.)
`INVITATION_TTL_HOURS` is optional. Supabase's **Redirect URLs** must include `/auth/callback` and `/auth/confirm` on
the site (already true for `hirvello.com/**`).

An invitee who joined through Supabase's invitation email has no password yet: they sign in with Google, the emailed
sign-in link, or Forgot password.

## Migration 029

`supabase/migrations/029_onboarding_access.sql` only adds:

- `companies.status` (default `active`), `companies.verified_at` (existing rows get the migration's time; new rows
  start null), `companies.members_can_invite` (default false);
- `users.is_platform_admin` (default false);
- the `workspace_invitations` table;
- two more allowed values in `audit_events.actor_role`'s check: `platform_admin` and `operator`.

No row is rewritten or deleted, every existing workspace stays active and verified, and existing users keep exactly
the access they had. The previous release ignores the new columns, so: apply 029, then deploy.

**Rollback.** Redeploy the previous release; it works with 029 applied. To remove 029 as well (only if nothing depends
on it yet):

```sql
drop table if exists public.workspace_invitations;
alter table public.users drop column if exists is_platform_admin;
alter table public.companies drop column if exists members_can_invite,
  drop column if exists verified_at, drop column if exists status;
-- Only once no audit event was recorded by a platform admin or operator (or after deleting those events):
alter table public.audit_events drop constraint audit_events_actor_role_check;
alter table public.audit_events add constraint audit_events_actor_role_check
  check (actor_role in ('recruiter', 'admin', 'candidate', 'system'));
```
