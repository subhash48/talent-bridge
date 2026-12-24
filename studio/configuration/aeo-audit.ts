/*
 * The AEO Manager's checks. Pure (tests/aeo-audit.test.mjs). Answer engines (AI assistants, AI search) quote content
 * that is clear, current, sourced and attributable, so this asks for exactly that: short answers, recent checks,
 * sources for every figure, named authors, and no promises. It can't make anyone quote Hirvello, and says so.
 */
import { latestVersions, type Issue, type Level } from "./seo-audit";

export const AEO_TYPES = ["faq", "definition", "post", "siteSettings"];
/** Where questions and definitions are placed: a page, a landing page, an article or a reusable section. */
export const PLACING_TYPES = ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage", "landingPage", "post", "sectionBlock"];

export type AeoItem = { id: string; type: string; kind: "Question" | "Definition" | "Article" | "Organization"; name: string; issues: Issue[] };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = { _id: string; _type: string; [key: string]: any };

const DAY = 24 * 60 * 60 * 1000;
const LEVEL_ORDER: Record<Level, number> = { critical: 0, caution: 1, info: 2 };
const PROMISE = /\b(?:guarantee[sd]?|number one|best[- ]in[- ]class|rank(?:s|ed)? (?:first|#?1)|top of google|first page of google|cited by (?:chatgpt|ai|perplexity|gemini|claude))\b|(?:^|\s)(?:#1|no\. ?1)\b|\b100 ?%/i;

const words = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/** Whether text states a figure that needs a source: a percentage, or a number of two digits or more that isn't a year. */
export function hasFigure(text: string): boolean {
  const withoutYears = text.replace(/\b(19|20)\d{2}\b/g, "");
  return /\d+(?:[.,]\d+)?\s*(?:%|percent|per cent)/i.test(withoutYears) || /\b\d{2,}(?:[.,]\d+)?\b/.test(withoutYears);
}

/** The first promise-like phrase in text ("guaranteed", "#1", "top of Google"...), or null. */
export function promiseIn(text: string): string | null {
  return PROMISE.exec(text)?.[0].trim() ?? null;
}

/** An answer's first sentence. */
export function firstSentence(text: string): string {
  const match = /^(.{20,}?[.!?])(\s|$)/.exec(text);
  return match ? match[1] : text;
}

function age(date: string | undefined, now: number): number | null {
  if (!date) return null;
  const time = Date.parse(date.length === 10 ? `${date}T00:00:00Z` : date);
  return Number.isNaN(time) ? null : Math.floor((now - time) / DAY);
}

const bodyText = (blocks: unknown) =>
  (Array.isArray(blocks) ? blocks : [])
    .map((block: { children?: { text?: string }[] }) => (block?.children ?? []).map((child) => child?.text ?? "").join(""))
    .join(" ");

function checkClaims(text: string, sources: unknown, issues: Issue[]) {
  if (hasFigure(text) && !(Array.isArray(sources) && sources.length)) issues.push({ level: "critical", code: "figure-without-source", message: "Mentions a figure but lists no source: add where it comes from, or take it out." });
  const promise = promiseIn(text);
  if (promise) issues.push({ level: "caution", code: "promise", message: `Check that “${promise}” is true and provable today; answer engines and readers take it literally.` });
}

function checkReview(days: number | null, limit: number, issues: Issue[], what: string) {
  if (days === null) issues.push({ level: "caution", code: "never-checked", message: `No date it was last checked: confirm ${what} is still true and set the date.` });
  else if (days > limit) issues.push({ level: "caution", code: "stale", message: `Last checked ${Math.round(days / 30)} months ago: confirm ${what} is still true.` });
}

/** Every question, definition and article, and the organization's own details: worst problems first. */
export function auditAeo(docs: Doc[], options: { now: string }): { items: AeoItem[]; counts: Record<Level, number> } {
  const now = Date.parse(options.now);
  const latest = latestVersions(docs);
  const placed = new Set<string>();
  for (const doc of latest.filter((d) => PLACING_TYPES.includes(d._type))) {
    JSON.stringify(doc, (key, value) => {
      if (key === "_ref" && typeof value === "string") placed.add(value.replace(/^drafts\./, ""));
      return value;
    });
  }
  const items: AeoItem[] = [];
  const questions = new Map<string, number>();

  for (const doc of latest) {
    const issues: Issue[] = [];
    if (doc._type === "faq") {
      const question = words(doc.question);
      const answer = words(doc.answer);
      const short = words(doc.shortAnswer);
      const key = question.toLowerCase();
      questions.set(key, (questions.get(key) ?? 0) + 1);
      if (!short && firstSentence(answer).length > 200)
        issues.push({ level: "caution", code: "no-short-answer", message: `The answer's first sentence is ${firstSentence(answer).length} characters: add a short answer people can quote.` });
      if (answer.length > 600) issues.push({ level: "caution", code: "long-answer", message: `The answer is ${answer.length} characters: quotable answers are usually under 600. Move detail to an article.` });
      if (question && !question.endsWith("?")) issues.push({ level: "info", code: "not-a-question", message: "The question doesn't end with a question mark." });
      checkClaims(`${short} ${answer}`, doc.sources, issues);
      checkReview(age(doc.reviewedAt, now), 183, issues, "the answer");
      if (!placed.has(doc._id)) issues.push({ level: "info", code: "not-placed", message: "Not on any page yet, so nobody sees it." });
      items.push({ id: doc._id, type: doc._type, kind: "Question", name: question || "Untitled question", issues });
    } else if (doc._type === "definition") {
      checkClaims(`${words(doc.shortDefinition)} ${words(doc.definition)}`, doc.sources, issues);
      checkReview(age(doc.reviewedAt, now), 365, issues, "the definition");
      if (!placed.has(doc._id)) issues.push({ level: "info", code: "not-placed", message: "Not on any page yet, so nobody sees it." });
      items.push({ id: doc._id, type: doc._type, kind: "Definition", name: words(doc.term) || "Untitled definition", issues });
    } else if (doc._type === "post") {
      const takeaways = (doc.keyTakeaways ?? []).filter((line: unknown) => words(line));
      if (!takeaways.length) issues.push({ level: "caution", code: "no-takeaways", message: "No key takeaways: a few short points help readers and answer engines find the substance." });
      if (!doc.author?._ref) issues.push({ level: "caution", code: "no-author", message: "No author, so it's credited to Hirvello: a named person with a short bio shows who stands behind it." });
      const reviewed = age(doc.reviewedAt, now);
      if (reviewed === null) issues.push({ level: "info", code: "never-reviewed", message: "No review date: set Last reviewed when someone confirms it's still accurate." });
      else if (reviewed > 365) issues.push({ level: "caution", code: "stale", message: `Last reviewed ${Math.round(reviewed / 30)} months ago: confirm it's still accurate.` });
      checkClaims([words(doc.title), words(doc.excerpt), ...takeaways.map(words), bodyText(doc.body)].join(" "), doc.sources, issues);
      items.push({ id: doc._id, type: doc._type, kind: "Article", name: words(doc.title) || "Untitled article", issues });
    } else if (doc._type === "siteSettings") {
      if (!words(doc.organizationName)) issues.push({ level: "critical", code: "no-organization", message: "No organization name for the Organization structured data." });
      if (!(doc.sameAs ?? []).length) issues.push({ level: "caution", code: "no-profiles", message: "No official profiles: listing Hirvello's own LinkedIn and similar pages helps search engines and assistants recognise the organization." });
      if (!words(doc.defaultSeo?.description)) issues.push({ level: "caution", code: "no-summary", message: "No default description: it's the one-line summary of Hirvello in llms.txt and on pages without their own." });
      items.push({ id: doc._id, type: doc._type, kind: "Organization", name: words(doc.organizationName) || "Site settings", issues });
    }
  }

  for (const item of items)
    if (item.kind === "Question" && (questions.get(item.name.toLowerCase()) ?? 0) > 1)
      item.issues.push({ level: "caution", code: "duplicate-question", message: "Another question asks the same thing: keep one answer and place it wherever it's needed." });

  for (const item of items) item.issues.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
  const worst = (item: AeoItem) => Math.min(3, ...item.issues.map((issue) => LEVEL_ORDER[issue.level]));
  items.sort((a, b) => worst(a) - worst(b) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  const count = (level: Level) => items.reduce((sum, item) => sum + item.issues.filter((issue) => issue.level === level).length, 0);
  return { items, counts: { critical: count("critical"), caution: count("caution"), info: count("info") } };
}

/** The structured data the website publishes, and where its content comes from: shown in the AEO Manager. */
export const STRUCTURED_DATA = [
  { type: "Organization and WebSite", where: "The home page", from: "Site settings: organization name and official profiles" },
  { type: "FAQPage", where: "Every page with questions and answers", from: "The questions placed on it, word for word as shown" },
  { type: "BlogPosting and BreadcrumbList", where: "Each article", from: "Its title, description, author, dates and sources" },
  { type: "DefinedTermSet", where: "Pages with a Definitions section", from: "The definitions placed on it" },
  { type: "WebPage (or About, Contact, Collection page)", where: "Landing pages", from: "Their SEO: page type, title and description" },
];
