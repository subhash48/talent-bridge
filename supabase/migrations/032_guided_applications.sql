-- Hirvello migration 032: applying by describing your experience, structured evidence, and consented access to recordings
-- Purpose:
--   jobs.guided_applications     the employer lets applicants to this job describe their experience (a short recording,
--                                voice or text) instead of only sending a résumé. Off for every existing job.
--   applications.shortlisted_at  a person shortlisted the application (who, in shortlisted_by). Nothing sets it but a
--   applications.shortlisted_by  recruiter's own action; a recording can only be asked for after it.
--   applications.withdrawn_at    the candidate withdrew the application themselves.
--   candidate_career_profiles    the candidate's own reusable career profile: the experiences they confirmed in earlier
--                                applications. Theirs alone: no employer query reads it.
--   application_drafts           an application in progress: the method chosen, the consents given, the answer, its
--                                transcript, the details read from it, the follow-up questions, and how far processing
--                                got, so a refresh or a dropped connection loses nothing. One per candidate and job.
--   application_media            a private recording (the picture and sound, or the sound alone): where it is stored,
--                                what was checked about it, when it expires and whether a hold keeps it.
--   application_submissions      what was submitted, frozen: one versioned snapshot per submission, never edited.
--   application_evidence         the evidence a screening run found for each of the job's criteria: the candidate's
--                                statement, its context, what they did themselves, tools, outcome, where exactly it comes
--                                from (source, span, time in the recording), and how well it is supported. A row never
--                                says "verified": that takes a row in evidence_verifications.
--   evidence_verifications       a reviewer's record that they independently verified a criterion, how, and who they are.
--   media_access_grants          a recruiter's request to open a shortlisted applicant's recording, the candidate's
--                                answer, and its expiry or revocation. At most one open request per application.
--
-- Additive only: nothing existing is changed, dropped or rewritten, and no row is inserted. Every new column is
-- nullable or has a default, so code from before this migration keeps reading and writing as it did, and with
-- VIDEO_APPLICATIONS_ENABLED unset (the default) no route offers any of it (docs/video-applications.md).
-- Only the backend reads or writes these tables. Needs 001-031 first.

alter table public.jobs add column guided_applications boolean not null default false;

alter table public.applications
  add column shortlisted_at timestamptz,
  add column shortlisted_by uuid references public.users (id) on delete set null,
  add column withdrawn_at   timestamptz;

create table public.candidate_career_profiles (
  id           uuid primary key default gen_random_uuid(),
  candidate_id uuid not null unique references public.candidates (id) on delete cascade,
  experiences  jsonb not null default '[]'::jsonb,
  skills       jsonb not null default '[]'::jsonb,
  revision     integer not null default 1 check (revision >= 1),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.application_drafts (
  id                    uuid primary key default gen_random_uuid(),
  candidate_id          uuid not null references public.candidates (id) on delete cascade,
  job_id                uuid not null references public.jobs (id) on delete cascade,
  status                text not null default 'open' check (status in ('open', 'submitted')),
  method                text check (method in ('video', 'voice', 'text')),
  revision              integer not null default 1 check (revision >= 1),
  -- Agreeing to be recorded and to have the answer processed. Sharing a recording is asked separately, later, per
  -- request (media_access_grants).
  consent_version       text,
  recording_consent_at  timestamptz,
  processing_consent_at timestamptz,
  answer_text           text check (answer_text is null or length(answer_text) <= 12000),
  transcript            jsonb,
  details               jsonb not null default '{}'::jsonb,
  clarifications        jsonb not null default '[]'::jsonb,
  contact               jsonb not null default '{}'::jsonb,
  resume_id             uuid references public.candidate_resumes (id) on delete set null,
  processing_status     text not null default 'idle'
                        check (processing_status in ('idle', 'transcribing', 'extracting', 'ready', 'needs_input', 'failed')),
  processing_code       text,
  processing_attempt    integer not null default 0 check (processing_attempt >= 0),
  processing_started_at timestamptz,
  application_id        uuid references public.applications (id) on delete set null,
  expires_at            timestamptz not null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (candidate_id, job_id)
);
create index application_drafts_expiry_idx on public.application_drafts (expires_at) where status = 'open';

create table public.application_media (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references public.candidates (id) on delete cascade,
  draft_id        uuid references public.application_drafts (id) on delete set null,
  application_id  uuid references public.applications (id) on delete set null,
  kind            text not null check (kind in ('video', 'audio')),
  status          text not null default 'uploading' check (status in ('uploading', 'ready', 'rejected', 'deleted')),
  storage_key     text not null unique,
  content_type    text not null,
  declared_bytes  bigint not null check (declared_bytes > 0),
  received_bytes  bigint not null default 0 check (received_bytes >= 0),
  parts           integer not null default 0 check (parts >= 0),
  size_bytes      bigint check (size_bytes is null or size_bytes > 0),
  declared_ms     integer check (declared_ms is null or declared_ms >= 0),
  duration_ms     integer check (duration_ms is null or duration_ms >= 0),
  duration_source text check (duration_source in ('container', 'declared')),
  sha256          text,
  rejected_reason text,
  retention_hold  boolean not null default false,
  hold_reason     text,
  expires_at      timestamptz,
  deleted_at      timestamptz,
  deleted_reason  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index application_media_draft_idx on public.application_media (draft_id);
create index application_media_application_idx on public.application_media (application_id);
create index application_media_expiry_idx on public.application_media (expires_at) where status in ('uploading', 'ready');

create table public.application_submissions (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  draft_id       uuid references public.application_drafts (id) on delete set null,
  version        integer not null check (version >= 1),
  method         text not null check (method in ('video', 'voice', 'text')),
  snapshot       jsonb not null,
  sha256         text not null,
  -- Set when retention or a withdrawal removed what the candidate said: the snapshot then keeps only its shape.
  redacted_at    timestamptz,
  retention_hold boolean not null default false,
  hold_reason    text,
  submitted_at   timestamptz not null default now(),
  unique (application_id, version)
);

create table public.application_evidence (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references public.applications (id) on delete cascade,
  run_id              uuid not null references public.screening_runs (id) on delete cascade,
  criteria_version_id uuid not null references public.screening_criteria_versions (id) on delete restrict,
  criterion_id        text not null,
  position            integer not null default 0 check (position >= 0),
  -- What the material itself supports. "Independently verified" is deliberately not a value here: nothing read
  -- from a candidate's material, by rules or by a model, can say so. See evidence_verifications.
  support_level       text not null
                      check (support_level in ('no_information', 'mentioned_only', 'described_with_example', 'artifact_supplied')),
  statement           text,
  context             text,
  individual_action   text,
  tools               jsonb not null default '[]'::jsonb,
  outcome             text,
  metric              text,
  source_type         text check (source_type in ('transcript', 'typed_answer', 'clarification', 'candidate_entry',
                                                  'resume', 'accepted_material', 'application_answer')),
  source_id           uuid,
  excerpt             text,
  span_start          integer,
  span_end            integer,
  document_location   text,
  t_start_ms          integer check (t_start_ms is null or t_start_ms >= 0),
  t_end_ms            integer check (t_end_ms is null or t_end_ms >= 0),
  candidate_corrected boolean not null default false,
  unresolved_gaps     jsonb not null default '[]'::jsonb,
  mapped_by           text not null default 'rules' check (mapped_by in ('rules', 'ai')),
  match               text not null default 'exact' check (match in ('exact', 'related', 'alternative', 'suggested', 'none')),
  created_at          timestamptz not null default now(),
  constraint application_evidence_span
    check ((span_start is null) = (span_end is null) and (span_start is null or (span_start >= 0 and span_end >= span_start))),
  -- Missing evidence is unknown, never a claim: a "no information" row carries no statement and no excerpt.
  constraint application_evidence_nothing_is_nothing
    check (support_level <> 'no_information' or (statement is null and excerpt is null and source_type is null)),
  -- Anything that is evidence says where it comes from.
  constraint application_evidence_cited
    check (support_level = 'no_information' or (source_type is not null and excerpt is not null))
);
create index application_evidence_application_idx on public.application_evidence (application_id, run_id);

create table public.evidence_verifications (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  criterion_id   text not null,
  method         text not null check (method in ('reference', 'work_sample', 'credential_check', 'artifact_review', 'other')),
  note           text not null check (length(trim(note)) between 1 and 1000),
  verified_by    uuid references public.users (id) on delete set null,
  verifier_name  text not null,
  verified_at    timestamptz not null default now(),
  revoked_at     timestamptz,
  revoked_by     uuid references public.users (id) on delete set null
);
create index evidence_verifications_application_idx on public.evidence_verifications (application_id, criterion_id);

create table public.media_access_grants (
  id                      uuid primary key default gen_random_uuid(),
  application_id          uuid not null references public.applications (id) on delete cascade,
  requested_by            uuid references public.users (id) on delete set null,
  requested_at            timestamptz not null default now(),
  reason                  text check (reason is null or length(reason) <= 300),
  status                  text not null default 'requested'
                          check (status in ('requested', 'approved', 'declined', 'revoked', 'expired')),
  decided_at              timestamptz,
  sharing_consent_version text,
  expires_at              timestamptz,
  revoked_at              timestamptz,
  revoked_by_role         text check (revoked_by_role in ('candidate', 'recruiter', 'admin', 'system')),
  constraint media_access_grants_approval_is_consented
    check (status <> 'approved' or (decided_at is not null and sharing_consent_version is not null and expires_at is not null))
);
create unique index media_access_grants_one_open_key on public.media_access_grants (application_id)
  where status in ('requested', 'approved');
create index media_access_grants_application_idx on public.media_access_grants (application_id, requested_at);

alter table public.candidate_career_profiles enable row level security;
alter table public.application_drafts enable row level security;
alter table public.application_media enable row level security;
alter table public.application_submissions enable row level security;
alter table public.application_evidence enable row level security;
alter table public.evidence_verifications enable row level security;
alter table public.media_access_grants enable row level security;
