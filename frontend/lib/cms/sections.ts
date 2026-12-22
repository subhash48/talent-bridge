/*
 * The page builder's sections, made ready to render: hidden ones and unknown kinds dropped, reusable blocks replaced
 * by the section they hold, and each appearance reduced to the fixed choices the Studio offers. Pure
 * (tests/sections.test.mjs).
 */
import { clean } from "@/lib/cms/shape";
import type { CmsSection } from "@/lib/cms/types";

export const SECTION_KINDS = ["heroSection", "featuresSection", "mediaSection", "textSection", "gallerySection", "faqSection", "pricingSection", "ctaSection", "testimonialsSection", "definitionsSection", "comparisonSection"] as const;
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
export const HOME_BUILT_INS = ["howItWorks", "audiences", "product", "why", "faq", "closing"] as const;
export type HomeBuiltIn = (typeof HOME_BUILT_INS)[number];

export type HomeItem = { kind: "builtIn"; id: HomeBuiltIn; key: string } | { kind: "section"; section: CmsSection; key: string };

/**
 * The home page under its hero, in the editor's order: approved sections (each at most once) and page builder sections
 * between them. With no layout (no document yet, or an empty list), the approved order. A hidden item, an approved
 * section left out of the layout, or anything unknown isn't shown.
 */
export function homeLayout(layout: readonly (CmsSection | null | undefined)[] | null | undefined): HomeItem[] {
  if (!layout?.length) return HOME_BUILT_INS.map((id) => ({ kind: "builtIn", id, key: id }));
  const seen = new Set<string>();
  const out: HomeItem[] = [];
  layout.forEach((item, index) => {
    if (!item || clean(item.hidden) === true) return;
    const key = clean(item._key) ?? `item-${index}`;
    if (clean(item._type) === "builtInSection") {
      const id = clean(item.section);
      if (typeof id === "string" && (HOME_BUILT_INS as readonly string[]).includes(id) && !seen.has(id)) {
        seen.add(id);
        out.push({ kind: "builtIn", id: id as HomeBuiltIn, key });
      }
      return;
    }
    if (visibleSections([item]).length) out.push({ kind: "section", section: item, key });
  });
  return out;
}

export type Appearance = { background: "page" | "surface" | "tint" | "brand"; align: "left" | "center"; width: "narrow" | "standard" | "wide"; motion: "none" | "rise" };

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
    motion: pick(value?.motion, ["none", "rise"] as const, "none"),
  };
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
