// Evidence-first review: what the recruiter's pages say about support levels. No React and no network, so
// `npm test` covers it (tests/evidence-review.test.mjs). Nothing here is a score: a level names the kind of
// material found for a criterion, and the summary counts criteria, never people against each other.

import { SUPPORT_LEVELS, type Ownership, type SupportLevel } from "@/types/evidence";
import type { ScreeningEvidence } from "@/types/screening";

/** What each level means, for the key beside the criteria. */
export const SUPPORT_MEANINGS: Record<SupportLevel, string> = {
  no_information: "Nothing in their material speaks to this. That is unknown, not a no.",
  mentioned_only: "Named or listed, without an example of using it.",
  described_with_example: "They described a piece of work that shows it, in their own words. Self-reported.",
  artifact_supplied: "They described it and linked to something that shows the work. A link alone doesn't show who made it.",
  independently_verified: "Someone on your team recorded how they checked it, apart from the applicant's own account.",
};

const FALLBACK_LABELS: Record<SupportLevel, string> = {
  no_information: "No information",
  mentioned_only: "Mentioned only",
  described_with_example: "Described with an example",
  artifact_supplied: "Artifact supplied",
  independently_verified: "Independently verified",
};

export function isSupportLevel(value: unknown): value is SupportLevel {
  return typeof value === "string" && (SUPPORT_LEVELS as string[]).includes(value);
}

/** A level in words: the API's label when it sent one, ours otherwise. */
export function supportLabel(level: string, labels: Record<string, string> = {}): string {
  return labels[level] ?? (isSupportLevel(level) ? FALLBACK_LABELS[level] : "No information");
}

/**
 * "2 described with an example, 1 mentioned only, 1 no information": how many of the job's criteria have each kind
 * of support, strongest kind first. A criterion the applicant's material says nothing about counts as no information.
 */
export function supportSummary(support: Record<string, string>, criterionIds: readonly string[], labels: Record<string, string> = {}): string {
  const counts = new Map<SupportLevel, number>();
  for (const id of criterionIds) {
    const level = isSupportLevel(support[id]) ? (support[id] as SupportLevel) : "no_information";
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  return [...SUPPORT_LEVELS]
    .reverse()
    .filter((level) => counts.has(level))
    .map((level) => `${counts.get(level)} ${supportLabel(level, labels).toLowerCase()}`)
    .join(", ");
}

/** The tone of a level's badge. Always shown with its words, so it never rests on colour alone. */
export function supportTone(level: string): "strong" | "some" | "none" {
  if (level === "independently_verified" || level === "artifact_supplied" || level === "described_with_example") return "strong";
  return level === "mentioned_only" ? "some" : "none";
}

export const OWNERSHIP_SHORT: Record<Ownership, string> = {
  individual: "Their own part is stated",
  team: "A team's work; their own part isn't stated",
  both: "Their own part and a team's are both described",
  unknown: "Who did it isn't stated",
};

/** The shortest excerpt worth marking in a text: anything shorter matches by accident. */
export const MIN_MARKED = 4;

export type Range = [start: number, end: number];

/**
 * Where the cited excerpts fall in a text shown in parts, such as a transcript's lines: for each part, the ranges to
 * mark in it, in order and never overlapping. The parts are read as one text joined by single spaces, which is how
 * a transcript's text is made from its lines, so an excerpt that runs from one line into the next is marked in both.
 */
export function markedRanges(parts: readonly string[], excerpts: readonly string[]): Range[][] {
  const whole = parts.join(" ");
  const found: Range[] = [];
  for (const excerpt of new Set(excerpts.filter((item) => item.length >= MIN_MARKED))) {
    for (let at = whole.indexOf(excerpt); at >= 0; at = whole.indexOf(excerpt, at + excerpt.length)) {
      found.push([at, at + excerpt.length]);
    }
  }
  found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let offset = 0;
  return parts.map((part) => {
    const start = offset;
    const end = offset + part.length;
    offset = end + 1;
    const ranges: Range[] = [];
    for (const [from, to] of found) {
      if (from >= end || to <= start) continue;
      const local: Range = [Math.max(from, start) - start, Math.min(to, end) - start];
      const last = ranges[ranges.length - 1];
      if (last && local[0] <= last[1]) last[1] = Math.max(last[1], local[1]);
      else ranges.push(local);
    }
    return ranges;
  });
}

/**
 * What the note under an applicant's own text may say about highlights. "here": at least one cited excerpt is in
 * this text, and is marked. "elsewhere": excerpts are cited, but they come from a reply, a correction or a résumé,
 * so nothing here is marked. "none": no criterion cites anything. The note never promises a highlight that isn't there.
 */
export function citedIn(parts: readonly string[], excerpts: readonly string[]): "here" | "elsewhere" | "none" {
  if (!excerpts.some((excerpt) => excerpt.length >= MIN_MARKED)) return "none";
  return markedRanges(parts, excerpts).some((ranges) => ranges.length > 0) ? "here" : "elsewhere";
}

/**
 * Where a cited passage comes from, as the criteria list puts it in brackets after the quote: how a résumé used the
 * skill and in which entry ("Used professionally, Backend engineer at Northwind"). A passage from an application made
 * by describing experience names its own place ("Their recorded answer, at 0:03"), which already says it is theirs:
 * "From their application" in front of it would say so twice.
 */
export function evidencePlace(item: Pick<ScreeningEvidence, "match" | "term" | "context" | "contextLabel" | "entry">): string {
  if (item.match !== "related" && item.context === "application" && item.entry) return item.entry;
  const head = item.match === "related" ? `related: ${item.term}` : item.contextLabel;
  return item.entry ? `${head}, ${item.entry}` : head;
}

/** Up to four applicants can be compared; choosing a fifth is refused, not swapped in silently. */
export const MAX_COMPARED = 4;

export function toggleCompared(chosen: readonly string[], id: string): string[] {
  if (chosen.includes(id)) return chosen.filter((item) => item !== id);
  return chosen.length >= MAX_COMPARED ? [...chosen] : [...chosen, id];
}
