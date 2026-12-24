/*
 * /llms.txt: the public website in brief, in the plain Markdown format AI assistants read (llmstxt.org). Pure, so
 * tests/llms.test.mjs can check it. Only what's already public and indexable goes in: the website's pages, landing
 * pages and live articles not hidden from search engines, and the shared definitions and questions. Never drafts,
 * never the product. When site settings keep all AI crawlers out, there's no llms.txt at all.
 */
import { stegaClean } from "@sanity/client/stega";

import { absoluteUrl } from "@/lib/cms/metadata";
import { hiddenPaths, PUBLIC_PAGES } from "@/lib/cms/sitemap";

export type LlmsContent = {
  settings?: { organizationName?: string; summary?: string; aiCrawlers?: string } | null;
  hidden?: { _id?: string; route?: string }[];
  landings?: { title?: string; slug?: string; description?: string }[];
  posts?: { title?: string; slug?: string; excerpt?: string }[];
  definitions?: { term?: string; shortDefinition?: string }[];
  faqs?: { question?: string; shortAnswer?: string; answer?: string }[];
} | null;

const PAGE_NAMES: Record<(typeof PUBLIC_PAGES)[number], string> = {
  "/": "Home",
  "/business": "Business HQ",
  "/product": "Product",
  "/pricing": "Pricing",
  "/for-recruiters": "For recruiters",
  "/for-candidates": "For candidates",
  "/for-small-businesses": "For small businesses",
  "/jobs": "Job board",
  "/gigs": "Gigs",
  "/about": "About Hirvello",
  "/about/careers": "Careers at Hirvello",
  "/contact": "Contact",
  "/privacy": "Privacy policy",
  "/terms": "Terms of service",
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** One line of plain text: no stega markers, no line breaks, no Markdown that could change the structure. */
function line(value: unknown, max = 300): string {
  if (typeof value !== "string") return "";
  const text = String(stegaClean(value)).replace(/\s+/g, " ").replace(/[[\]<>]/g, "").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** An answer's first sentence (or the short answer): what an assistant should quote. */
function firstSentence(value: string): string {
  const match = /^(.{20,}?[.!?])(\s|$)/.exec(value);
  return match ? match[1] : value;
}

export function llmsText(content: LlmsContent, base: string): string | null {
  if (content?.settings?.aiCrawlers === "block") return null;
  const name = line(content?.settings?.organizationName, 60) || "Hirvello";
  const summary = line(content?.settings?.summary, 300) || "Hirvello is a hiring platform that keeps recruiters and candidates informed throughout hiring.";
  const hidden = hiddenPaths(content?.hidden);
  const out = [`# ${name}`, "", `> ${summary}`, ""];
  const list = (title: string, items: string[]) => {
    if (items.length) out.push(`## ${title}`, "", ...items, "");
  };

  list(
    "Pages",
    PUBLIC_PAGES.filter((path) => !hidden.has(path)).map((path) => `- [${PAGE_NAMES[path]}](${absoluteUrl(path, base)})`),
  );
  list(
    "Landing pages",
    (content?.landings ?? [])
      .filter((landing) => landing.slug && SLUG.test(landing.slug) && line(landing.title))
      .map((landing) => `- [${line(landing.title, 100)}](${absoluteUrl(`/${landing.slug}`, base)})${line(landing.description) ? `: ${line(landing.description)}` : ""}`),
  );
  list(
    "Articles",
    (content?.posts ?? [])
      .filter((post) => post.slug && SLUG.test(post.slug) && line(post.title))
      .map((post) => `- [${line(post.title, 120)}](${absoluteUrl(`/blog/${post.slug}`, base)})${line(post.excerpt) ? `: ${line(post.excerpt)}` : ""}`),
  );
  list(
    "Definitions",
    (content?.definitions ?? []).filter((definition) => line(definition.term) && line(definition.shortDefinition)).map((definition) => `- **${line(definition.term, 60)}**: ${line(definition.shortDefinition, 200)}`),
  );
  list(
    "Questions and answers",
    (content?.faqs ?? [])
      .filter((faq) => line(faq.question) && (line(faq.shortAnswer) || line(faq.answer)))
      .map((faq) => `- **${line(faq.question, 160)}** ${line(faq.shortAnswer, 200) || firstSentence(line(faq.answer, 1500))}`),
  );
  return `${out.join("\n").trimEnd()}\n`;
}
