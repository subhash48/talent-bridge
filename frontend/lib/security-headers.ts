// The HTTP headers every page and route of the website is served with (next.config.ts). No "@/" imports: next.config
// loads this file before the app's path aliases exist.

type Env = Record<string, string | undefined>;
export type Header = { key: string; value: string };

const DEFAULT_STUDIO_URL = "https://studio.hirvello.com";

/** The Marketing Studio's origin: its Preview tool shows the website in a frame (docs/marketing-studio.md). */
export function studioOrigin(env: Env): string {
  try {
    return new URL(env.NEXT_PUBLIC_SANITY_STUDIO_URL?.trim() || DEFAULT_STUDIO_URL).origin;
  } catch {
    return DEFAULT_STUDIO_URL;
  }
}

/** Same rule as lib/site.ts INDEXABLE: only the production deployment asks search engines in. */
export function indexable(env: Env): boolean {
  return env.VERCEL_ENV ? env.VERCEL_ENV === "production" : env.HIRVELLO_NOINDEX !== "true";
}

/**
 * - nosniff: a response is only ever read as the type it says it is.
 * - Referrer-Policy: other sites see where a visitor came from, never the page's path or query.
 * - Permissions-Policy: no location, payment or USB. The camera and the microphone only for this site's own pages
 *   (a recorded application, the assistant's voice input), never for anything framed inside them: a browser still
 *   asks the person each time, and a soft navigation keeps the policy of the page it started on, so this can't be
 *   narrowed to the apply page alone.
 * - frame-ancestors: only this site and the Marketing Studio may show a page in a frame (sign-in can't be clickjacked).
 * - HSTS: browsers keep to HTTPS (no includeSubDomains: other hirvello.com hosts aren't served from here).
 * - X-Robots-Tag on every deployment that isn't production, staging included, as robots.txt and the pages' meta do.
 */
export function securityHeaders(env: Env): Header[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(self), geolocation=(), payment=(), usb=(), microphone=(self)" },
    { key: "Content-Security-Policy", value: `frame-ancestors 'self' ${studioOrigin(env)}` },
    { key: "Strict-Transport-Security", value: "max-age=63072000" },
    ...(indexable(env) ? [] : [{ key: "X-Robots-Tag", value: "noindex, nofollow" }]),
  ];
}
