-- Hirvello migration 034: voluntary self-identification on a video application
-- Purpose: a Small Business video application asks, optionally, for gender, veteran status and ethnicity. The
-- answers join the candidate's own voluntary demographic answers (migration 014), which stay apart from every
-- application: nothing an employer sees, no snapshot, search, sort, filter, ranking or AI context reads them
-- (backend/app/services/video_apply/submit.py writes them; nothing reads them).
-- Additive: two new nullable columns, and two more values allowed for race_ethnicity.

alter table public.candidate_demographics
  add column gender text check (gender in ('female', 'male', 'non_binary', 'another_identity', 'prefer_not_to_say')),
  add column veteran_status text check (veteran_status in ('protected_veteran', 'not_protected_veteran', 'prefer_not_to_say'));

-- The US equal employment opportunity categories include two that 014's list left out. The check is replaced by a
-- wider one in the same transaction: every value allowed before is still allowed, so no row can fail it.
-- migration-review: widening an allowed-values check (drop and re-add with a superset); no data changes, and the running code never writes race_ethnicity outside the new list.
alter table public.candidate_demographics drop constraint candidate_demographics_race_ethnicity_check;
alter table public.candidate_demographics add constraint candidate_demographics_race_ethnicity_check check (race_ethnicity in (
  'american_indian_alaska_native', 'asian', 'black', 'hispanic_latino', 'middle_eastern_north_african',
  'native_hawaiian_pacific_islander', 'white', 'multiracial', 'another_identity', 'prefer_not_to_say'));
