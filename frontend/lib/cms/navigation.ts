/*
 * The header's links and the footer's columns from the Studio's Navigation and footer document, each link resolved
 * to an approved destination (lib/cms/destinations.ts). Pure. A link that doesn't resolve is left out; a list left
 * with too few links falls back to the built-in one, so the site is never without its navigation.
 */
import { resolveLink, type CmsLink, type ResolvedLink } from "@/lib/cms/destinations";

export type CmsNavigation = {
  headerLinks?: CmsLink[] | null;
  footerTagline?: string | null;
  footerColumns?: { title?: string; links?: CmsLink[] | null }[] | null;
} | null;

export type FooterColumn = { title: string; links: ResolvedLink[] };

const resolveAll = (links: CmsLink[] | null | undefined, max: number) => (links ?? []).map((link) => resolveLink(link)).filter((link): link is ResolvedLink => Boolean(link)).slice(0, max);

/** The header's links, or null for the built-in ones (fewer than two usable). */
export function headerLinksFrom(navigation: CmsNavigation | undefined): ResolvedLink[] | null {
  const links = resolveAll(navigation?.headerLinks, 7);
  return links.length >= 2 ? links : null;
}

/** The footer's columns, or null for the built-in ones (none usable). */
export function footerColumnsFrom(navigation: CmsNavigation | undefined): FooterColumn[] | null {
  const columns = (navigation?.footerColumns ?? [])
    .map((column) => ({ title: column?.title?.trim() ?? "", links: resolveAll(column?.links, 8) }))
    .filter((column) => column.title && column.links.length)
    .slice(0, 4);
  return columns.length ? columns : null;
}
