/*
 * Where on the website each document appears. Pure (tests/paths.test.mjs). The website's own list is
 * frontend/lib/cms/shape.ts documentPath; the two must agree.
 */
import { PAGE_SINGLETONS } from "./documents";

type Doc = { _type?: string; slug?: { current?: string } | string | null; route?: string | null } | null | undefined;

const SINGLETON_PATHS: Record<string, string> = Object.fromEntries(PAGE_SINGLETONS.map((page) => [page.id, page.route]));

/** The path a document is seen at, or null if it has none yet (an article without an address, a shared setting). */
export function documentPath(doc: Doc): string | null {
  if (!doc?._type) return null;
  const slug = typeof doc.slug === "string" ? doc.slug : doc.slug?.current;
  const valid = slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
  if (doc._type === "post") return valid ? `/blog/${slug}` : null;
  if (doc._type === "landingPage") return valid ? `/${slug}` : null;
  if (doc._type === "routeSeo") return doc.route && doc.route.startsWith("/") ? doc.route : null;
  return SINGLETON_PATHS[doc._type] ?? null;
}

/** The devices a preview can be shown at: common widths, in CSS pixels. */
export const DEVICES = [
  { id: "desktop", title: "Desktop", width: 1280, height: 800 },
  { id: "tablet", title: "Tablet", width: 820, height: 1180 },
  { id: "mobile", title: "Phone", width: 390, height: 844 },
] as const;

/** The website's preview link for a path: its draft-mode route checks the secret, then opens the path. */
export function previewLink(origin: string, secret: string, path: string): string {
  const url = new URL("/api/draft-mode/enable", `${origin}/`);
  url.searchParams.set("sanity-preview-secret", secret);
  url.searchParams.set("sanity-preview-pathname", path.startsWith("/") && !path.startsWith("//") ? path : "/");
  return url.href;
}

/** How far a device's frame is scaled down to fit `available` pixels (never enlarged). */
export function fitScale(deviceWidth: number, available: number): number {
  return available > 0 ? Math.min(1, Math.round((available / deviceWidth) * 1000) / 1000) : 1;
}
