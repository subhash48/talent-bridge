/*
 * The SEO Manager's audit. Pure (tests/seo-audit.test.mjs). It checks the Studio's own content against common
 * practice: titles and descriptions, duplicates, alternative text, heading order and internal links. It is not a
 * ranking or a score from Google: search engines decide what they show and where, and nothing here predicts that.
 */
import { APPROVED_DESTINATIONS } from "./destinations";
import { PAGE_SINGLETONS } from "./documents";
import { documentPath } from "./paths";

export const AUDITED_TYPES = [...PAGE_SINGLETONS.map((page) => page.id), "landingPage", "post", "routeSeo"];

export type Level = "critical" | "caution" | "info";
export type Issue = { level: Level; code: string; message: string };
export type AuditedPage = {
  id: string;
  type: string;
  name: string;
  path: string | null;
  title: string | null;
  description: string | null;
  builtInTitle: boolean;
  unpublishedChanges: boolean;
  neverPublished: boolean;
  noIndex: boolean;
  issues: Issue[];
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = { _id: string; _type: string; [key: string]: any };
type Versioned = Doc & { _draft: boolean; _published: boolean };

const SITE_NAME = "Hirvello";
const LEVEL_ORDER: Record<Level, number> = { critical: 0, caution: 1, info: 2 };
const KNOWN_PATHS = new Set([...APPROVED_DESTINATIONS.map((d) => d.value).filter((value) => value.startsWith("/")), "/blog", "/careers", "/book-a-demo"]);
const DYNAMIC_PREFIXES = ["/jobs/", "/gigs/"];

const baseId = (id: string) => id.replace(/^drafts\./, "");
const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s*\n\s*/g, " ").trim() : "");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Each document's latest version: the draft where there is one (what editors are working on), else the published one. */
export function latestVersions(docs: Doc[]): Versioned[] {
  const published = new Set(docs.filter((doc) => !doc._id.startsWith("drafts.")).map((doc) => doc._id));
  const byId = new Map<string, Versioned>();
  for (const doc of docs) {
    const id = baseId(doc._id);
    const draft = doc._id.startsWith("drafts.");
    if (draft || !byId.has(id)) byId.set(id, { ...doc, _id: id, _draft: draft, _published: published.has(id) });
  }
  return [...byId.values()];
}

/** Every value inside a document, with where it sits (sections[2].image). */
function* walk(value: unknown, at = ""): Generator<[Record<string, unknown>, string]> {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) yield* walk(item, `${at}[${index}]`);
  } else if (value && typeof value === "object") {
    yield [value as Record<string, unknown>, at];
    for (const [key, child] of Object.entries(value)) if (!key.startsWith("_")) yield* walk(child, at ? `${at}.${key}` : key);
  }
}

const isImage = (node: Record<string, unknown>) => {
  const asset = node.asset as { _ref?: string } | undefined;
  return typeof asset?._ref === "string" && asset._ref.startsWith("image-");
};

function ownTitle(doc: Doc): string | null {
  if (doc._type === "post") return words(doc.title) || null;
  if (doc._type === "landingPage") {
    const first = (doc.sections ?? []).find((section: Doc) => !section?.hidden && words(section?.title));
    return words(doc.title) || (first ? words(first.title) : null);
  }
  return null;
}

type Context = { now: string; siteOrigin: string; defaultDescription?: string; livePaths: Set<string>; liveIds: Set<string> };

function linkIssues(doc: Doc, context: Context): Issue[] {
  const issues: Issue[] = [];
  const seen = new Set<string>();
  const add = (issue: Issue) => {
    if (!seen.has(issue.message)) issues.push(issue), seen.add(issue.message);
  };
  for (const [node, at] of walk(doc)) {
    if (node._type === "link" && typeof node.href === "string") {
      const href = node.href.trim();
      if (href.startsWith("http://")) add({ level: "caution", code: "insecure-link", message: `Links to ${href}: use the https:// address.` });
      if (!href.startsWith("/") || href.startsWith("//")) continue;
      const path = href.split(/[?#]/)[0] || "/";
      if (KNOWN_PATHS.has(path) || context.livePaths.has(path) || DYNAMIC_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;
      const checkable = /^\/[a-z0-9-]+$/.test(path) || /^\/blog\/[a-z0-9-]+$/.test(path);
      if (checkable) add({ level: "critical", code: "broken-link", message: `Links to ${path}, which isn't a published page of the website.` });
      else add({ level: "info", code: "unchecked-link", message: `Links to ${path}, which the Studio can't check.` });
    } else if (node._type === "internalLink") {
      const ref = (node.reference as { _ref?: string } | undefined)?._ref;
      if (ref && !context.liveIds.has(baseId(ref))) add({ level: "critical", code: "broken-link", message: "Links to a page or article that isn't published." });
    } else if (node._type === "ctaLink") {
      const target = node.kind === "landing" ? node.landing : node.kind === "post" ? node.post : null;
      const ref = (target as { _ref?: string } | null)?._ref;
      if (target && (!ref || !context.liveIds.has(baseId(ref))))
        add({ level: "critical", code: "broken-link", message: `The button "${words(node.label) || at}" leads to a ${node.kind === "post" ? "article" : "landing page"} that isn't published.` });
    }
  }
  return issues;
}

function headingIssues(doc: Doc): Issue[] {
  const issues: Issue[] = [];
  if (doc._type === "landingPage") {
    const visible = (doc.sections ?? []).filter((section: Doc) => section && !section.hidden);
    const heroes = visible.filter((section: Doc) => section._type === "heroSection").length;
    if (visible.length && visible[0]._type !== "heroSection") issues.push({ level: "critical", code: "no-h1", message: "The first section isn't a hero, so the page has no main heading (H1)." });
    if (heroes > 1) issues.push({ level: "caution", code: "many-h1", message: `${plural(heroes, "hero section")}: a page should have one main heading (H1).` });
  }
  if (doc._type === "post") {
    let previous = 1; // the article's title is its H1
    for (const block of doc.body ?? []) {
      const level = typeof block?.style === "string" && /^h[1-6]$/.test(block.style) ? Number(block.style[1]) : 0;
      if (!level) continue;
      const text = (block.children ?? []).map((child: { text?: string }) => child?.text ?? "").join("").trim();
      if (!text) issues.push({ level: "caution", code: "empty-heading", message: `An empty H${level} heading in the body.` });
      if (level === 1) issues.push({ level: "critical", code: "many-h1", message: "The body has an H1: the article's title is already its main heading." });
      else if (level > previous + 1)
        issues.push({
          level: "caution",
          code: "heading-skip",
          message: previous === 1 ? `The first heading, "${text.slice(0, 60)}", is an H${level}: start with a Heading (H2).` : `Heading levels skip from H${previous} to H${level} at "${text.slice(0, 60)}".`,
        });
      previous = level;
    }
  }
  return issues;
}

function auditOne(doc: Versioned, context: Context): AuditedPage {
  const issues: Issue[] = [];
  const builtIn = doc._type !== "post" && doc._type !== "landingPage";
  const seo = (doc.seo ?? {}) as { title?: string; description?: string; noIndex?: boolean; canonicalUrl?: string };
  const seoTitle = words(seo.title);
  const own = ownTitle(doc);
  const title = seoTitle || (own ? `${own} · ${SITE_NAME}` : null);
  const ownDescription = words(seo.description) || (doc._type === "post" ? words(doc.excerpt) : "");
  const description = ownDescription || (builtIn ? null : words(context.defaultDescription) || null);
  const path = documentPath(doc);
  const name = own || (seoTitle ? seoTitle : PAGE_SINGLETONS.find((page) => page.id === doc._id)?.title) || (doc._type === "routeSeo" ? `SEO for ${doc.route ?? "a page"}` : "Untitled");

  if (!path) issues.push({ level: "critical", code: "no-address", message: "No address yet, so it can't appear in search results." });

  if (!title) issues.push(builtIn ? { level: "info", code: "built-in-title", message: "Uses the website's built-in title." } : { level: "critical", code: "no-title", message: "No title." });
  else if (title.length > 60) issues.push({ level: "caution", code: "title-long", message: `Title is ${title.length} characters: search results usually cut it off after about 60.` });
  else if (title.length < 15) issues.push({ level: "caution", code: "title-short", message: `Title is ${title.length} characters: probably too short to say what the page is.` });

  if (!ownDescription)
    issues.push(
      builtIn
        ? { level: "info", code: "built-in-description", message: "Uses the website's built-in description." }
        : { level: "caution", code: "no-description", message: description ? "No description of its own: the site-wide default is used, so several pages share it." : "No description: search engines pick their own snippet." },
    );
  else if (ownDescription.length > 160) issues.push({ level: "caution", code: "description-long", message: `Description is ${ownDescription.length} characters: search results usually cut it off after about 160.` });
  else if (ownDescription.length < 50) issues.push({ level: "caution", code: "description-short", message: `Description is ${ownDescription.length} characters: probably too short to be useful.` });

  if (seo.noIndex) issues.push({ level: "info", code: "noindex", message: "Hidden from search engines (noindex): it stays out of results and the sitemap." });
  if (seo.canonicalUrl) {
    try {
      if (new URL(seo.canonicalUrl).host !== new URL(context.siteOrigin).host)
        issues.push({ level: "caution", code: "canonical-elsewhere", message: `The canonical address is on ${new URL(seo.canonicalUrl).host}, so search engines credit that site instead.` });
    } catch {
      issues.push({ level: "caution", code: "canonical-invalid", message: "The canonical address isn't a valid URL." });
    }
  }

  const missingAlt = [...walk(doc)].filter(([node]) => isImage(node) && !words(node.alt));
  if (missingAlt.length) issues.push({ level: "critical", code: "missing-alt", message: `${plural(missingAlt.length, "picture")} without alternative text (first at ${missingAlt[0][1] || "the top"}).` });

  issues.push(...headingIssues(doc), ...linkIssues(doc, context));
  if (doc._type === "post" && doc._published && !doc.publishedAt) issues.push({ level: "caution", code: "no-date", message: "No publication date: the article isn't shown until it has one." });

  return {
    id: doc._id,
    type: doc._type,
    name,
    path,
    title,
    description,
    builtInTitle: builtIn && !title,
    unpublishedChanges: doc._draft,
    neverPublished: !doc._published,
    noIndex: Boolean(seo.noIndex),
    issues,
  };
}

/** Audit every page document; duplicates are compared across pages. Worst problems first. */
export function auditSite(docs: Doc[], options: { now: string; siteOrigin: string; defaultDescription?: string }) {
  const versions = latestVersions(docs.filter((doc) => AUDITED_TYPES.includes(doc._type)));
  const published = docs.filter((doc) => !doc._id.startsWith("drafts."));
  const live = published.filter((doc) => doc._type !== "post" || (doc.publishedAt && doc.publishedAt <= options.now));
  const context: Context = {
    ...options,
    liveIds: new Set(live.map((doc) => doc._id)),
    livePaths: new Set(live.map((doc) => documentPath(doc)).filter((path): path is string => Boolean(path))),
  };
  const pages = versions.map((doc) => auditOne(doc, context));

  for (const [field, level, label] of [["title", "critical", "title"], ["description", "caution", "description"]] as const) {
    const groups = new Map<string, AuditedPage[]>();
    for (const page of pages) {
      const value = page[field];
      if (!value || (field === "description" && page.issues.some((issue) => issue.code === "no-description"))) continue;
      const key = value.toLowerCase();
      groups.set(key, [...(groups.get(key) ?? []), page]);
    }
    for (const group of groups.values())
      if (group.length > 1)
        for (const page of group)
          page.issues.push({ level, code: `duplicate-${field}`, message: `Same ${label} as ${group.filter((other) => other !== page).map((other) => other.path ?? other.name).join(", ")}.` });
  }

  for (const page of pages) page.issues.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const worst = (page: AuditedPage) => Math.min(3, ...page.issues.map((issue) => LEVEL_ORDER[issue.level]));
  pages.sort((a, b) => worst(a) - worst(b) || (a.path ?? "~").localeCompare(b.path ?? "~"));
  const count = (level: Level) => pages.reduce((sum, page) => sum + page.issues.filter((issue) => issue.level === level).length, 0);
  return { pages, counts: { critical: count("critical"), caution: count("caution"), info: count("info") } };
}

/** An approximation of a Google result's text at a device's width: never a promise of what Google shows. */
export function searchSnippet(input: { title: string | null; description: string | null; path: string | null; origin: string }, device: "desktop" | "mobile") {
  const [titleMax, descriptionMax] = device === "desktop" ? [60, 158] : [78, 120];
  const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
  const origin = input.origin.replace(/\/$/, "");
  const crumbs = (input.path ?? "/").split(/[?#]/)[0].split("/").filter(Boolean);
  return {
    site: SITE_NAME,
    address: [origin, ...crumbs].join(" › "),
    title: cut(input.title ?? `${SITE_NAME}`, titleMax),
    description: input.description ? cut(input.description, descriptionMax) : "Search engines would pick a snippet from the page.",
  };
}
