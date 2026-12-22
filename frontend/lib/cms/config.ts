/*
 * Where the Marketing Studio's content lives (Sanity), read from the environment. Every value is optional: with no
 * project id the website shows its built-in copy, exactly as it did before the Studio existed, and nothing is fetched.
 * See docs/marketing-studio.md.
 *
 * Only NEXT_PUBLIC_ values can reach the browser, and those here are public by design (a project id and a dataset
 * name). The read token and the webhook secret are server-only: they are read where they are used (lib/cms/client.ts,
 * app/api/revalidate/route.ts) and never imported into a client component.
 */

/** Sanity's API version: dated, so a later change to the API can't change what these queries return. */
export const SANITY_API_VERSION = "2025-02-19";

/** How long published content may be served from the cache when no publish webhook arrives (seconds). */
export const CMS_REVALIDATE_SECONDS = 600;

/** The cache tag on every published-content fetch. A publish (app/api/revalidate) expires it. */
export const CMS_CACHE_TAG = "cms";

const PROJECT_ID_PATTERN = /^[a-z0-9-]{1,64}$/;
const DATASET_PATTERN = /^[a-z0-9_-]{1,64}$/;

/**
 * Where the website is served: www.hirvello.com (hirvello.com redirects there with a 308). Canonical URLs, the sitemap,
 * robots.txt and structured data all name this host, so search engines index the address visitors end up on.
 */
export const DEFAULT_SITE_URL = "https://www.hirvello.com";

/** The website's own address, for canonical URLs, the sitemap and structured data. No trailing slash. */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim() || DEFAULT_SITE_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return DEFAULT_SITE_URL;
    return url.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export type CmsConfig = {
  configured: boolean;
  projectId: string;
  dataset: string;
  /** A stand-in API for tests (e2e/fake-sanity.mjs). Unset in every real deployment. */
  apiHost: string | undefined;
  /** The Studio's address, for "Edit in Studio" links in preview mode. */
  studioUrl: string;
};

export function readCmsConfig(env: Record<string, string | undefined> = process.env): CmsConfig {
  const projectId = env.NEXT_PUBLIC_SANITY_PROJECT_ID?.trim() ?? "";
  const dataset = env.NEXT_PUBLIC_SANITY_DATASET?.trim() || "production";
  const apiHost = env.SANITY_API_HOST?.trim() || undefined;
  return {
    configured: PROJECT_ID_PATTERN.test(projectId) && DATASET_PATTERN.test(dataset),
    projectId,
    dataset,
    apiHost: apiHost && /^https?:\/\//.test(apiHost) ? apiHost.replace(/\/+$/, "") : undefined,
    studioUrl: env.NEXT_PUBLIC_SANITY_STUDIO_URL?.trim().replace(/\/+$/, "") || "https://studio.hirvello.com",
  };
}

export const cmsConfig = readCmsConfig();
