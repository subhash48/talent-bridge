import { BlockContentIcon } from "@sanity/icons/BlockContent";
import { BlockElementIcon } from "@sanity/icons/BlockElement";
import { BulbOutlineIcon } from "@sanity/icons/BulbOutline";
import { BookIcon } from "@sanity/icons/Book";
import { CommentIcon } from "@sanity/icons/Comment";
import { DocumentTextIcon } from "@sanity/icons/DocumentText";
import { HelpCircleIcon } from "@sanity/icons/HelpCircle";
import { HighlightIcon } from "@sanity/icons/Highlight";
import { ImagesIcon } from "@sanity/icons/Images";
import { LaunchIcon } from "@sanity/icons/Launch";
import { PlayIcon } from "@sanity/icons/Play";
import { SplitVerticalIcon } from "@sanity/icons/SplitVertical";
import { StarIcon } from "@sanity/icons/Star";
import { TagIcon } from "@sanity/icons/Tag";
import { defineArrayMember, defineField, defineType, type FileRule, type ValidationContext } from "sanity";

import { APPROVED_DESTINATIONS, isApprovedDestination } from "../configuration/destinations";
import { API_VERSION } from "../configuration/env";
import { PRICE_MESSAGE, statesAPrice } from "../configuration/pricing";
import { evidenceFields } from "./evidence";
import { httpsUrlList, imageField, lineField } from "./fields";

/*
 * The page builder's sections: predefined blocks the website knows how to render (frontend/components/cms/sections),
 * each with its own fields, a choice of approved appearances, and a switch to hide it. Pages arrange them in any
 * order; a reusable block is written once and placed on several pages. There is no block for HTML, scripts or CSS,
 * and no field takes them: everything is plain text, pictures, references and fixed choices.
 */

export const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/webm"];
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export const LOOK = { name: "look", title: "Appearance and visibility", options: { collapsible: true, collapsed: true } };

/** Hide and Appearance, last in every section. */
export const look = [
  defineField({
    name: "hidden",
    title: "Hide this section",
    type: "boolean",
    fieldset: "look",
    initialValue: false,
    description: "It stays here, in its place, but isn't shown on the website. Unhide it to bring it back.",
  }),
  defineField({ name: "appearance", title: "Appearance", type: "sectionAppearance", fieldset: "look" }),
];

export const sectionAppearance = defineType({
  name: "sectionAppearance",
  title: "Appearance",
  type: "object",
  fields: [
    defineField({
      name: "background",
      title: "Background",
      type: "string",
      initialValue: "page",
      options: {
        list: [
          { title: "The page's own", value: "page" },
          { title: "Card colour", value: "surface" },
          { title: "Soft blue", value: "tint" },
          { title: "Brand colour (light text)", value: "brand" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
    defineField({
      name: "align",
      title: "Alignment",
      type: "string",
      initialValue: "left",
      options: { list: [{ title: "Left", value: "left" }, { title: "Centred", value: "center" }], layout: "radio", direction: "horizontal" },
    }),
    defineField({
      name: "width",
      title: "Width",
      type: "string",
      initialValue: "standard",
      options: { list: [{ title: "Narrow (reading)", value: "narrow" }, { title: "Standard", value: "standard" }, { title: "Wide", value: "wide" }], layout: "radio", direction: "horizontal" },
    }),
    defineField({
      name: "motion",
      title: "Animation",
      type: "string",
      initialValue: "rise",
      description:
        "How the section comes in as it scrolls into view. Its parts (headline, text, pictures, items) follow the text you write, however long. Visitors who ask their device for less motion never see it, and Design & Branding can turn motion off everywhere.",
      options: {
        list: [
          { title: "None", value: "none" },
          { title: "Move in", value: "rise" },
          { title: "Fade in", value: "fade" },
          { title: "Zoom in", value: "zoom" },
          { title: "Unveil the headline", value: "unveil" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
    defineField({
      name: "motionDirection",
      title: "Comes in from",
      type: "string",
      initialValue: "below",
      hidden: ({ parent }) => ((parent as { motion?: string } | undefined)?.motion ?? "none") !== "rise",
      options: {
        list: [
          { title: "Below", value: "below" },
          { title: "The left", value: "left" },
          { title: "The right", value: "right" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
    defineField({
      name: "motionSequence",
      title: "Its parts come in",
      type: "string",
      initialValue: "stagger",
      hidden: ({ parent }) => ((parent as { motion?: string } | undefined)?.motion ?? "none") === "none",
      options: {
        list: [
          { title: "One after another", value: "stagger" },
          { title: "All together", value: "together" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
    defineField({
      name: "motionIntensity",
      title: "Intensity",
      type: "string",
      initialValue: "site",
      hidden: ({ parent }) => ((parent as { motion?: string } | undefined)?.motion ?? "none") === "none",
      description: "The site's own is set in Design & Branding.",
      options: {
        list: [
          { title: "The site's", value: "site" },
          { title: "Subtle", value: "subtle" },
          { title: "Standard", value: "standard" },
          { title: "Expressive", value: "expressive" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
  ],
  preview: { select: { background: "background" }, prepare: ({ background }) => ({ title: `Background: ${background ?? "page"}` }) },
});

/** A button: its words and one approved destination (a page of the website, or an article). */
export const ctaLink = defineType({
  name: "ctaLink",
  title: "Button",
  type: "object",
  fields: [
    defineField({ name: "label", title: "Words on the button", type: "string", validation: (rule) => [rule.required(), rule.max(40).warning("Keep buttons short: under 40 characters.")] }),
    defineField({
      name: "kind",
      title: "Leads to",
      type: "string",
      initialValue: "page",
      options: {
        list: [
          { title: "A page of the website", value: "page" },
          { title: "A landing page", value: "landing" },
          { title: "An article", value: "post" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
    defineField({
      name: "page",
      title: "Page",
      type: "string",
      options: { list: APPROVED_DESTINATIONS.map(({ title, value }) => ({ title, value })) },
      hidden: ({ parent }) => ["post", "landing"].includes((parent as { kind?: string } | undefined)?.kind ?? ""),
      validation: (rule) =>
        rule.custom((value: string | undefined, context) => {
          if (["post", "landing"].includes((context.parent as { kind?: string } | undefined)?.kind ?? "")) return true;
          if (!value) return "Choose where the button leads.";
          return isApprovedDestination(value) ? true : "Choose one of the website's pages.";
        }),
    }),
    defineField({
      name: "landing",
      title: "Landing page",
      type: "reference",
      to: [{ type: "landingPage" }],
      hidden: ({ parent }) => (parent as { kind?: string } | undefined)?.kind !== "landing",
      validation: (rule) => rule.custom((value, context) => ((context.parent as { kind?: string } | undefined)?.kind === "landing" && !value ? "Choose the landing page." : true)),
    }),
    defineField({
      name: "post",
      title: "Article",
      type: "reference",
      to: [{ type: "post" }],
      hidden: ({ parent }) => (parent as { kind?: string } | undefined)?.kind !== "post",
      validation: (rule) => rule.custom((value, context) => ((context.parent as { kind?: string } | undefined)?.kind === "post" && !value ? "Choose the article." : true)),
    }),
  ],
  preview: {
    select: { title: "label", page: "page", post: "post.title", landing: "landing.slug.current" },
    prepare: ({ title, page, post, landing }) => ({ title: title || "Button", subtitle: post ?? (landing ? `/${landing}` : page) ?? "" }),
  },
});

const accentField = defineField({
  name: "accent",
  title: "Words in blue italics",
  type: "string",
  description: "Copy the words from the headline to set in blue italics (they must appear in it exactly).",
  validation: (rule) =>
    rule.custom((value: string | undefined, context) => {
      if (!value) return true;
      return (context.parent as { title?: string } | undefined)?.title?.includes(value) ? true : "These words aren't in the headline, so nothing would be highlighted.";
    }),
});

const headlineField = (max = 90, required = true) => lineField("title", "Headline", max, { rows: 2, required, description: "Press Enter where the line should break." });
const eyebrowField = () => lineField("eyebrow", "Label above the headline", 40, { required: false });

const preview = (kind: string, title = "title") => ({
  select: { title, hidden: "hidden" },
  prepare: ({ title: value, hidden }: { title?: string; hidden?: boolean }) => ({ title: value?.split("\n").join(" ") || kind, subtitle: `${kind}${hidden ? " · hidden" : ""}` }),
});

export const heroSection = defineType({
  name: "heroSection",
  title: "Hero",
  type: "object",
  icon: StarIcon,
  fieldsets: [LOOK],
  fields: [
    eyebrowField(),
    headlineField(90),
    accentField,
    lineField("text", "Lines under the headline", 220, { rows: 3, required: false }),
    imageField("image", "Picture (optional)", { description: "Beside the words from a tablet up, under them on a phone. At least 1600 px wide." }),
    defineField({ name: "primaryCta", title: "Main button", type: "ctaLink" }),
    defineField({ name: "secondaryCta", title: "Second button", type: "ctaLink" }),
    ...look,
  ],
  preview: preview("Hero"),
});

export const featuresSection = defineType({
  name: "featuresSection",
  title: "Features",
  type: "object",
  icon: BulbOutlineIcon,
  fieldsets: [LOOK],
  fields: [
    eyebrowField(),
    headlineField(),
    accentField,
    lineField("intro", "Intro", 260, { rows: 3, required: false }),
    defineField({
      name: "items",
      title: "Features",
      type: "array",
      of: [
        defineArrayMember({
          type: "object",
          name: "feature",
          fields: [lineField("title", "Name", 50), lineField("text", "What it does", 200, { rows: 2 })],
          preview: { select: { title: "title", subtitle: "text" } },
        }),
      ],
      validation: (rule) => rule.required().min(2).max(8),
    }),
    defineField({
      name: "columns",
      title: "Columns on a wide screen",
      type: "number",
      initialValue: 3,
      options: { list: [2, 3, 4], layout: "radio", direction: "horizontal" },
    }),
    ...look,
  ],
  preview: preview("Features"),
});

export const faqSection = defineType({
  name: "faqSection",
  title: "Questions and answers",
  type: "object",
  icon: HelpCircleIcon,
  fieldsets: [LOOK],
  fields: [
    headlineField(70, false),
    defineField({
      name: "faqs",
      title: "Questions",
      type: "array",
      description: "From the shared questions and answers (AEO), so one answer is kept up to date everywhere it appears.",
      of: [defineArrayMember({ type: "reference", to: [{ type: "faq" }] })],
      validation: (rule) => rule.required().min(1).max(12).unique(),
    }),
    ...look,
  ],
  preview: { select: { title: "title", hidden: "hidden", count: "faqs.length" }, prepare: ({ title, hidden }) => ({ title: title?.split("\n").join(" ") || "Questions and answers", subtitle: `FAQ${hidden ? " · hidden" : ""}` }) },
});

export const pricingSection = defineType({
  name: "pricingSection",
  title: "Pricing",
  type: "object",
  icon: TagIcon,
  fieldsets: [LOOK],
  description: "The plans, prices and limits come from Hirvello's billing catalog: nothing here can change them.",
  fields: [
    eyebrowField(),
    headlineField(90, false),
    lineField("intro", "Intro", 260, { rows: 3, required: false }),
    defineField({
      name: "audience",
      title: "Plans for",
      type: "string",
      initialValue: "candidate",
      options: { list: [{ title: "Candidates", value: "candidate" }, { title: "Small businesses", value: "smallBusiness" }, { title: "Recruiting teams", value: "recruiter" }], layout: "radio" },
      validation: (rule) => rule.required(),
    }),
    ...look,
  ],
  preview: preview("Pricing"),
});

export const ctaSection = defineType({
  name: "ctaSection",
  title: "Call to action",
  type: "object",
  icon: LaunchIcon,
  fieldsets: [LOOK],
  fields: [headlineField(70), accentField, lineField("text", "Line", 160, { required: false }), defineField({ name: "primaryCta", title: "Main button", type: "ctaLink", validation: (rule) => rule.required() }), defineField({ name: "secondaryCta", title: "Second button", type: "ctaLink" }), ...look],
  preview: preview("Call to action"),
});

export const gallerySection = defineType({
  name: "gallerySection",
  title: "Gallery",
  type: "object",
  icon: ImagesIcon,
  fieldsets: [LOOK],
  fields: [
    eyebrowField(),
    headlineField(90, false),
    defineField({
      name: "images",
      title: "Pictures",
      type: "array",
      of: [defineArrayMember({ ...imageField("picture", "Picture", { caption: true }) })],
      validation: (rule) => rule.required().min(2).max(12),
    }),
    defineField({ name: "columns", title: "Columns on a wide screen", type: "number", initialValue: 3, options: { list: [2, 3], layout: "radio", direction: "horizontal" } }),
    ...look,
  ],
  preview: preview("Gallery"),
});

export const textSection = defineType({
  name: "textSection",
  title: "Text",
  type: "object",
  icon: DocumentTextIcon,
  fieldsets: [LOOK],
  fields: [eyebrowField(), headlineField(90, false), defineField({ name: "body", title: "Text", type: "richText", validation: (rule) => rule.required() }), ...look],
  preview: preview("Text"),
});

/** Checks an uploaded video's type and size against the asset Sanity stored. */
async function checkUploadedVideo(value: { asset?: { _ref?: string } } | undefined, context: ValidationContext) {
  const ref = value?.asset?._ref;
  if (!ref) return true;
  const asset = await context.getClient({ apiVersion: API_VERSION }).fetch<{ mimeType?: string; size?: number } | null>(`*[_id == $ref][0]{mimeType, size}`, { ref });
  if (!asset) return true;
  if (asset.mimeType && !ACCEPTED_VIDEO_TYPES.includes(asset.mimeType)) return "Use an MP4 or WebM video.";
  if (asset.size && asset.size > MAX_VIDEO_BYTES) return "This video is over 50 MB. Export it shorter or smaller (1080p, H.264).";
  return true;
}

export const mediaSection = defineType({
  name: "mediaSection",
  title: "Picture or video",
  type: "object",
  icon: PlayIcon,
  fieldsets: [LOOK],
  fields: [
    eyebrowField(),
    headlineField(90, false),
    lineField("text", "Line", 220, { rows: 2, required: false }),
    defineField({
      name: "mediaType",
      title: "Show",
      type: "string",
      initialValue: "image",
      options: { list: [{ title: "A picture", value: "image" }, { title: "A video", value: "video" }], layout: "radio", direction: "horizontal" },
    }),
    imageField("image", "Picture", {
      caption: true,
      description: "For a video, this is its poster: the frame shown before it plays, its size, and the still picture for visitors who ask for less motion.",
    }),
    imageField("mobileImage", "Picture for phones (optional)", {
      required: false,
      description: "Phones (under 768 pixels wide) see this still picture instead, for example a taller crop, or a lighter page than a video. Leave it empty to show the same everywhere.",
    }),
    defineField({
      name: "video",
      title: "Video",
      type: "file",
      options: { accept: ACCEPTED_VIDEO_TYPES.join(",") },
      hidden: ({ parent }) => (parent as { mediaType?: string } | undefined)?.mediaType !== "video",
      description: "MP4 or WebM, under 50 MB. Silent works best: it plays muted.",
      validation: (rule: FileRule) =>
        rule.custom(checkUploadedVideo).custom((value, context) => ((context.parent as { mediaType?: string } | undefined)?.mediaType === "video" && !value ? "Upload the video." : true)),
    }),
    defineField({
      name: "autoplay",
      title: "Play by itself, muted and looping",
      type: "boolean",
      initialValue: false,
      hidden: ({ parent }) => (parent as { mediaType?: string } | undefined)?.mediaType !== "video",
      description:
        "Only while it's on screen, with a pause button over its corner. Otherwise it waits for the play button. Never plays by itself for visitors who ask for less motion or to save data, or when Design & Branding has demonstrations wait for a click.",
    }),
    ...look,
  ],
  validation: (rule) =>
    rule.custom((value: { mediaType?: string; image?: { asset?: unknown } } | undefined) =>
      value?.image?.asset ? true : value?.mediaType === "video" ? "A video needs its poster picture (it reserves the video's space)." : "Choose the picture.",
    ),
  preview: { select: { title: "title", hidden: "hidden", media: "image", mediaType: "mediaType" }, prepare: ({ title, hidden, media, mediaType }) => ({ title: title?.split("\n").join(" ") || (mediaType === "video" ? "Video" : "Picture"), subtitle: `${mediaType === "video" ? "Video" : "Picture"}${hidden ? " · hidden" : ""}`, media }) },
});

export const testimonialsSection = defineType({
  name: "testimonialsSection",
  title: "Testimonials",
  type: "object",
  icon: CommentIcon,
  fieldsets: [LOOK],
  description: "Only testimonials with their permission recorded appear on the website.",
  fields: [
    eyebrowField(),
    headlineField(90, false),
    defineField({
      name: "testimonials",
      title: "Testimonials",
      type: "array",
      of: [defineArrayMember({ type: "reference", to: [{ type: "testimonial" }], options: { filter: "consent == true" } })],
      validation: (rule) => rule.required().min(1).max(6).unique(),
    }),
    ...look,
  ],
  preview: preview("Testimonials"),
});

/** A reusable block placed on a page: written once (Reusable sections), shown wherever it's placed. */
export const reusableSection = defineType({
  name: "reusableSection",
  title: "Reusable section",
  type: "object",
  icon: BlockElementIcon,
  fields: [
    defineField({ name: "block", title: "Block", type: "reference", to: [{ type: "sectionBlock" }], validation: (rule) => rule.required() }),
    defineField({ name: "hidden", title: "Hide it on this page", type: "boolean", initialValue: false }),
  ],
  preview: { select: { title: "block.title", hidden: "hidden" }, prepare: ({ title, hidden }) => ({ title: title || "Reusable section", subtitle: `Reusable${hidden ? " · hidden" : ""}` }) },
});

/** The home page's own sections, which stay in code but can be reordered or hidden (frontend/components/site/home). */
export const HOME_BUILT_INS = [
  { title: "How it works", value: "howItWorks" },
  { title: "Evidence demo", value: "evidence" },
  { title: "Who it's built for", value: "audiences" },
  { title: "Meet Bobby", value: "product" },
  { title: "Why Hirvello", value: "why" },
  { title: "Questions and answers", value: "faq" },
  { title: "Closing invitation", value: "closing" },
];

export const builtInSection = defineType({
  name: "builtInSection",
  title: "Home page section",
  type: "object",
  icon: BlockElementIcon,
  description: "One of the home page's approved sections. Its words are edited above; here you choose where it goes, or hide it.",
  fields: [
    defineField({ name: "section", title: "Section", type: "string", options: { list: HOME_BUILT_INS }, validation: (rule) => rule.required() }),
    defineField({ name: "hidden", title: "Hide this section", type: "boolean", initialValue: false }),
    defineField({
      name: "motion",
      title: "Animation",
      type: "string",
      initialValue: "designed",
      description: "As designed: it comes in as it scrolls into view, and its demonstration plays. Still: it's simply there.",
      options: {
        list: [
          { title: "As designed", value: "designed" },
          { title: "Still", value: "none" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
  ],
  preview: {
    select: { section: "section", hidden: "hidden", motion: "motion" },
    prepare: ({ section, hidden, motion }) => ({
      title: HOME_BUILT_INS.find((option) => option.value === section)?.title ?? "Home page section",
      subtitle: `Approved section${hidden ? " · hidden" : ""}${motion === "none" ? " · still" : ""}`,
    }),
  },
});

/** Every section a page can hold, in the order the Add menu lists them. */
export const definitionsSection = defineType({
  name: "definitionsSection",
  title: "Definitions",
  type: "object",
  icon: BookIcon,
  fieldsets: [LOOK],
  fields: [
    headlineField(70, false),
    lineField("intro", "Introduction", 240, { rows: 2, required: false }),
    defineField({
      name: "definitions",
      title: "Terms",
      type: "array",
      description: "From the shared definitions (AEO), so one definition is kept up to date everywhere it appears. Shown with DefinedTerm structured data.",
      of: [defineArrayMember({ type: "reference", to: [{ type: "definition" }] })],
      validation: (rule) => rule.required().min(1).max(20).unique(),
    }),
    ...look,
  ],
  preview: { select: { title: "title", hidden: "hidden" }, prepare: ({ title, hidden }) => ({ title: title?.split("\n").join(" ") || "Definitions", subtitle: `Definitions${hidden ? " · hidden" : ""}` }) },
});

const noPrice = (value: string | undefined) => (statesAPrice(value) ? PRICE_MESSAGE : true);

export const comparisonSection = defineType({
  name: "comparisonSection",
  title: "Comparison",
  type: "object",
  icon: SplitVerticalIcon,
  description: "Compare approaches (for example Hirvello and spreadsheets), not named companies, and only with what's true and checkable today.",
  fieldsets: [LOOK],
  fields: [
    headlineField(70),
    lineField("intro", "Introduction", 240, { rows: 2, required: false }),
    defineField({
      name: "columnTitles",
      title: "What's compared",
      type: "array",
      of: [{ type: "string", validation: (rule) => rule.required().max(40) }],
      description: "Two to four column headings, e.g. Hirvello, Spreadsheets and email.",
      validation: (rule) => rule.required().min(2).max(4).unique(),
    }),
    defineField({
      name: "rows",
      title: "Rows",
      type: "array",
      of: [
        defineArrayMember({
          type: "object",
          name: "comparisonRow",
          fields: [
            lineField("criterion", "What's compared in this row", 60),
            defineField({
              name: "values",
              title: "One entry per column, in the same order",
              type: "array",
              of: [{ type: "string", validation: (rule) => rule.max(120).custom(noPrice) }],
              validation: (rule) =>
                rule.required().custom((values: string[] | undefined, context) => {
                  const columns = (findSection(context.document, context.path) as { columnTitles?: string[] } | undefined)?.columnTitles?.length ?? 0;
                  return columns && values && values.length !== columns ? `Give ${columns} entries, one per column (there are ${values.length}).` : true;
                }),
            }),
          ],
          preview: { select: { title: "criterion", values: "values" }, prepare: ({ title, values }) => ({ title, subtitle: (values ?? []).join(" · ") }) },
        }),
      ],
      validation: (rule) => rule.required().min(1).max(15),
    }),
    { ...httpsUrlList("sources", "Sources", "Where each claim about another approach comes from. Listed under the table."), validation: (rule) => rule.unique().max(12) },
    ...look,
  ],
  preview: { select: { title: "title", hidden: "hidden" }, prepare: ({ title, hidden }) => ({ title: title?.split("\n").join(" ") || "Comparison", subtitle: `Comparison${hidden ? " · hidden" : ""}` }) },
});

/** The section a nested value sits in, found by following the validation path up to the section's _key. */
function findSection(document: unknown, path: ValidationContext["path"]): unknown {
  let node: unknown = document;
  let section: unknown;
  for (const segment of path ?? []) {
    if (node == null) return section;
    if (typeof segment === "object" && segment && "_key" in segment) node = (node as { _key?: string }[]).find((item) => item?._key === segment._key);
    else node = (node as Record<string | number, unknown>)[segment as string | number];
    if ((node as { _type?: string } | undefined)?._type === "comparisonSection") section = node;
  }
  return section;
}

/** The evidence demo (schemas/evidence.ts) as a page builder section: the same fields, then Hide and Appearance. */
export const evidenceSection = defineType({
  name: "evidenceSection",
  title: "Evidence demo",
  type: "object",
  icon: HighlightIcon,
  description: "One fictional application, read by a keyword filter and by Hirvello. Leave the sample empty to keep the built-in one.",
  fieldsets: [LOOK],
  fields: [...evidenceFields, ...look],
  preview: {
    select: { title: "title", role: "role", hidden: "hidden" },
    prepare: ({ title, role, hidden }) => ({
      title: title?.split("\n").join(" ") || "Evidence demo",
      subtitle: `Evidence demo · ${role || "built-in sample"}${hidden ? " · hidden" : ""}`,
    }),
  },
});

export const SECTION_TYPES = [
  "heroSection",
  "featuresSection",
  "mediaSection",
  "textSection",
  "gallerySection",
  "testimonialsSection",
  "faqSection",
  "definitionsSection",
  "comparisonSection",
  "evidenceSection",
  "pricingSection",
  "ctaSection",
];

export const sectionBlock = defineType({
  name: "sectionBlock",
  title: "Reusable section",
  type: "document",
  icon: BlockContentIcon,
  fields: [
    lineField("title", "Name (for the team)", 80, { description: "Shown in the Studio only, e.g. “Spring hiring call to action”." }),
    defineField({
      name: "content",
      title: "Section",
      type: "array",
      description: "One section. Changing it changes every page it's placed on: preview them before you publish.",
      of: SECTION_TYPES.map((type) => defineArrayMember({ type })),
      validation: (rule) => rule.required().length(1).error("A reusable block holds exactly one section."),
    }),
    defineField({ name: "review", title: "Review", type: "review" }),
  ],
  preview: { select: { title: "title", type: "content.0._type" }, prepare: ({ title, type }) => ({ title: title || "Reusable section", subtitle: type ? `Reusable · ${type.replace("Section", "")}` : "Reusable" }) },
});

/** A page builder field: any section, in any order, plus reusable blocks. */
export function sectionsField(name: string, title: string, options: { group?: string; description?: string; extra?: string[] } = {}) {
  return defineField({
    name,
    title,
    type: "array",
    group: options.group,
    description: options.description ?? "Add, reorder (drag the handle), hide or remove sections. Each appears on the page in this order.",
    of: [...SECTION_TYPES, ...(options.extra ?? []), "reusableSection"].map((type) => defineArrayMember({ type })),
    validation: (rule) => rule.max(30),
  });
}
