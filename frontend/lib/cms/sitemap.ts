import type { MetadataRoute } from "next";

import { absoluteUrl } from "@/lib/cms/metadata";

/*
 * What goes in /sitemap.xml (the website's pages, its landing pages and its live articles, less anything hidden from
 * search engines) and what robots.txt keeps crawlers out of. Pure, so tests/cms.test.mjs can check both.
 */

/** The public website's pages, in the order a visitor meets them. */
export const PUBLIC_PAGES = [
  "/",
  "/business",
  "/product",
  "/pricing",
  "/for-recruiters",
  "/for-candidates",
  "/for-small-businesses",
  "/jobs",
  "/gigs",
  "/about",
  "/about/careers",
  "/contact",
  "/privacy",
  "/terms",
] as const;

// The Studio's page documents, by the path they edit (a noIndex on one keeps its page out).
const PAGE_DOCUMENTS: Record<string, string> = {
  homePage: "/",
  recruitersPage: "/for-recruiters",
  candidatesPage: "/for-candidates",
  smallBusinessPage: "/for-small-businesses",
  pricingPage: "/pricing",
};

/** Signed-in areas, sign-in itself, the API and the development-only demo: never crawled, never in the sitemap. */
export const PRIVATE_PATHS = [
  "/api/",
  "/recruiter",
  "/candidate",
  "/hire",
  "/login",
  "/signin",
  "/account",
  "/invite/",
  "/admin",
  "/signup",
  "/start",
  "/welcome",
  "/onboarding",
  "/forgot-password",
  "/reset-password",
  "/auth/",
  "/demo/",
];

type Dated = { slug?: string; updatedAt?: string };
type SitemapContent = { posts?: Dated[]; landings?: Dated[]; hidden?: { _id?: string; route?: string }[] } | null;

const SLUG = /^[a-z0-9-]{1,120}$/;
const usable = (items: Dated[] | undefined) => (items ?? []).filter((item): item is { slug: string; updatedAt?: string } => Boolean(item.slug && SLUG.test(item.slug)));
// A landing page's address can't be one of the website's own (the Studio refuses those); checked again here.
const OWN_FIRST_SEGMENTS = new Set([...PUBLIC_PAGES, "/blog", ...PRIVATE_PATHS].map((path) => path.split("/")[1]).filter(Boolean));

/** The paths an editor hid from search engines, from the documents marked noIndex. */
export function hiddenPaths(hidden: { _id?: string; route?: string }[] | undefined): Set<string> {
  return new Set(
    (hidden ?? []).map((doc) => (doc.route ? doc.route : doc._id ? PAGE_DOCUMENTS[doc._id.replace(/^drafts\./, "")] : undefined)).filter((path): path is string => Boolean(path)),
  );
}

export function sitemapEntries(content: SitemapContent, base: string): MetadataRoute.Sitemap {
  const hidden = hiddenPaths(content?.hidden);
  const posts = usable(content?.posts);
  const landings: MetadataRoute.Sitemap = usable(content?.landings)
    .filter((landing) => !OWN_FIRST_SEGMENTS.has(landing.slug))
    .map((landing) => ({ url: absoluteUrl(`/${landing.slug}`, base), changeFrequency: "monthly" as const, priority: 0.6, ...(landing.updatedAt ? { lastModified: landing.updatedAt } : {}) }));
  const pages: MetadataRoute.Sitemap = [
    ...PUBLIC_PAGES.filter((path) => !hidden.has(path)).map((path) => ({
      url: absoluteUrl(path, base),
      changeFrequency: path === "/" || path === "/jobs" ? ("daily" as const) : ("monthly" as const),
      priority: path === "/" ? 1 : 0.7,
    })),
    ...landings,
  ];
  if (!posts.length || hidden.has("/blog")) return pages;
  const newest = posts.map((post) => post.updatedAt).filter(Boolean).sort().at(-1);
  return [
    ...pages,
    { url: absoluteUrl("/blog", base), changeFrequency: "weekly", priority: 0.6, ...(newest ? { lastModified: newest } : {}) },
    ...posts.map((post) => ({ url: absoluteUrl(`/blog/${post.slug}`, base), changeFrequency: "monthly" as const, priority: 0.6, ...(post.updatedAt ? { lastModified: post.updatedAt } : {}) })),
  ];
}

// AI crawlers, as the Studio names them (studio/configuration/robots.ts; tests/robots.test.mjs keeps the two equal).
export const AI_TRAINING_CRAWLERS = ["GPTBot", "ClaudeBot", "anthropic-ai", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "meta-externalagent"];
export const AI_ANSWER_CRAWLERS = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"];

export type RobotsSettings = { aiCrawlers?: string; disallow?: string[] } | null;

const EXTRA_PATH = /^\/[a-z0-9][a-z0-9/_-]{0,99}$/;

/** The Studio's extra paths that are safe to add: never the whole site, never a pattern, at most 20. */
export const extraDisallow = (paths: string[] | undefined) =>
  [...new Set((paths ?? []).filter((path) => typeof path === "string" && EXTRA_PATH.test(path) && !PRIVATE_PATHS.includes(path)))].slice(0, 20);

/**
 * robots.txt rules: everything public is open apart from the Studio's extra paths; the private paths are always
 * closed; AI crawlers as the Studio chose. A deployment that isn't production (a preview) is closed entirely.
 */
export function robotsRules(base: string, vercelEnv: string | undefined, settings?: RobotsSettings): MetadataRoute.Robots {
  if (vercelEnv && vercelEnv !== "production") return { rules: [{ userAgent: "*", disallow: "/" }] };
  const disallow = [...PRIVATE_PATHS, ...extraDisallow(settings?.disallow)];
  const blocked = settings?.aiCrawlers === "block" ? [...AI_TRAINING_CRAWLERS, ...AI_ANSWER_CRAWLERS] : settings?.aiCrawlers === "no-training" ? AI_TRAINING_CRAWLERS : [];
  return {
    rules: [{ userAgent: "*", allow: "/", disallow }, ...(blocked.length ? [{ userAgent: blocked, disallow: "/" }] : [])],
    sitemap: absoluteUrl("/sitemap.xml", base),
    host: base,
  };
}
