import { BasketIcon } from "@sanity/icons/Basket";
import { CogIcon } from "@sanity/icons/Cog";
import { HomeIcon } from "@sanity/icons/Home";
import { SearchIcon } from "@sanity/icons/Search";
import { TagIcon } from "@sanity/icons/Tag";
import { UserIcon } from "@sanity/icons/User";
import { UsersIcon } from "@sanity/icons/Users";
import { defineArrayMember, defineField, defineType, type StringRule, type TextRule } from "sanity";

import {
  candidatesPageInitial,
  homePageInitial,
  pricingPageInitial,
  recruitersPageInitial,
  siteSettingsInitial,
  smallBusinessPageInitial,
} from "../configuration/initial-content";
import { PRICE_MESSAGE, statesAPrice } from "../configuration/pricing";
import { AI_CRAWLER_CHOICES, robotsPathProblem } from "../configuration/robots";
import { ctaLabelField, faqsField, httpsUrlList, imageField, lineField } from "./fields";
import { HOME_BUILT_INS, sectionsField } from "./sections";

/*
 * The website's pages, one document each (singletons, with fixed ids the website asks for). Each field is the words in
 * one place of an existing layout: the layouts themselves, where buttons lead and everything the product does stay in
 * code. A field left empty shows the website's built-in copy.
 */

const GROUPS = [
  { name: "content", title: "Content", default: true },
  { name: "layout", title: "Layout" },
  { name: "faq", title: "Q&A" },
  { name: "seo", title: "SEO" },
  { name: "publishing", title: "Publishing" },
];

const moreSections = sectionsField("sections", "More sections", {
  group: "layout",
  description: "Page builder sections shown after the page's own content and before its questions and answers. Add, reorder, hide or remove them.",
});

const common = [
  faqsField("faq"),
  defineField({ name: "seo", title: "SEO and sharing", type: "seo", group: "seo" }),
  defineField({ name: "review", title: "Review", type: "review", group: "publishing" }),
];

// A field's group must be one its own type declares: only a document's top-level fields take one. A group on a field
// inside an object (the hero, How it works...) crashes the Studio's form ("Field group 'content' is not defined").
const headline = (name: string, title: string, max: number, group?: string) =>
  lineField(name, title, max, { rows: 2, group, description: "Press Enter where the line should break." });

const accent = (group?: string) =>
  defineField({
    name: "accent",
    title: "Words in blue italics",
    group,
    type: "string",
    description: "Copy the words from the headline to set in blue italics (they must appear in it exactly).",
    validation: (rule: StringRule) =>
      rule.custom((value: string | undefined, context) => {
        const parent = context.parent as { title?: string } | undefined;
        if (!value) return true;
        return parent?.title?.includes(value) ? true : "These words aren't in the headline, so nothing would be highlighted.";
      }),
  });

const item = (fields: ReturnType<typeof defineField>[], preview: { title: string; subtitle?: string }) =>
  defineArrayMember({ type: "object", fields, preview: { select: preview } });

export const homePage = defineType({
  name: "homePage",
  title: "Home page",
  type: "document",
  icon: HomeIcon,
  groups: GROUPS,
  initialValue: homePageInitial,
  fields: [
    defineField({
      name: "hero",
      title: "Opening (hero)",
      description: "The home page (/): the headline beside the laptop playing the product demo, a line under it and two buttons.",
      type: "object",
      group: "content",
      options: { collapsible: true },
      fields: [
        lineField("eyebrow", "Pill above the headline (optional)", 40, {
          required: false,
          description: "Leave it empty for the approved hero, which has none. Words here appear in a small pill, after “New”.",
        }),
        headline("title", "Headline", 70),
        accent(),
        lineField("description", "Lines under the headline", 140, { rows: 2, description: "Press Enter where the line should break." }),
        ctaLabelField("primaryCtaLabel", "Main button (to Get started)"),
        ctaLabelField("secondaryCtaLabel", "Second button (to How it works)"),
      ],
    }),
    defineField({
      name: "howItWorks",
      title: "How it works",
      description: "The home page's three steps (/), beside the product window.",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        lineField("eyebrow", "Label", 40),
        headline("title", "Headline", 70),
        lineField("intro", "Intro", 160, { rows: 2 }),
        defineField({
          name: "steps",
          title: "Steps",
          type: "array",
          description: "Exactly three: each opens its own screen in the product window.",
          of: [item([lineField("title", "Step", 40), lineField("text", "Line", 90)], { title: "title", subtitle: "text" })],
          validation: (rule) => rule.length(3).error("Three steps, one for each screen."),
        }),
      ],
    }),
    defineField({
      name: "evidence",
      title: "Evidence demo",
      description: "One fictional application, read by a keyword filter and by Hirvello. Move or hide it in the Page layout.",
      type: "evidenceDemo",
      group: "content",
    }),
    defineField({
      name: "audiences",
      title: "Who it's built for",
      description: "The home page (/): Recruiters, Small Business and Candidates, each with its path into the Hirvello mark.",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        lineField("eyebrow", "Label", 40),
        headline("title", "Headline", 70),
        lineField("intro", "Intro", 160, { rows: 2 }),
        ...(
          [
            ["recruiters", "Recruiters"],
            ["candidates", "Candidates"],
            ["smallBusinesses", "Small businesses"],
          ] as const
        ).map(([name, title]) =>
          defineField({
            name,
            title,
            type: "object",
            options: { collapsible: true },
            fields: [lineField("line", "One line", 110, { description: "Shown when this audience is chosen." })],
          }),
        ),
      ],
    }),
    defineField({
      name: "product",
      title: "Meet Bobby",
      description: "The home page (/): the heading over Bobby's sample conversations, which stay in code.",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        lineField("eyebrow", "Label", 40),
        headline("title", "Headline", 70),
        lineField("intro", "Intro", 200, { rows: 2 }),
      ],
    }),
    defineField({
      name: "closing",
      title: "Closing invitation",
      description: "The navy panel with Bobby at the foot of the home page (/).",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        headline("title", "Headline", 70),
        accent(),
        lineField("text", "Line", 140),
        ctaLabelField("primaryCtaLabel", "Main button (to Get started)"),
        ctaLabelField("secondaryCtaLabel", "Second button (Book a demo)"),
      ],
    }),
    {
      ...sectionsField("layout", "Page layout", {
        group: "layout",
        extra: ["builtInSection"],
        description:
          "The home page under its opening, top to bottom. Drag to reorder, hide a section, or add page builder sections between the approved ones. The opening (hero) always comes first: it holds the page's main heading.",
      }),
      validation: (rule) =>
        rule.max(30).custom((items: { _type?: string; section?: string }[] | undefined) => {
          const builtIns = (items ?? []).filter((item) => item._type === "builtInSection").map((item) => item.section);
          const repeated = builtIns.find((section, index) => section && builtIns.indexOf(section) !== index);
          if (repeated) return `${HOME_BUILT_INS.find((option) => option.value === repeated)?.title ?? repeated} is in the layout twice.`;
          return true;
        }),
    },
    ...common,
  ],
  preview: { prepare: () => ({ title: "Home page", subtitle: "/ (and Business HQ's product and audiences)" }) },
});

export const recruitersPage = defineType({
  name: "recruitersPage",
  title: "For recruiters",
  type: "document",
  icon: UsersIcon,
  groups: GROUPS,
  initialValue: recruitersPageInitial,
  fields: [
    lineField("eyebrow", "Label", 40, { group: "content" }),
    lineField("title", "Headline (h1)", 90, { group: "content" }),
    lineField("intro", "Intro", 420, { rows: 4, group: "content" }),
    defineField({
      name: "groups",
      title: "Feature groups",
      type: "array",
      group: "content",
      description: "One to four columns, each a heading over a short list.",
      of: [
        item(
          [
            lineField("title", "Heading", 40),
            defineField({
              name: "items",
              title: "Items",
              type: "array",
              of: [item([lineField("name", "Name", 50), lineField("text", "Line", 160, { rows: 2 })], { title: "name", subtitle: "text" })],
              validation: (rule) => rule.min(1).max(8),
            }),
          ],
          { title: "title" },
        ),
      ],
      validation: (rule) => rule.min(1).max(4),
    }),
    defineField({
      name: "evidence",
      title: "Evidence demo",
      description: "Under the feature groups: one fictional application, read by a keyword filter and by Hirvello.",
      type: "evidenceDemo",
      group: "content",
    }),
    ctaLabelField("primaryCtaLabel", "Main button (Book a demo)", "content"),
    ctaLabelField("secondaryCtaLabel", "Second button (existing customers sign in)", "content"),
    moreSections,
    ...common,
  ],
  preview: { prepare: () => ({ title: "For recruiters", subtitle: "/for-recruiters" }) },
});

export const candidatesPage = defineType({
  name: "candidatesPage",
  title: "For candidates",
  type: "document",
  icon: UserIcon,
  groups: GROUPS,
  initialValue: candidatesPageInitial,
  fields: [
    lineField("eyebrow", "Label", 40, { group: "content" }),
    lineField("title", "Headline (h1)", 90, { group: "content" }),
    lineField("intro", "Intro", 420, { rows: 4, group: "content" }),
    defineField({
      name: "features",
      title: "What the portal does",
      type: "array",
      group: "content",
      description: "Two to twelve short lines, shown as a list.",
      of: [defineArrayMember({ type: "string", validation: (rule) => rule.max(60) })],
      validation: (rule) => rule.min(2).max(12),
    }),
    defineField({
      name: "example",
      title: "Example account",
      type: "object",
      group: "content",
      description: "A made-up example: never a real employer, candidate or application.",
      options: { collapsible: true },
      fields: [
        lineField("title", "Title", 40),
        defineField({
          name: "applications",
          title: "Applications",
          type: "array",
          of: [item([lineField("company", "Company (made up)", 40), lineField("role", "Role", 40), lineField("stage", "Stage", 20)], { title: "company", subtitle: "role" })],
          validation: (rule) => rule.min(1).max(5),
        }),
        lineField("caption", "Caption", 200, { rows: 2 }),
      ],
    }),
    ctaLabelField("primaryCtaLabel", "Main button (create an account)", "content"),
    ctaLabelField("secondaryCtaLabel", "Second button (the job board)", "content"),
    ctaLabelField("tertiaryCtaLabel", "Link (candidate sign in)", "content"),
    moreSections,
    ...common,
  ],
  preview: { prepare: () => ({ title: "For candidates", subtitle: "/for-candidates" }) },
});

export const smallBusinessPage = defineType({
  name: "smallBusinessPage",
  title: "For small businesses",
  type: "document",
  icon: BasketIcon,
  groups: GROUPS,
  initialValue: smallBusinessPageInitial,
  fields: [
    lineField("eyebrow", "Label", 40, { group: "content" }),
    lineField("title", "Headline (h1)", 90, { group: "content" }),
    lineField("intro", "Intro", 420, { rows: 4, group: "content" }),
    defineField({
      name: "steps",
      title: "Steps",
      type: "array",
      group: "content",
      description: "Two to six numbered steps, in the order they happen.",
      of: [item([lineField("label", "Step", 40), lineField("text", "Line", 160, { rows: 2 })], { title: "label", subtitle: "text" })],
      validation: (rule) => rule.min(2).max(6),
    }),
    defineField({
      name: "example",
      title: "Example",
      type: "object",
      group: "content",
      description: "A made-up example of Simple Hire, not a real business.",
      options: { collapsible: true },
      fields: [
        lineField("quote", "What the owner says", 260, { rows: 3 }),
        lineField("draftLabel", "Draft label", 30),
        lineField("jobTitle", "Job title", 40),
        defineField({ name: "facts", title: "Facts", type: "array", of: [defineArrayMember({ type: "string", validation: (rule) => rule.max(30) })], validation: (rule) => rule.min(1).max(6) }),
        lineField("caption", "Caption", 260, { rows: 3 }),
      ],
    }),
    ctaLabelField("primaryCtaLabel", "Main button (start Simple Hire)", "content"),
    ctaLabelField("secondaryCtaLabel", "Link (sign in)", "content"),
    moreSections,
    ...common,
  ],
  preview: { prepare: () => ({ title: "For small businesses", subtitle: "/for-small-businesses" }) },
});

/** Pricing copy: optional (empty shows the built-in words), within the layout's length, and never an amount of money. */
function pricingCopy(name: string, title: string, max: number, options: { rows?: number; group?: string; description?: string } = {}) {
  const rules = (rule: StringRule | TextRule) => [
    rule.max(max).warning(`Over ${max} characters may not fit the layout.`),
    rule.custom((value: string | undefined) => (statesAPrice(value) ? PRICE_MESSAGE : true)),
  ];
  const common = { name, title, group: options.group, description: options.description };
  return options.rows
    ? defineField({ ...common, type: "text", rows: options.rows, validation: (rule: TextRule) => rules(rule) })
    : defineField({ ...common, type: "string", validation: (rule: StringRule) => rules(rule) });
}

const pricingCategory = (name: string, title: string, plans: string) =>
  defineField({
    name,
    title,
    type: "object",
    group: "content",
    description: `The words for ${plans}. Prices, limits and what each plan includes come from the billing catalog.`,
    options: { collapsible: true, collapsed: true },
    fields: [
      pricingCopy("intro", "Intro", 260, { rows: 3 }),
      pricingCopy("basic", "Basic: one line", 120),
      pricingCopy("plus", "Plus: one line", 120),
      pricingCopy("pro", "Pro: one line", 120),
      pricingCopy("note", "Note under the plans", 300, { rows: 3 }),
    ],
  });

/**
 * The Pricing page's words. Marketing writes the headline, each plan's line, the notes, the FAQs and the SEO; prices,
 * limits, features, Stripe's prices and AI credits are Hirvello's billing catalog and can't be edited here.
 */
export const pricingPage = defineType({
  name: "pricingPage",
  title: "Pricing",
  type: "document",
  icon: TagIcon,
  groups: GROUPS,
  initialValue: pricingPageInitial,
  fields: [
    pricingCopy("eyebrow", "Label", 40, { group: "content" }),
    pricingCopy("title", "Headline (h1)", 90, { rows: 2, group: "content", description: "Press Enter where the line should break." }),
    accent("content"),
    pricingCopy("intro", "Intro", 420, { rows: 4, group: "content" }),
    pricingCopy("notice", "Notice above the plans", 300, {
      rows: 3,
      group: "content",
      description: "Optional. While payments aren't open, the page shows its own beta note when this is empty.",
    }),
    pricingCategory("candidate", "Candidates", "the candidate plans"),
    pricingCategory("smallBusiness", "Small businesses", "the small business plans"),
    pricingCategory("recruiter", "Recruiting teams", "the recruiting team plans"),
    pricingCopy("comparisonTitle", "Comparison heading", 60, { group: "content" }),
    pricingCopy("creditsTitle", "AI credits heading", 60, { group: "content" }),
    pricingCopy("creditsIntro", "AI credits explanation", 300, { rows: 3, group: "content" }),
    moreSections,
    ...common,
  ],
  preview: { prepare: () => ({ title: "Pricing", subtitle: "/pricing" }) },
});

export const siteSettings = defineType({
  name: "siteSettings",
  title: "Site settings",
  type: "document",
  icon: CogIcon,
  initialValue: siteSettingsInitial,
  fields: [
    lineField("organizationName", "Organization name", 60, { description: "As it appears in structured data for search engines." }),
    defineField({
      name: "defaultSeo",
      title: "Default SEO",
      type: "object",
      description: "Used by any page that has no SEO of its own.",
      fields: [
        lineField("title", "Default title", 70, { required: false }),
        lineField("description", "Default description", 160, { rows: 3, required: false }),
        imageField("socialImage", "Default sharing image", { description: "1200 × 630. Without one, the built-in Hirvello card is used." }),
      ],
    }),
    httpsUrlList("sameAs", "Official profiles", "Hirvello's own LinkedIn, Instagram and similar pages, for search engines. Only accounts Hirvello owns."),
    defineField({
      name: "robots",
      title: "Search engine and AI crawler access (robots.txt)",
      type: "object",
      description:
        "Within safe limits: the portals, sign-in and the API are always closed to crawlers, preview deployments are closed entirely, and the whole website can't be closed from here. Crawlers that ignore robots.txt aren't stopped by it, and keeping one out doesn't remove what it already has.",
      options: { collapsible: true, collapsed: true },
      fields: [
        defineField({
          name: "aiCrawlers",
          title: "AI crawlers",
          type: "string",
          initialValue: "allow",
          options: { list: AI_CRAWLER_CHOICES, layout: "radio" },
        }),
        defineField({
          name: "disallow",
          title: "Also keep crawlers away from",
          type: "array",
          of: [{ type: "string" }],
          description: "Public paths that shouldn't be crawled, e.g. /pilot-terms. To keep one page out of search results, use its own \"Hide from search engines\" instead.",
          validation: (rule) =>
            rule.max(20).unique().custom((paths: string[] | undefined) => {
              for (const path of paths ?? []) {
                const problem = robotsPathProblem(path);
                if (problem) return `${path || "(empty)"}: ${problem}`;
              }
              return true;
            }),
        }),
      ],
    }),
    defineField({ name: "review", title: "Review", type: "review" }),
  ],
  preview: { prepare: () => ({ title: "Site settings", subtitle: "Defaults for every page" }) },
});

/** The routes whose words stay in code but whose SEO the SEO Manager can set. */
export const SEO_ROUTES = [
  { title: "Business HQ (/business)", value: "/business" },
  { title: "Product (/product)", value: "/product" },
  { title: "Pricing (/pricing)", value: "/pricing" },
  { title: "About (/about)", value: "/about" },
  { title: "Careers at Hirvello (/about/careers)", value: "/about/careers" },
  { title: "Contact (/contact)", value: "/contact" },
  { title: "Blog index (/blog)", value: "/blog" },
  { title: "Privacy (/privacy)", value: "/privacy" },
  { title: "Terms (/terms)", value: "/terms" },
];

export const routeSeo = defineType({
  name: "routeSeo",
  title: "Page SEO",
  type: "document",
  icon: SearchIcon,
  fields: [
    defineField({
      name: "route",
      title: "Page",
      type: "string",
      options: { list: SEO_ROUTES },
      validation: (rule) =>
        rule.required().custom(async (route: string | undefined, context) => {
          if (!route) return true;
          const id = (context.document?._id ?? "").replace(/^drafts\./, "");
          const taken = await context
            .getClient({ apiVersion: "2025-02-19" })
            .fetch<number>(`count(*[_type == "routeSeo" && route == $route && !(_id in [$id, "drafts." + $id])])`, { route, id });
          return taken ? "This page already has SEO settings: edit those instead." : true;
        }),
    }),
    defineField({ name: "seo", title: "SEO and sharing", type: "seo" }),
    defineField({ name: "review", title: "Review", type: "review" }),
  ],
  preview: {
    select: { route: "route", title: "seo.title" },
    prepare: ({ route, title }) => ({ title: SEO_ROUTES.find((option) => option.value === route)?.title ?? "Choose a page", subtitle: title || "Uses the page's own title" }),
  },
});
