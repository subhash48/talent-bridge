-- Hirvello migration 028: agreeing to share a phone number with one employer
-- Purpose: applications.phone_consented_at is when the applicant agreed that this employer may call or text them
-- about this application. From now on a number given without agreeing isn't stored on the application at all.
-- Null on an application with a phone number means it was given before this was asked; those stay as they were.
-- Adds a nullable column only, so no row (or updated_at) changes. Needs 001-027 first.

alter table public.applications add column phone_consented_at timestamptz;
