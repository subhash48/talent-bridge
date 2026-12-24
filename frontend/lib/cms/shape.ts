/*
 * Small, pure helpers that turn whatever the Marketing Studio returned into what a page can render, falling back to
 * the page's built-in copy field by field. No fetching here, so tests/cms.test.mjs covers it all.
 *
 * In preview, strings carry invisible markers at their end (Sanity's "stega" encoding), which is how the Studio's
 * Preview knows which field a piece of text came from and opens it on click. Helpers that compare, trim or split text
 * work on the visible part and keep the marker on the result, so a click still finds its field. Published content has
 * no markers; for it these helpers behave exactly as before.
 */
import { stegaClean } from "@sanity/client/stega";

import { safeExternalUrl } from "@/lib/external-url";

import type { CmsFaq } from "@/lib/cms/types";

/** A string's visible text and its preview marker (empty outside preview). */
export function splitMarker(value: string): { visible: string; marker: string } {
  const visible = stegaClean(value);
  return value.startsWith(visible) ? { visible, marker: value.slice(visible.length) } : { visible, marker: "" };
}

/** A value with any preview markers removed, for comparisons, settings and anything that isn't shown as text. */
export function clean<T>(value: T): T {
  return stegaClean(value) as T;
}

/** Trimmed, keeping the preview marker (trim alone would cut part of it: the markers include U+FEFF). */
function trimKeep(value: string): string {
  const { visible, marker } = splitMarker(value);
  return visible.trim() ? visible.trim() + marker : "";
}

/** The editor's text when it has any, else the built-in copy. Whitespace-only counts as empty. */
export function text(value: string | null | undefined, fallback: string): string {
  return typeof value === "string" && trimKeep(value) ? trimKeep(value) : fallback;
}

/**
 * The editor's list when it has the right number of usable items, else the built-in list. `exact` is for lists whose
 * length the layout depends on (three steps, each with its own picture); `min`/`max` bound the others.
 */
export function list<T>(
  values: readonly (T | null | undefined)[] | null | undefined,
  fallback: readonly T[],
  usable: (value: T) => boolean,
  { exact, min = 1, max = 24 }: { exact?: number; min?: number; max?: number } = {},
): T[] {
  const items = (values ?? []).filter((value): value is T => value != null && usable(value));
  const ok = exact ? items.length === exact : items.length >= min && items.length <= max;
  return ok ? items : [...fallback];
}

/** A non-empty string, for `list`'s usable check. */
export const filled = (value: string | null | undefined): boolean => typeof value === "string" && value.trim().length > 0;

/** FAQs with a question and an answer, trimmed, at most 12, no repeated question. */
export function usableFaqs(faqs: readonly (CmsFaq | null | undefined)[] | null | undefined): { id: string; question: string; answer: string }[] {
  const seen = new Set<string>();
  const out: { id: string; question: string; answer: string }[] = [];
  for (const faq of faqs ?? []) {
    const question = faq?.question ? trimKeep(faq.question) : "";
    const full = faq?.answer ? trimKeep(faq.answer) : "";
    const short = faq?.shortAnswer ? trimKeep(faq.shortAnswer) : "";
    // The short answer leads, as the page shows it (and so the structured data says exactly what the page says).
    const answer = full && short && !stegaClean(full).startsWith(stegaClean(short)) ? `${short}\n\n${full}` : full;
    const key = stegaClean(question).toLowerCase();
    if (!faq || !question || !answer || seen.has(key)) continue;
    seen.add(key);
    out.push({ id: faq._id, question, answer });
    if (out.length === 12) break;
  }
  return out;
}

/**
 * Where a link in an article may point: an https address (lib/external-url.ts rules), a mailto: address, or a path on
 * this site. Anything else (javascript:, data:, http:, protocol-relative //host) is dropped and the text shows unlinked.
 */
export function safeLinkHref(value: string | null | undefined): { href: string; external: boolean } | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\/(?![/\\])/.test(trimmed)) return { href: trimmed, external: false };
  if (/^mailto:[^\s@/]+@[^\s@/]+\.[^\s@/]+$/i.test(trimmed)) return { href: trimmed, external: false };
  const https = safeExternalUrl(trimmed);
  return https ? { href: https, external: true } : null;
}

const PATHS: Record<string, string> = {
  homePage: "/",
  recruitersPage: "/for-recruiters",
  candidatesPage: "/for-candidates",
  smallBusinessPage: "/for-small-businesses",
  pricingPage: "/pricing",
};

/** The website path of a document an editor linked to, or null if it has none (yet). */
export function documentPath(target: { _type?: string; slug?: string | null } | null | undefined): string | null {
  if (!target?._type) return null;
  if (target._type === "post") return target.slug && /^[a-z0-9-]+$/.test(target.slug) ? `/blog/${target.slug}` : null;
  return PATHS[target._type] ?? null;
}

/**
 * A path on this site to send someone to after switching preview on or off: only "/..." (never "//host" or a full URL),
 * so a crafted preview link can't redirect anywhere else.
 */
export function safeRedirectPath(value: string | null | undefined): string {
  if (!value || !/^\/(?![/\\])/.test(value)) return "/";
  try {
    const url = new URL(value, "http://hirvello.invalid");
    return url.host === "hirvello.invalid" ? `${url.pathname}${url.search}${url.hash}` : "/";
  } catch {
    return "/";
  }
}

/** Splits text on line breaks the editor typed, for headings and lines that break where they asked. */
export function lines(value: string): string[] {
  const { visible, marker } = splitMarker(value);
  const rows = visible.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (marker && rows.length) rows[rows.length - 1] += marker;
  return rows;
}

/**
 * A headline's lines, each split around the words shown in blue: the last place `accent` appears in the text. With no
 * accent, or one the text doesn't contain, nothing is blue.
 */
export function accentLines(value: string, accent?: string | null): { before: string; accent: string; after: string }[] {
  const { visible, marker } = splitMarker(value);
  const rows = lines(visible);
  const mark = accent ? stegaClean(accent).trim() : "";
  const at = mark ? rows.findLastIndex((row) => row.includes(mark)) : -1;
  const out = rows.map((row, index) => {
    if (index !== at || !mark) return { before: row, accent: "", after: "" };
    const start = row.lastIndexOf(mark);
    return { before: row.slice(0, start), accent: mark, after: row.slice(start + mark.length) };
  });
  // The headline's marker rides on its first piece of text, so a click anywhere on it opens the headline field.
  if (marker && out.length) out[0] = { ...out[0], before: out[0].before + marker };
  return out;
}

/** Paragraphs of a plain-text answer: separated by a blank line. */
export function paragraphs(value: string): string[] {
  const { visible, marker } = splitMarker(value);
  const parts = visible.split(/\r?\n\s*\r?\n/).map((part) => part.replace(/\s*\r?\n\s*/g, " ").trim()).filter(Boolean);
  if (marker && parts.length) parts[parts.length - 1] += marker;
  return parts;
}

/** A date as "19 December 2026" (UTC, so the server and the browser agree), or null if it isn't a date. */
export function formatDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}
