import { BasketIcon } from "@sanity/icons/Basket";
import { CogIcon } from "@sanity/icons/Cog";
import { HomeIcon } from "@sanity/icons/Home";
import { SearchIcon } from "@sanity/icons/Search";
import { UserIcon } from "@sanity/icons/User";
import { UsersIcon } from "@sanity/icons/Users";
import { defineArrayMember, defineField, defineType, type StringRule } from "sanity";

import {
  candidatesPageInitial,
  homePageInitial,
  recruitersPageInitial,
  siteSettingsInitial,
  smallBusinessPageInitial,
} from "../configuration/initial-content";
import { ctaLabelField, faqsField, httpsUrlList, imageField, lineField } from "./fields";

/*
 * The website's pages, one document each (singletons, with fixed ids the website asks for). Each field is the words in
 * one place of an existing layout: the layouts themselves, where buttons lead and everything the product does stay in
 * code. A field left empty shows the website's built-in copy.
 */

const GROUPS = [
  { name: "content", title: "Content", default: true },
  { name: "faq", title: "Q&A" },
  { name: "seo", title: "SEO" },
  { name: "publishing", title: "Publishing" },
];

const common = [
  faqsField("faq"),
  defineField({ name: "seo", title: "SEO and sharing", type: "seo", group: "seo" }),
  defineField({ name: "review", title: "Review", type: "review", group: "publishing" }),
];

const headline = (name: string, title: string, max: number, group = "content") =>
  lineField(name, title, max, { rows: 2, group, description: "Press Enter where the line should break." });

const accent = (name = "accent") =>
  defineField({
    name,
    title: "Words in blue",
    type: "string",
    description: "Copy the words from the headline that should be blue (they must appear in it exactly).",
    validation: (rule: StringRule) =>
      rule.custom((value: string | undefined, context) => {
        const parent = context.parent as { title?: string } | undefined;
        if (!value) return true;
        return parent?.title?.includes(value) ? true : "These words aren't in the headline, so nothing would be blue.";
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
      description: "Hirvello Personal (/): Bobby's hello, the headline beside him and the two ways in.",
      type: "object",
      group: "content",
      options: { collapsible: true },
      fields: [
        lineField("eyebrow", "Bobby's hello, above the headline", 40),
        headline("title", "Headline", 70),
        accent(),
        lineField("description", "Lines under the headline", 140, { rows: 2, description: "Press Enter where the line should break." }),
        ctaLabelField("primaryCtaLabel", "Main button (to the job board)"),
        ctaLabelField("secondaryCtaLabel", "Link (candidate sign in)"),
      ],
    }),
    defineField({
      name: "howItWorks",
      title: "How it works",
      description: "Hirvello Personal's three steps (/).",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        lineField("eyebrow", "Label", 40),
        lineField("title", "Headline", 70),
        lineField("intro", "Intro", 160, { rows: 2 }),
        defineField({
          name: "steps",
          title: "Steps",
          type: "array",
          description: "Exactly three: each sits under its own picture of the product.",
          of: [item([lineField("title", "Step", 40), lineField("text", "Line", 90)], { title: "title", subtitle: "text" })],
          validation: (rule) => rule.length(3).error("Three steps, one for each picture."),
        }),
      ],
    }),
    defineField({
      name: "audiences",
      title: "Who it's for",
      description: "Shown on Business HQ (/business).",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        lineField("eyebrow", "Label", 40),
        lineField("title", "Headline", 70),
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
            fields: [lineField("line", "One line", 80), imageField("image", "Photo", { description: "Optional: replaces the built-in photo. 3:2, at least 1200 × 800." })],
          }),
        ),
      ],
    }),
    defineField({
      name: "product",
      title: "The product",
      description: "Shown on Business HQ (/business).",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        lineField("eyebrow", "Label", 40),
        lineField("title", "Headline", 70),
        lineField("intro", "Intro", 200, { rows: 2 }),
        defineField({
          name: "features",
          title: "Features",
          type: "array",
          description: "Exactly four: each keeps its icon (gaps noticed, updates drafted, assistant, every application followed).",
          of: [item([lineField("title", "Feature", 50), lineField("text", "Description", 200, { rows: 3 })], { title: "title", subtitle: "text" })],
          validation: (rule) => rule.length(4).error("Four features, one for each icon."),
        }),
        imageField("image", "Photo", { description: "Optional: replaces the built-in photo. 3:2, at least 1200 × 800." }),
        ctaLabelField("ctaLabel", "Button (to the product page)"),
      ],
    }),
    defineField({
      name: "closing",
      title: "Closing invitation",
      description: "The panel with Bobby at the foot of Hirvello Personal (/).",
      type: "object",
      group: "content",
      options: { collapsible: true, collapsed: true },
      fields: [
        headline("title", "Headline", 70),
        accent(),
        lineField("text", "Line", 140),
        ctaLabelField("primaryCtaLabel", "Main button (to the job board)"),
        ctaLabelField("secondaryCtaLabel", "Second button (create an account)"),
      ],
    }),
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
    ctaLabelField("primaryCtaLabel", "Main button (create a company workspace)", "content"),
    ctaLabelField("secondaryCtaLabel", "Second button (recruiter sign in)", "content"),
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
    ...common,
  ],
  preview: { prepare: () => ({ title: "For small businesses", subtitle: "/for-small-businesses" }) },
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
