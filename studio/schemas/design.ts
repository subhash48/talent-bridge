import { ColorWheelIcon } from "@sanity/icons/ColorWheel";
import { defineField, defineType, type StringRule } from "sanity";

import { ColorInput } from "../components/ColorInput";
import {
  BASE_SIZES,
  BUTTON_RADII,
  contrastProblems,
  DEFAULT_DESIGN,
  DEFAULT_MOTION,
  HEADING_WEIGHTS,
  isHex,
  isMotionChoice,
  MOTION_CHOICES,
  SECTION_SPACINGS,
  THEMES,
  type ColorField,
  type Design,
  type MotionField,
} from "../configuration/design";
import { isAdministrator } from "../configuration/workflow";

/*
 * Design & Branding: the website's colours, type size, heading weight, button shape, section spacing, default theme
 * and motion, from fixed choices and checked colours (configuration/design.ts). It changes every marketing page at
 * once, so only an Administrator can edit it, and publishing it goes through review with every affected page previewed.
 */

function motionField(name: MotionField, title: string, description: string) {
  return defineField({
    name,
    title,
    type: "string",
    group: "motion",
    description,
    options: { list: MOTION_CHOICES[name].map(({ title, value }) => ({ title, value })), layout: "radio" },
    validation: (rule: StringRule) => rule.custom((value: string | undefined) => (isMotionChoice(name, value) ? true : "Choose one of the options.")),
  });
}

function colorField(name: ColorField, title: string, description: string, group: string) {
  return defineField({
    name,
    title,
    type: "string",
    group,
    description,
    components: { input: ColorInput },
    validation: (rule: StringRule) => [
      rule.custom((value: string | undefined) => (!value || isHex(value) ? true : "Use a six-digit hex colour, such as #0f4ba3.")),
      rule.custom((value: string | undefined, context) => {
        if (!value) return true;
        const problems = contrastProblems(context.document as Design).filter((problem) => problem.foreground === name || problem.background === name);
        return problems.length ? problems.map((problem) => `${problem.label}: ${problem.ratio}:1, needs ${problem.minimum}:1.`).join(" ") : true;
      }),
    ],
  });
}

export const designSettings = defineType({
  name: "designSettings",
  title: "Design & Branding",
  type: "document",
  icon: ColorWheelIcon,
  readOnly: ({ currentUser }) => !isAdministrator(currentUser?.roles),
  groups: [
    { name: "colors", title: "Colours", default: true },
    { name: "type", title: "Type" },
    { name: "shape", title: "Buttons and spacing" },
    { name: "theme", title: "Theme" },
    { name: "motion", title: "Motion" },
    { name: "publishing", title: "Publishing" },
  ],
  initialValue: { ...DEFAULT_DESIGN, ...DEFAULT_MOTION },
  fields: [
    colorField("brandColor", "Brand colour", "Buttons, links and the blue headline words across the site. Approved: #0f4ba3.", "colors"),
    colorField("heroTone", "Hero colour", "The home page's opening: its buttons and blue words. Approved: #0f4ba3, the brand blue.", "colors"),
    colorField("pageBackground", "Page background", "Leave empty to keep each page's own: the ice on the home page, the mist elsewhere.", "colors"),
    colorField("surfaceColor", "Card and section background", "Cards and panels on the page. Approved: #fbfdff (never pure white).", "colors"),
    colorField("headingColor", "Heading colour", "Approved: #0b2141.", "colors"),
    colorField("textColor", "Body text colour", "Approved: #354b60.", "colors"),
    colorField("buttonTextColor", "Button text colour", "Words on the brand colour. Approved: #ffffff.", "colors"),
    defineField({
      name: "baseSize",
      title: "Text size",
      type: "number",
      group: "type",
      description: "Everything on the marketing pages scales with it. Approved: 15 px.",
      options: { list: BASE_SIZES.map((size) => ({ title: `${size} px${size === 15 ? " (as approved)" : ""}`, value: size })), layout: "radio", direction: "horizontal" },
      validation: (rule) => rule.custom((value: number | undefined) => (value === undefined || BASE_SIZES.includes(value) ? true : "Choose one of the sizes.")),
    }),
    defineField({
      name: "headingWeight",
      title: "Heading weight",
      type: "number",
      group: "type",
      description: "The typeface stays DM Sans; the headline's accent words stay in Playfair Display Italic.",
      options: { list: HEADING_WEIGHTS, layout: "radio" },
      validation: (rule) => rule.custom((value: number | undefined) => (value === undefined || HEADING_WEIGHTS.some((weight) => weight.value === value) ? true : "Choose one of the weights.")),
    }),
    defineField({
      name: "buttonRadius",
      title: "Button shape",
      type: "string",
      group: "shape",
      options: { list: BUTTON_RADII.map(({ title, value }) => ({ title, value })), layout: "radio" },
    }),
    defineField({
      name: "sectionSpacing",
      title: "Space between sections",
      type: "string",
      group: "shape",
      description: "For the sections added in the page builder.",
      options: { list: SECTION_SPACINGS.map(({ title, value }) => ({ title, value })), layout: "radio" },
    }),
    defineField({
      name: "defaultTheme",
      title: "Default theme",
      type: "string",
      group: "theme",
      description: "For visitors who haven't chosen light or dark themselves. Dark keeps the approved night palette.",
      options: { list: THEMES, layout: "radio" },
    }),
    motionField(
      "motion",
      "Animate the website",
      "How parts of each marketing page come in as visitors scroll, and the product demonstrations. Visitors who ask their device for less motion always see still pages.",
    ),
    motionField("motionIntensity", "Intensity", "How far parts travel as they come in. Each section can choose its own in its Appearance."),
    motionField("motionSpeed", "Speed", "How long each entrance takes."),
    motionField("motionScroll", "Scrolling", "Once is calmer and works in every browser. With the scroll needs a recent browser; the others get Once."),
    motionField("motionMobile", "On phones", "For screens under 768 pixels wide."),
    motionField(
      "demoPlayback",
      "Product demonstrations",
      "The home page's laptop demo, the evidence demo, Bobby's sample conversations and videos set to play by themselves. Each has its own pause button either way.",
    ),
    motionField("previewMotion", "In Preview", "While editing in Preview, a still page lets you click any text without it moving away."),
    defineField({ name: "review", title: "Review", type: "review", group: "publishing" }),
  ],
  preview: { prepare: () => ({ title: "Design & Branding", subtitle: "Colours, type, buttons, theme and motion for every marketing page" }) },
});
