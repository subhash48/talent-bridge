/*
 * Where the Studio's buttons and menu links may lead (studio/configuration/destinations.ts lists the same values,
 * and tests/sections.test.mjs checks the two agree). Pure. A link that isn't one of these, or an article that isn't
 * published, renders no button at all.
 */
import { DEMO_BOOKING_URL } from "@/lib/booking";
import { clean } from "@/lib/cms/shape";

export const DESTINATION_PATHS = [
  "/",
  "/#how-it-works",
  "/business",
  "/product",
  "/pricing",
  "/for-recruiters",
  "/for-candidates",
  "/for-small-businesses",
  "/jobs",
  "/gigs",
  "/blog",
  "/about",
  "/about/careers",
  "/contact",
  "/privacy",
  "/terms",
  "/start",
  "/login",
  "/signup",
  "/signup/business",
  "demo",
] as const;

export type CmsLink = {
  label?: string;
  kind?: string;
  page?: string;
  post?: { slug?: string | null; live?: boolean } | null;
  landing?: { slug?: string | null } | null;
} | null;

export type ResolvedLink = { href: string; label: string; external: boolean };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A button's address and words, or null when it has no label or no approved, published destination. */
export function resolveLink(link: CmsLink | undefined): ResolvedLink | null {
  const label = link?.label?.trim();
  if (!link || !label) return null;
  const kind = clean(link.kind) ?? "page";
  if (kind === "post") {
    const slug = clean(link.post?.slug);
    return slug && SLUG.test(slug) && link.post?.live !== false ? { href: `/blog/${slug}`, label, external: false } : null;
  }
  if (kind === "landing") {
    const slug = clean(link.landing?.slug);
    return slug && SLUG.test(slug) ? { href: `/${slug}`, label, external: false } : null;
  }
  const page = clean(link.page);
  if (!page || !(DESTINATION_PATHS as readonly string[]).includes(page)) return null;
  return page === "demo" ? { href: DEMO_BOOKING_URL, label, external: true } : { href: page, label, external: false };
}
