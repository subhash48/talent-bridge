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

/**
 * The public website that previews open (its /api/draft-mode/enable route checks the preview secret). www.hirvello.com
 * serves it; hirvello.com only redirects there, and a redirect inside the preview frame loses draft mode's cookie.
 */
export const previewOrigin = (process.env.SANITY_STUDIO_PREVIEW_ORIGIN?.trim() || "https://www.hirvello.com").replace(/\/+$/, "");

/**
 * Whoever asks for a review can't also approve it. On by default; a one-person team can turn it off with
 * SANITY_STUDIO_REQUIRE_SECOND_APPROVER=false.
 */
export const requireSecondApprover = process.env.SANITY_STUDIO_REQUIRE_SECOND_APPROVER?.trim().toLowerCase() !== "false";

/**
 * Tests only: a stand-in Sanity API on this computer (e2e/fake-sanity.mjs), so the Studio can be driven in a browser
 * without a real project. Only a loopback address is accepted (localhost, 127.0.0.1), so a stray setting can never
 * send anyone's sign-in to another server. Unset everywhere real.
 */
export function loopbackApiHost(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  try {
    const url = new URL(value);
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    return loopback && url.protocol === "http:" && url.pathname === "/" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
export const apiHost = loopbackApiHost(process.env.SANITY_STUDIO_API_HOST);

export const API_VERSION = "2025-02-19";
