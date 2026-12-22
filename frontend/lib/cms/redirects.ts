/*
 * Redirects from the Studio: an old landing page or article address, sent on to an approved destination. Pure. Only
 * the landing page and article routes ask, and only after finding nothing published at the address, so a redirect
 * can never hide a live page.
 */
import { resolveLink } from "@/lib/cms/destinations";
import { clean } from "@/lib/cms/shape";

export type CmsRedirect = {
  permanent?: boolean;
  toKind?: string;
  toPage?: string;
  toLanding?: string | null;
  toPost?: { slug?: string | null; live?: boolean } | null;
} | null;

const FROM = /^\/(?:blog\/)?[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const isRedirectSource = (path: string) => FROM.test(path) && path.length <= 140;

/** Where an old address goes, and whether for good; null when the redirect is unusable or would loop. */
export function redirectTarget(redirect: CmsRedirect | undefined, from: string): { href: string; permanent: boolean } | null {
  if (!redirect) return null;
  const kind = clean(redirect.toKind);
  const link = resolveLink({ label: "redirect", kind, page: redirect.toPage, landing: { slug: redirect.toLanding ?? null }, post: redirect.toPost ?? null });
  if (!link || link.external || link.href === from || link.href.split("#")[0] === from) return null;
  return { href: link.href, permanent: redirect.permanent !== false };
}
