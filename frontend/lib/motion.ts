/*
 * Motion on the marketing pages: the Marketing Studio's choices (Design & Branding → Motion, and each section's
 * Appearance) reduced to fixed values, and the data attributes that carry them to the CSS in app/globals.css. Pure,
 * so tests/motion.test.mjs covers it.
 *
 * Everything is a choice from a fixed list, checked again here the way lib/cms/design.ts checks colours: an unknown
 * value falls back to the approved default, and no value from the CMS ever becomes CSS or script. The page's root
 * (`.cms-site`) carries the site-wide choices; a part of a page carries `data-reveal` (how it comes in) and
 * `--reveal-index` (its place in a sequence). components/motion/MotionRuntime.tsx reveals each part as it comes into
 * view. Without JavaScript, with reduced motion, when printing or with motion switched off, every part simply shows.
 */
import { stegaClean } from "@sanity/client/stega";
import type { CSSProperties } from "react";

export type MotionSettings = {
  /** Off: every page is still, as it would be with reduced motion. */
  motion: "on" | "off";
  /** How far parts travel and how much they scale as they come in. */
  intensity: "subtle" | "standard" | "expressive";
  speed: "relaxed" | "standard" | "quick";
  /** Once: each part comes in when it first appears. Scroll: parts move with the scroll, both ways. */
  scroll: "once" | "scroll";
  /** On a phone (under 768px): the same motion, a lighter version, or none. */
  mobile: "same" | "lighter" | "off";
  /** Product demonstrations (the hero's video, the evidence demo, Bobby's samples): play by themselves, or wait. */
  demos: "auto" | "click";
  /** In the Studio's Preview: keep the page still so text is easy to click and edit, or play the motion. */
  preview: "still" | "play";
};

/** The approved motion. */
export const DEFAULT_MOTION: MotionSettings = {
  motion: "on",
  intensity: "standard",
  speed: "standard",
  scroll: "once",
  mobile: "lighter",
  demos: "auto",
  preview: "still",
};

const CHOICES: { [K in keyof MotionSettings]: readonly MotionSettings[K][] } = {
  motion: ["on", "off"],
  intensity: ["subtle", "standard", "expressive"],
  speed: ["relaxed", "standard", "quick"],
  scroll: ["once", "scroll"],
  mobile: ["same", "lighter", "off"],
  demos: ["auto", "click"],
  preview: ["still", "play"],
};

/** Design & Branding's motion fields, as the Studio stores them (studio/schemas/design.ts). */
export type MotionFields = {
  motion?: string;
  motionIntensity?: string;
  motionSpeed?: string;
  motionScroll?: string;
  motionMobile?: string;
  demoPlayback?: string;
  previewMotion?: string;
};

const FIELD: { [K in keyof MotionSettings]: keyof MotionFields } = {
  motion: "motion",
  intensity: "motionIntensity",
  speed: "motionSpeed",
  scroll: "motionScroll",
  mobile: "motionMobile",
  demos: "demoPlayback",
  preview: "previewMotion",
};

function choose<K extends keyof MotionSettings>(key: K, value: unknown): MotionSettings[K] {
  const cleaned = stegaClean(value);
  return (CHOICES[key] as readonly unknown[]).includes(cleaned) ? (cleaned as MotionSettings[K]) : DEFAULT_MOTION[key];
}

/** The site's motion: each choice the editor made, if it's one of the listed ones, else the approved default. */
export function motionSettings(input: MotionFields | null | undefined): MotionSettings {
  const settings = {} as Record<keyof MotionSettings, string>;
  for (const key of Object.keys(DEFAULT_MOTION) as (keyof MotionSettings)[]) settings[key] = choose(key, input?.[FIELD[key]]);
  return settings as MotionSettings;
}

/**
 * The page root's data attributes. In the Studio's Preview the page stays still unless the editor asked to see the
 * motion, so nothing moves under a click that's meant to open a field.
 */
export function motionAttributes(settings: MotionSettings, { preview = false }: { preview?: boolean } = {}): Record<string, string> {
  const on = settings.motion === "on" && !(preview && settings.preview === "still");
  return {
    "data-motion": on ? "on" : "off",
    "data-motion-intensity": settings.intensity,
    "data-motion-speed": settings.speed,
    "data-motion-scroll": settings.scroll,
    "data-motion-mobile": settings.mobile,
    "data-motion-demos": on ? settings.demos : "click",
  };
}

/** How a part of a page comes in. `left` and `right` say where it comes from; `unveil` wipes a headline in. */
export type RevealKind = "rise" | "fade" | "left" | "right" | "zoom" | "unveil";

/** A part's data attributes and its place in a sequence (0 first): spread them onto the element. */
export function reveal(kind: RevealKind = "rise", index = 0): { "data-reveal": RevealKind; style?: CSSProperties } {
  return index > 0 ? { "data-reveal": kind, style: { "--reveal-index": Math.min(Math.round(index), 12) } as CSSProperties } : { "data-reveal": kind };
}

/**
 * How a page's opening comes in as it loads: any of the reveal kinds, or `settle`, for the page's largest text (its
 * headline and the paragraph under it). That is there at the first paint and only moves into place, so the page's
 * largest paint (LCP) isn't held back by a fade.
 */
export type EnterKind = RevealKind | "settle";

/** Like reveal(), for a page's opening: it comes in as the page loads, rather than as it scrolls into view. */
export function enter(kind: EnterKind = "rise", index = 0): { "data-enter": EnterKind; style?: CSSProperties } {
  return index > 0 ? { "data-enter": kind, style: { "--reveal-index": Math.min(Math.round(index), 12) } as CSSProperties } : { "data-enter": kind };
}

/**
 * One row of the list under a page's opening (Product's features, About's chapters): the first rows come in with the
 * page, just after its headline (SectionIntro's three parts), and the others as each scrolls into view.
 */
export function listPart(index: number, withThePage = 2): ReturnType<typeof enter> | ReturnType<typeof reveal> {
  return index < withThePage ? enter("rise", 3 + index) : reveal("rise");
}
