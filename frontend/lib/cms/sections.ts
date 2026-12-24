/*
 * The page builder's sections, made ready to render: hidden ones and unknown kinds dropped, reusable blocks replaced
 * by the section they hold, and each appearance reduced to the fixed choices the Studio offers. Pure
 * (tests/sections.test.mjs).
 */
import { clean } from "@/lib/cms/shape";
import type { CmsSection } from "@/lib/cms/types";
import { enter, reveal, type RevealKind } from "@/lib/motion";

export const SECTION_KINDS = ["heroSection", "featuresSection", "mediaSection", "textSection", "gallerySection", "faqSection", "pricingSection", "ctaSection", "testimonialsSection", "definitionsSection", "comparisonSection", "evidenceSection"] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];

const isKind = (value: unknown): value is SectionKind => typeof value === "string" && (SECTION_KINDS as readonly string[]).includes(value);

/** The sections to show, in order: each with the key it's edited under (`path`) for the Studio's Preview. */
export function visibleSections(sections: readonly (CmsSection | null | undefined)[] | null | undefined): (CmsSection & { _type: SectionKind; path: string })[] {
  const out: (CmsSection & { _type: SectionKind; path: string })[] = [];
  for (const section of sections ?? []) {
    if (!section || clean(section.hidden) === true) continue;
    const type = clean(section._type);
    const key = clean(section._key);
    if (type === "reusableSection") {
      const inner = section.block?.section;
      if (inner && clean(inner.hidden) !== true && isKind(clean(inner._type))) out.push({ ...inner, _type: clean(inner._type) as SectionKind, _key: key ?? inner._key, path: `${key}` });
      continue;
    }
    if (isKind(type)) out.push({ ...section, _type: type, path: `${key}` });
  }
  return out.slice(0, 30);
}

/** The home page's approved sections under the hero, in their approved order. */
export const HOME_BUILT_INS = ["howItWorks", "evidence", "audiences", "product", "why", "faq", "closing"] as const;
export type HomeBuiltIn = (typeof HOME_BUILT_INS)[number];

/**
 * Sections added after editors could save a layout, each with the section it follows. A layout saved before one existed
 * doesn't list it, so it comes in after that section (or last) until the layout lists it; its own hide switch turns it off.
 */
const NEWER_BUILT_INS: readonly [HomeBuiltIn, HomeBuiltIn][] = [["evidence", "howItWorks"]];

/** `still`: the editor switched the section's animation off in the layout. */
export type HomeItem = { kind: "builtIn"; id: HomeBuiltIn; key: string; still?: boolean } | { kind: "section"; section: CmsSection; key: string };

/**
 * The home page under its hero, in the editor's order: approved sections (each at most once) and page builder sections
 * between them. With no layout (no document yet, or an empty list), the approved order. A hidden item, an approved
 * section left out of the layout (except a newer one, see NEWER_BUILT_INS), or anything unknown isn't shown.
 */
export function homeLayout(layout: readonly (CmsSection | null | undefined)[] | null | undefined): HomeItem[] {
  if (!layout?.length) return HOME_BUILT_INS.map((id) => ({ kind: "builtIn", id, key: id }));
  const seen = new Set<string>();
  const listed = new Set<unknown>();
  const after = new Map<unknown, number>();
  const out: HomeItem[] = [];
  layout.forEach((item, index) => {
    if (item && clean(item._type) === "builtInSection") listed.add(clean(item.section));
    if (!item || clean(item.hidden) === true) {
      if (item && clean(item._type) === "builtInSection" && !after.has(clean(item.section))) after.set(clean(item.section), out.length);
      return;
    }
    const key = clean(item._key) ?? `item-${index}`;
    if (clean(item._type) === "builtInSection") {
      const id = clean(item.section);
      if (typeof id === "string" && (HOME_BUILT_INS as readonly string[]).includes(id) && !seen.has(id)) {
        seen.add(id);
        out.push(clean(item.motion) === "none" ? { kind: "builtIn", id: id as HomeBuiltIn, key, still: true } : { kind: "builtIn", id: id as HomeBuiltIn, key });
        after.set(id, out.length);
      }
      return;
    }
    if (visibleSections([item]).length) out.push({ kind: "section", section: item, key });
  });
  for (const [id, anchor] of NEWER_BUILT_INS) {
    if (listed.has(id)) continue;
    const at = after.get(anchor) ?? out.length;
    out.splice(at, 0, { kind: "builtIn", id, key: id });
    for (const [other, position] of after) if (position >= at && other !== anchor) after.set(other, position + 1);
  }
  return out;
}

export type Appearance = {
  background: "page" | "surface" | "tint" | "brand";
  align: "left" | "center";
  width: "narrow" | "standard" | "wide";
  /** How the section comes in: "rise" (move in) is what sections saved before the other choices meant by "Rise in". */
  motion: "none" | "rise" | "fade" | "zoom" | "unveil";
  direction: "below" | "left" | "right";
  sequence: "stagger" | "together";
  intensity: "site" | "subtle" | "standard" | "expressive";
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => {
  const cleaned = clean(value);
  return typeof cleaned === "string" && (allowed as readonly string[]).includes(cleaned) ? (cleaned as T) : fallback;
};

/** An appearance with anything unexpected replaced by the default. */
export function appearanceOf(value: CmsSection["appearance"]): Appearance {
  return {
    background: pick(value?.background, ["page", "surface", "tint", "brand"] as const, "page"),
    align: pick(value?.align, ["left", "center"] as const, "left"),
    width: pick(value?.width, ["narrow", "standard", "wide"] as const, "standard"),
    motion: pick(value?.motion, ["none", "rise", "fade", "zoom", "unveil"] as const, "none"),
    direction: pick(value?.motionDirection, ["below", "left", "right"] as const, "below"),
    sequence: pick(value?.motionSequence, ["stagger", "together"] as const, "stagger"),
    intensity: pick(value?.motionIntensity, ["site", "subtle", "standard", "expressive"] as const, "site"),
  };
}

/** A part of a section: its headline, or the parts after it (text, buttons, pictures, items), numbered in order. */
export type PartMotion = (index: number, part?: "headline" | "part") => ReturnType<typeof reveal> | ReturnType<typeof enter> | Record<string, never>;

/**
 * How each part of a section comes in, from its appearance: nothing when it doesn't move; otherwise the chosen kind
 * (the headline wiped in for "unveil", its other parts moving in under it), one after another or all together. The
 * order follows the parts that are there, so a longer text, an extra item or a replaced picture needs no change. A
 * page's opening section (`onLoad`, a landing page's first) comes in as the page loads instead.
 */
export function partMotion(appearance: Appearance, { onLoad = false }: { onLoad?: boolean } = {}): PartMotion {
  if (appearance.motion === "none") return () => ({});
  const kind: RevealKind =
    appearance.motion === "rise" ? (appearance.direction === "below" ? "rise" : appearance.direction) : appearance.motion === "unveil" ? "rise" : appearance.motion;
  const props = onLoad ? enter : reveal;
  return (index, part = "part") => props(part === "headline" && appearance.motion === "unveil" ? "unveil" : kind, appearance.sequence === "stagger" ? index : 0);
}

/** The pricing catalog's category for a section's audience. */
export function pricingCategory(audience: unknown): "candidate" | "small_business" | "recruiter" {
  const value = clean(audience);
  return value === "smallBusiness" ? "small_business" : value === "recruiter" ? "recruiter" : "candidate";
}

/** A number of columns from the Studio's fixed choices. */
export function columnsOf(value: unknown, allowed: readonly number[], fallback: number): number {
  const cleaned = clean(value);
  return typeof cleaned === "number" && allowed.includes(cleaned) ? cleaned : fallback;
}

type Definition = NonNullable<CmsSection["definitions"]>[number];

/** Definitions with a term and a short definition, each term once, at most 20. */
export function usableDefinitions(definitions: CmsSection["definitions"]): Definition[] {
  const seen = new Set<string>();
  const out: Definition[] = [];
  for (const definition of definitions ?? []) {
    const term = definition?.term?.trim();
    const key = term ? String(clean(term)).toLowerCase() : "";
    if (!definition || !term || !definition.shortDefinition?.trim() || seen.has(key)) continue;
    seen.add(key);
    out.push(definition);
    if (out.length === 20) break;
  }
  return out;
}

/** A comparison's table: 2 to 4 columns, rows with a criterion, each row exactly one cell per column. Null if unusable. */
export function comparisonTable(section: Pick<CmsSection, "columnTitles" | "rows">): { columns: string[]; rows: { key: string; criterion: string; values: string[] }[] } | null {
  const columns = (section.columnTitles ?? []).map((title) => (typeof title === "string" ? title.trim() : "")).slice(0, 4);
  if (columns.length < 2 || columns.some((title) => !title)) return null;
  const rows = (section.rows ?? [])
    .filter((row) => row?.criterion?.trim())
    .slice(0, 15)
    .map((row, index) => ({
      key: row._key ?? String(index),
      criterion: row.criterion!.trim(),
      values: columns.map((_, column) => (typeof row.values?.[column] === "string" ? row.values[column].trim() : "")),
    }));
  return rows.length ? { columns, rows } : null;
}
