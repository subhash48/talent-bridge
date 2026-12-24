/*
 * Structured data (schema.org JSON-LD) for the public pages. Only what the page itself shows or what is true of the
 * company: no ratings, reviews or claims the page doesn't make. FAQ data is built from exactly the questions and
 * answers rendered on the same page (components/site/FaqSection.tsx), so the two can't drift apart.
 */
import { stegaClean } from "@sanity/client/stega";

import { absoluteUrl, SITE_NAME } from "@/lib/cms/metadata";
import { safeExternalUrl } from "@/lib/external-url";

type JsonLd = Record<string, unknown>;

// The characters that must not appear raw in a JSON-LD script: < (it could close the tag early) and the two line
// separators older JavaScript parsers choke on. Built from char codes so no editor or tool rewrites them.
const UNSAFE_IN_SCRIPT = new RegExp(`[<${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`, "g");
const BACKSLASH = String.fromCharCode(92);

/** JSON for a <script type="application/ld+json">, with UNSAFE_IN_SCRIPT written as JSON unicode escapes. */
export function serializeJsonLd(data: JsonLd | JsonLd[]): string {
  // A preview's invisible markers (lib/cms/shape.ts) have no place in structured data.
  return JSON.stringify(stegaClean(data)).replace(UNSAFE_IN_SCRIPT, (char) => `${BACKSLASH}u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function organizationJsonLd({ base, sameAs, email }: { base: string; sameAs?: (string | null | undefined)[]; email?: string }): JsonLd {
  const profiles = [...new Set((sameAs ?? []).map((url) => safeExternalUrl(url)).filter((url): url is string => Boolean(url)))];
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: absoluteUrl("/", base),
    logo: absoluteUrl("/icon.svg", base),
    ...(profiles.length ? { sameAs: profiles } : {}),
    ...(email ? { contactPoint: [{ "@type": "ContactPoint", contactType: "sales", email }] } : {}),
  };
}

export function websiteJsonLd(base: string): JsonLd {
  return { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: absoluteUrl("/", base) };
}

export function faqJsonLd(faqs: { question: string; answer: string }[]): JsonLd | null {
  if (!faqs.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
}

export function articleJsonLd(post: {
  title: string;
  description: string;
  url: string;
  image?: string | null;
  publishedAt?: string;
  updatedAt?: string;
  authorName?: string;
  sources?: string[];
  base: string;
}): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title.slice(0, 110),
    description: post.description,
    mainEntityOfPage: { "@type": "WebPage", "@id": post.url },
    url: post.url,
    ...(post.image ? { image: [post.image] } : {}),
    ...(post.publishedAt ? { datePublished: post.publishedAt } : {}),
    ...(post.updatedAt || post.publishedAt ? { dateModified: post.updatedAt ?? post.publishedAt } : {}),
    ...(post.authorName ? { author: [{ "@type": "Person", name: post.authorName }] } : { author: [{ "@type": "Organization", name: SITE_NAME }] }),
    publisher: { "@type": "Organization", name: SITE_NAME, logo: { "@type": "ImageObject", url: absoluteUrl("/icon.svg", post.base) } },
    ...(post.sources?.length ? { citation: post.sources } : {}),
  };
}

const PAGE_TYPES = ["WebPage", "AboutPage", "ContactPage", "CollectionPage"];

/** A page's own structured data: what kind of page it is, its name, description and address. */
export function webPageJsonLd({ type, name, description, url, base }: { type?: string | null; name: string; description?: string; url: string; base: string }): JsonLd {
  const pageType = type && PAGE_TYPES.includes(stegaClean(type)) ? stegaClean(type) : "WebPage";
  return {
    "@context": "https://schema.org",
    "@type": pageType,
    name,
    ...(description ? { description } : {}),
    url,
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: absoluteUrl("/", base) },
  };
}

/** A set of defined terms: what each term on the page means, as the page says it. */
export function definedTermSetJsonLd(name: string, terms: { term?: string; shortDefinition?: string; definition?: string; sources?: string[] }[]): JsonLd | null {
  const usable = terms.filter((term) => term.term?.trim() && term.shortDefinition?.trim());
  if (!usable.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "DefinedTermSet",
    name,
    hasDefinedTerm: usable.map((term) => ({
      "@type": "DefinedTerm",
      name: term.term!.trim(),
      description: [term.shortDefinition!.trim(), term.definition?.trim()].filter(Boolean).join(" "),
      ...(term.sources?.length ? { subjectOf: term.sources.filter((source) => /^https:\/\//.test(source)) } : {}),
    })),
  };
}

export function breadcrumbJsonLd(items: { name: string; url: string }[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, item: item.url })),
  };
}
