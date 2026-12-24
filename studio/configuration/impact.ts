/*
 * What a site-wide change affects, so its approver previews those pages first. Pure (tests/impact.test.mjs).
 * Design & Branding, the header and footer and Site settings reach every marketing page; a reusable section reaches
 * the pages it's placed on.
 */
import { documentPath } from "./paths";

export const SITE_WIDE_TYPES = ["designSettings", "navigation", "siteSettings", "sectionBlock"];

/** The marketing pages every site-wide setting reaches (landing pages are added from the dataset). */
export const WEBSITE_PAGES = [
  { title: "Home page", path: "/" },
  { title: "Business HQ", path: "/business" },
  { title: "Product", path: "/product" },
  { title: "Pricing", path: "/pricing" },
  { title: "For recruiters", path: "/for-recruiters" },
  { title: "For candidates", path: "/for-candidates" },
  { title: "For small businesses", path: "/for-small-businesses" },
  { title: "About", path: "/about" },
  { title: "Careers at Hirvello", path: "/about/careers" },
  { title: "Contact", path: "/contact" },
  { title: "Blog", path: "/blog" },
];

export const isSiteWide = (type: string | undefined) => Boolean(type && SITE_WIDE_TYPES.includes(type));

/** What changes when this kind of document changes, in a sentence for the approver. */
export function impactSummary(type: string): string {
  if (type === "designSettings") return "Colours, type, buttons, spacing and motion change on every marketing page.";
  if (type === "navigation") return "The header and footer change on every marketing page.";
  if (type === "siteSettings") return "Default titles and descriptions, the organization's structured data, robots.txt and llms.txt change across the site.";
  return "This section changes on every page it's placed on.";
}

type Doc = { _id: string; _type: string; title?: string; slug?: { current?: string } | null; route?: string | null };

/**
 * The pages to preview: for a reusable section, the documents that place it (`referrers`); for the other site-wide
 * settings, every marketing page plus every landing page. Each path once.
 */
export function affectedPages(type: string, docs: Doc[]): { title: string; path: string }[] {
  const out = new Map<string, string>();
  if (type !== "sectionBlock") for (const page of WEBSITE_PAGES) out.set(page.path, page.title);
  for (const doc of docs) {
    if (type !== "sectionBlock" && doc._type !== "landingPage") continue;
    const path = documentPath(doc);
    if (path && !out.has(path)) out.set(path, doc.title?.trim() || path);
  }
  return [...out].map(([path, title]) => ({ title, path }));
}

/** The Studio's own Preview (Presentation) opened at a page, with drafts shown. */
export const presentationLink = (path: string) => `/presentation?preview=${encodeURIComponent(path.startsWith("/") ? path : "/")}`;
