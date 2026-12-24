/*
 * The website's one-of-a-kind documents (singletons, with fixed ids the website asks for) and what each starts with:
 * the copy the website shows today. Pure, no Sanity imports, so tests/documents.test.mjs runs on plain Node.
 *
 * Sanity's Preview warns "Missing a main document" for a page whose document doesn't exist yet. The Administration
 * tool creates the missing ones from this copy, published, so nothing on the website changes when it does.
 */
import {
  candidatesPageInitial,
  homePageInitial,
  navigationInitial,
  pricingPageInitial,
  recruitersPageInitial,
  siteSettingsInitial,
  smallBusinessPageInitial,
} from "./initial-content";
import { DEFAULT_DESIGN, DEFAULT_MOTION } from "./design";

export type Singleton = { id: string; title: string; route?: string; initial: Record<string, unknown> };

/** Every singleton, in the order the Studio lists them. `route` is the page it writes, when it writes one. */
export const SINGLETONS: Singleton[] = [
  { id: "homePage", title: "Home page", route: "/", initial: homePageInitial },
  { id: "recruitersPage", title: "For recruiters", route: "/for-recruiters", initial: recruitersPageInitial },
  { id: "candidatesPage", title: "For candidates", route: "/for-candidates", initial: candidatesPageInitial },
  { id: "smallBusinessPage", title: "For small businesses", route: "/for-small-businesses", initial: smallBusinessPageInitial },
  { id: "pricingPage", title: "Pricing", route: "/pricing", initial: pricingPageInitial },
  { id: "siteSettings", title: "Site settings", initial: siteSettingsInitial },
  { id: "designSettings", title: "Design & Branding", initial: { ...DEFAULT_DESIGN, ...DEFAULT_MOTION } },
  { id: "navigation", title: "Navigation and footer", initial: navigationInitial },
];

/** The page documents: singletons that write one page each. */
export const PAGE_SINGLETONS = SINGLETONS.filter((singleton): singleton is Singleton & { route: string } => Boolean(singleton.route));

export type DocumentStatus = "missing" | "draftOnly" | "published" | "publishedWithDraft";

/** Where a singleton stands, from the ids that exist (published and drafts.*). */
export function singletonStatus(id: string, existing: ReadonlySet<string>): DocumentStatus {
  const published = existing.has(id);
  const draft = existing.has(`drafts.${id}`);
  if (published) return draft ? "publishedWithDraft" : "published";
  return draft ? "draftOnly" : "missing";
}

/** The singletons that have no published document. A draft-only one is left alone: its editor's work comes first. */
export function missingSingletons(existing: ReadonlySet<string>): Singleton[] {
  return SINGLETONS.filter((singleton) => singletonStatus(singleton.id, existing) === "missing");
}

/** The document to create for a singleton: its fixed id and type, with the website's current copy. */
export function initialDocument(singleton: Singleton): Record<string, unknown> & { _id: string; _type: string } {
  return { ...structuredClone(singleton.initial), _id: singleton.id, _type: singleton.id };
}

/** Objects in arrays need a _key for the Studio to edit them; true when every one has one. */
export function everyArrayObjectKeyed(value: unknown): boolean {
  if (Array.isArray(value)) return value.every((item) => (item && typeof item === "object" && !Array.isArray(item) ? typeof (item as { _key?: unknown })._key === "string" : true) && everyArrayObjectKeyed(item));
  if (value && typeof value === "object") return Object.values(value).every(everyArrayObjectKeyed);
  return true;
}
