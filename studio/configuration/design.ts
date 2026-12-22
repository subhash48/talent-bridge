/*
 * Design & Branding: the website's design tokens an Administrator can change, their defaults (the approved design,
 * as frontend/app/globals.css has it) and the checks every value must pass. Pure (tests/design.test.mjs).
 *
 * The website applies them as CSS variables after checking them again (frontend/lib/cms/design.ts, the same rules):
 * a colour is a six-digit hex value, every choice is from a fixed list, and colour pairs keep WCAG AA contrast. No
 * free-form CSS, fonts or scripts can be entered anywhere.
 */

export const COLOR_FIELDS = ["brandColor", "heroTone", "pageBackground", "surfaceColor", "headingColor", "textColor", "buttonTextColor"] as const;
export type ColorField = (typeof COLOR_FIELDS)[number];

export type Design = Partial<Record<ColorField, string>> & {
  baseSize?: number;
  headingWeight?: number;
  buttonRadius?: string;
  sectionSpacing?: string;
  defaultTheme?: string;
};

/** The approved design. pageBackground has none: each page keeps its own (the ice on the home page, the mist elsewhere). */
export const DEFAULT_DESIGN = {
  brandColor: "#08636c",
  heroTone: "#477781",
  surfaceColor: "#fbfdfd",
  headingColor: "#0b1519",
  textColor: "#384e57",
  buttonTextColor: "#ffffff",
  baseSize: 15,
  headingWeight: 400,
  buttonRadius: "pill",
  sectionSpacing: "regular",
  defaultTheme: "system",
} as const;

/** The page colour contrast is checked against when no page background is set: the lighter of the two (the ice). */
export const DEFAULT_PAGE_BACKGROUND = "#eaf4f7";

export const BASE_SIZES = [15, 16, 17];
export const HEADING_WEIGHTS = [
  { title: "Regular (400, as approved)", value: 400 },
  { title: "Medium (500)", value: 500 },
  { title: "Semibold (600)", value: 600 },
];
export const BUTTON_RADII = [
  { title: "Pill (as approved)", value: "pill", css: "9999px" },
  { title: "Rounded", value: "rounded", css: "14px" },
  { title: "Soft", value: "soft", css: "8px" },
  { title: "Square", value: "square", css: "4px" },
];
export const SECTION_SPACINGS = [
  { title: "Compact", value: "compact", css: "3.5rem" },
  { title: "Regular (as approved)", value: "regular", css: "5rem" },
  { title: "Roomy", value: "roomy", css: "7rem" },
];
export const THEMES = [
  { title: "Follow the visitor's device (as approved)", value: "system" },
  { title: "Light", value: "light" },
  { title: "Dark", value: "dark" },
];

const HEX = /^#[0-9a-f]{6}$/i;

export function isHex(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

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

/** The colour pairs people read, with the contrast each needs: 4.5 for text, 3 for large headline words. */
export const CONTRAST_PAIRS: { foreground: ColorField; background: ColorField | "page"; minimum: number; label: string }[] = [
  { foreground: "headingColor", background: "page", minimum: 4.5, label: "Headings on the page" },
  { foreground: "textColor", background: "page", minimum: 4.5, label: "Body text on the page" },
  { foreground: "headingColor", background: "surfaceColor", minimum: 4.5, label: "Headings on cards" },
  { foreground: "textColor", background: "surfaceColor", minimum: 4.5, label: "Body text on cards" },
  { foreground: "buttonTextColor", background: "brandColor", minimum: 4.5, label: "Button text on the brand colour" },
  { foreground: "buttonTextColor", background: "heroTone", minimum: 4.5, label: "Button text on the hero's colour" },
  { foreground: "brandColor", background: "page", minimum: 3, label: "Teal headline words on the page" },
];

/** A colour as the website will use it: the editor's, if it's a valid hex value, else the default. */
export function effectiveColor(design: Design | null | undefined, field: ColorField | "page"): string {
  if (field === "page") return isHex(design?.pageBackground) ? design.pageBackground : DEFAULT_PAGE_BACKGROUND;
  const value = design?.[field];
  return isHex(value) ? value : ((DEFAULT_DESIGN as unknown as Record<string, string>)[field] ?? DEFAULT_PAGE_BACKGROUND);
}

/** Each pair that doesn't reach its contrast, with the ratio it has. */
export function contrastProblems(design: Design | null | undefined): { foreground: ColorField; background: ColorField | "page"; label: string; ratio: number; minimum: number }[] {
  return CONTRAST_PAIRS.map((pair) => ({ ...pair, ratio: contrast(effectiveColor(design, pair.foreground), effectiveColor(design, pair.background)) })).filter(
    (pair) => pair.ratio < pair.minimum,
  );
}
