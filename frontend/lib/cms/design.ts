/*
 * Design & Branding from the Marketing Studio, applied as CSS variables on the marketing pages. Pure, so
 * tests/design.test.mjs covers it.
 *
 * The Studio checks every value (studio/configuration/design.ts) and this file checks them again with the same rules,
 * because the website is what visitors see: a colour must be a six-digit hex value, every other setting one of a fixed
 * list, and a colour pair that loses WCAG AA contrast is dropped (the approved colour stays). Anything that fails
 * falls back to the approved design, so a bad value can't break a page or inject CSS. Values equal to the approved
 * design emit nothing: with the defaults, the pages are byte-for-byte what they were.
 */
import { stegaClean } from "@sanity/client/stega";

import type { MotionFields } from "@/lib/motion";

/** Design & Branding as the query returns it: the tokens here, and the motion choices lib/motion.ts reads. */
export type DesignSettings = MotionFields & {
  brandColor?: string;
  heroTone?: string;
  pageBackground?: string;
  surfaceColor?: string;
  headingColor?: string;
  textColor?: string;
  buttonTextColor?: string;
  baseSize?: number;
  headingWeight?: number;
  buttonRadius?: string;
  sectionSpacing?: string;
  defaultTheme?: string;
};

type ColorField = "brandColor" | "heroTone" | "pageBackground" | "surfaceColor" | "headingColor" | "textColor" | "buttonTextColor";

export const DEFAULT_DESIGN = {
  brandColor: "#0f4ba3",
  heroTone: "#0f4ba3",
  surfaceColor: "#fbfdff",
  headingColor: "#0b2141",
  textColor: "#354b60",
  buttonTextColor: "#ffffff",
  baseSize: 15,
  headingWeight: 400,
  buttonRadius: "pill",
  sectionSpacing: "regular",
  defaultTheme: "system",
} as const;

const DEFAULT_PAGE_BACKGROUND = "#f3f9ff";

/**
 * The colours approved before the skyline redesign (2026-12-30): the teal of December 2026, then the light blue that
 * briefly replaced it. A Design & Branding document made before then saved them as its starting values, so they mean
 * "the approved design" and follow it rather than bring the old colours back.
 */
const EARLIER_DEFAULTS: Partial<Record<ColorField, string[]>> = {
  brandColor: ["#08636c", "#0b5d85"],
  heroTone: ["#477781", "#44728c"],
  surfaceColor: ["#fbfdfd"],
  headingColor: ["#0b1519"],
  textColor: ["#384e57"],
};
const BASE_SIZES = [15, 16, 17];
const HEADING_WEIGHTS = [400, 500, 600];
export const BUTTON_RADII: Record<string, string> = { pill: "9999px", rounded: "14px", soft: "8px", square: "4px" };
export const SECTION_SPACINGS: Record<string, string> = { compact: "3.5rem", regular: "5rem", roomy: "7rem" };

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

const PAIRS: [ColorField, ColorField | "page", number][] = [
  ["headingColor", "page", 4.5],
  ["textColor", "page", 4.5],
  ["headingColor", "surfaceColor", 4.5],
  ["textColor", "surfaceColor", 4.5],
  ["buttonTextColor", "brandColor", 4.5],
  ["buttonTextColor", "heroTone", 4.5],
  ["brandColor", "page", 3],
];

/**
 * The colours to use: each valid one the editor set, minus any that would break a contrast pair (the editor's value
 * on either side of a failing pair is dropped, so the approved colours meet again).
 */
export function safeColors(settings: DesignSettings | null | undefined): Partial<Record<ColorField, string>> {
  const chosen: Partial<Record<ColorField, string>> = {};
  for (const field of ["brandColor", "heroTone", "pageBackground", "surfaceColor", "headingColor", "textColor", "buttonTextColor"] as ColorField[]) {
    const value = settings?.[field];
    if (isHex(value) && !EARLIER_DEFAULTS[field]?.includes(value.toLowerCase())) chosen[field] = value.toLowerCase();
  }
  const color = (field: ColorField | "page") =>
    field === "page" ? (chosen.pageBackground ?? DEFAULT_PAGE_BACKGROUND) : (chosen[field] ?? (DEFAULT_DESIGN as Record<string, string | number>)[field]) as string;
  for (let pass = 0; pass < PAIRS.length; pass++) {
    const failing = PAIRS.find(([foreground, background, minimum]) => contrast(color(foreground), color(background)) < minimum);
    if (!failing) break;
    const [foreground, background] = failing;
    delete chosen[foreground];
    delete chosen[background === "page" ? "pageBackground" : background];
  }
  return chosen;
}

/** A hex colour as the space-separated RGB channels Tailwind's opacity modifiers need, e.g. "8 99 108". */
const channels = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)).join(" ");

/**
 * The CSS for the marketing pages: only what differs from the approved design. Colours apply to the light theme (the
 * night palette is approved separately); size, weight, button shape and spacing apply to both.
 */
export function designCss(input: DesignSettings | null | undefined): string {
  const settings = stegaClean(input ?? {});
  const colors = safeColors(settings);
  const differs = (field: ColorField) => colors[field] && colors[field] !== (DEFAULT_DESIGN as Record<string, unknown>)[field];
  const light: string[] = [];
  if (differs("brandColor")) {
    const brand = colors.brandColor!;
    light.push(
      `--color-brand:${brand}`,
      `--color-brand-ink:${brand}`,
      `--color-accent:${brand}`,
      `--color-ai:${brand}`,
      `--color-brand-hover:color-mix(in oklab,${brand} 86%,black)`,
      `--color-brand-soft:rgb(${channels(brand)} / 0.08)`,
    );
  }
  if (colors.pageBackground) light.push(`--color-mist:${colors.pageBackground}`, `--color-ice:${colors.pageBackground}`, `--color-canvas:${colors.pageBackground}`);
  if (differs("surfaceColor")) light.push(`--color-surface:${colors.surfaceColor}`, `--color-surface-raised:${colors.surfaceColor}`, `--color-overlay:${colors.surfaceColor}`);
  if (differs("headingColor")) light.push(`--color-ink:${colors.headingColor}`);
  if (differs("textColor")) light.push(`--color-charcoal:${colors.textColor}`);
  if (differs("buttonTextColor")) light.push(`--color-on-brand:${colors.buttonTextColor}`);

  const both: string[] = [];
  const radius = typeof settings.buttonRadius === "string" ? BUTTON_RADII[settings.buttonRadius] : undefined;
  if (radius && settings.buttonRadius !== DEFAULT_DESIGN.buttonRadius) both.push(`--radius-button:${radius}`);
  const spacing = typeof settings.sectionSpacing === "string" ? SECTION_SPACINGS[settings.sectionSpacing] : undefined;
  if (spacing && settings.sectionSpacing !== DEFAULT_DESIGN.sectionSpacing) both.push(`--section-space:${spacing}`);

  const rules: string[] = [];
  if (light.length) rules.push(`:root:not([data-theme="dark"]){${light.join(";")}}`);
  if (differs("heroTone")) {
    const tone = colors.heroTone!;
    rules.push(`:root:not([data-theme="dark"]) .hero-tone{--color-brand:${tone};--color-brand-hover:color-mix(in oklab,${tone} 86%,black);--color-brand-ink:${tone};--color-accent:${tone}}`);
  }
  if (both.length) rules.push(`:root{${both.join(";")}}`);
  if (typeof settings.baseSize === "number" && BASE_SIZES.includes(settings.baseSize) && settings.baseSize !== DEFAULT_DESIGN.baseSize) {
    rules.push(`html{font-size:${(settings.baseSize / 16) * 100}%}`);
  }
  if (typeof settings.headingWeight === "number" && HEADING_WEIGHTS.includes(settings.headingWeight) && settings.headingWeight !== DEFAULT_DESIGN.headingWeight) {
    rules.push(`.cms-site :is(h1,h2,h3){font-weight:${settings.headingWeight}}`);
  }
  return rules.join("\n");
}

/** The default theme, when the editor chose light or dark: a visitor's own choice still wins. */
export function defaultTheme(input: DesignSettings | null | undefined): "light" | "dark" | null {
  const theme = stegaClean(input?.defaultTheme);
  return theme === "light" || theme === "dark" ? theme : null;
}
