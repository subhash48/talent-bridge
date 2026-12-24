/*
 * Landing page addresses (hirvello.com/<slug>). A landing page can't take the address of a page the website already
 * has, a part of the product, or a file the site serves: those are reserved. frontend/tests/landing.test.mjs checks
 * this list covers every top-level route the website has. No imports, so both sides' tests read it.
 */

export const RESERVED_SLUGS = [
  // The website's own pages and the product's areas (frontend/app).
  "about", "account", "admin", "api", "auth", "blog", "llms.txt", "business", "candidate", "contact", "demo", "for-candidates", "for-recruiters",
  "for-small-businesses", "forgot-password", "gigs", "healthz", "hire", "invite", "jobs", "login", "onboarding", "pricing", "privacy",
  "product", "recruiter", "reset-password", "signin", "signup", "start", "terms", "welcome",
  // Old addresses that redirect (frontend/next.config.ts).
  "dashboard", "book-a-demo", "careers", "candidates", "interviews", "messages", "analytics", "ai",
  // Files and routes the site serves at the top level.
  "robots-txt", "sitemap-xml", "llms-txt", "manifest", "icon", "opengraph-image", "favicon", "static", "images", "videos", "logos", "bobby",
  // Kept for later and for safety.
  "home", "index", "studio", "app", "www", "help", "support", "security", "status", "search", "settings", "new", "edit", "preview", "draft", "drafts",
];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** What's wrong with a landing page address, or null when it's fine. */
export function slugProblem(slug: string | null | undefined): string | null {
  if (!slug) return "Give the page an address.";
  if (!SLUG.test(slug)) return "Use lowercase letters, numbers and single hyphens only.";
  if (slug.length > 60) return "Keep the address under 60 characters.";
  if (RESERVED_SLUGS.includes(slug)) return `“${slug}” is already part of the website. Choose another address.`;
  return null;
}

/** An address from a title: lowercase words joined by hyphens, accents removed. */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}
