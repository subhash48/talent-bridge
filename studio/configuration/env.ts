/*
 * The Studio's settings, from SANITY_STUDIO_* environment variables. Sanity's build replaces each literal
 * `process.env.SANITY_STUDIO_...` with its value (only that prefix reaches the browser), so they're spelled out in
 * full here. Every value is public: a project id, a dataset name, the website's address. The Studio never holds an API
 * token: editors sign in with their own Sanity account, and Sanity enforces their role on every request.
 * See studio/.env.example and docs/marketing-studio.md.
 */

/** A placeholder keeps `sanity build` working where no project is configured yet (CI); it can't sign anyone in. */
export const projectId = process.env.SANITY_STUDIO_PROJECT_ID?.trim() || "unconfigured";
export const dataset = process.env.SANITY_STUDIO_DATASET?.trim() || "production";

/** The public website that previews open (its /api/draft-mode/enable route checks the preview secret). */
export const previewOrigin = (process.env.SANITY_STUDIO_PREVIEW_ORIGIN?.trim() || "https://hirvello.com").replace(/\/+$/, "");

/**
 * Whoever asks for a review can't also approve it. On by default; a one-person team can turn it off with
 * SANITY_STUDIO_REQUIRE_SECOND_APPROVER=false.
 */
export const requireSecondApprover = process.env.SANITY_STUDIO_REQUIRE_SECOND_APPROVER?.trim().toLowerCase() !== "false";

export const API_VERSION = "2025-02-19";
