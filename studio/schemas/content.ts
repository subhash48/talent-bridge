import { BookIcon } from "@sanity/icons/Book";
import { DocumentTextIcon } from "@sanity/icons/DocumentText";
import { HelpCircleIcon } from "@sanity/icons/HelpCircle";
import { TagIcon } from "@sanity/icons/Tag";
import { UserIcon } from "@sanity/icons/User";
import { defineArrayMember, defineField, defineType } from "sanity";

import { PRICE_MESSAGE, statesAPrice } from "../configuration/pricing";
import { faqsField, httpsUrlList, imageField, lineField } from "./fields";

/*
 * The blog (articles, authors, categories) and the questions and answers pages can show. Written for people first and
 * for answer engines second: a short direct answer or summary up front, dated, attributed, with sources.
 */

export const post = defineType({
  name: "post",
  title: "Article",
  type: "document",
  icon: DocumentTextIcon,
  groups: [
    { name: "content", title: "Content", default: true },
    { name: "details", title: "Details" },
    { name: "seo", title: "SEO" },
    { name: "publishing", title: "Publishing" },
  ],
  fields: [
    defineField({
      name: "title",
      title: "Title",
      type: "string",
      group: "content",
      validation: (rule) => [rule.required(), rule.max(110).error("Too long for a headline."), rule.max(70).warning("Search results cut titles off after about 60–70 characters.")],
    }),
    defineField({
      name: "slug",
      title: "Address",
      type: "slug",
      group: "content",
      description: "The article's address: hirvello.com/blog/<this>. Lowercase words and hyphens. Don't change it once published.",
      options: { source: "title", maxLength: 96, slugify: (input: string) => input.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 96) },
      validation: (rule) =>
        rule.required().custom((slug: { current?: string } | undefined) =>
          !slug?.current || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug.current) ? true : "Use lowercase letters, numbers and single hyphens only.",
        ),
    }),
    defineField({
      name: "excerpt",
      title: "Summary",
      type: "text",
      rows: 3,
      group: "content",
      description: "One or two sentences on what the article answers. Shown under the title, on the blog page and in search results.",
      validation: (rule) => [rule.required(), rule.min(50).warning("Under 50 characters rarely says enough."), rule.max(220).warning("Keep it under about 200 characters.")],
    }),
    defineField({
      name: "keyTakeaways",
      title: "Key takeaways",
      type: "array",
      group: "content",
      description: "Up to five short, factual points the article supports. Shown in a box above the body; answer engines quote these.",
      of: [defineArrayMember({ type: "string", validation: (rule) => rule.max(200) })],
      validation: (rule) => rule.max(5),
    }),
    imageField("mainImage", "Cover picture", { caption: true, group: "content", description: "16:9, at least 1600 × 900. Also the sharing image unless SEO sets another." }),
    defineField({ name: "body", title: "Body", type: "richText", group: "content", validation: (rule) => rule.required() }),
    defineField({ name: "author", title: "Author", type: "reference", to: [{ type: "author" }], group: "details", description: "A real person at Hirvello. Without one, the article is credited to Hirvello." }),
    defineField({ name: "categories", title: "Categories", type: "array", group: "details", of: [defineArrayMember({ type: "reference", to: [{ type: "category" }] })], validation: (rule) => rule.unique().max(3) }),
    defineField({
      name: "publishedAt",
      title: "Publication date",
      type: "datetime",
      group: "details",
      description: "The article appears on the site once it's published here and this time has come, so a future date schedules it.",
      initialValue: () => new Date().toISOString(),
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "updatedAt",
      title: "Last meaningful update",
      type: "datetime",
      group: "details",
      description: "Set when the substance changes (not for a typo). Shown as \"Updated\" and given to search engines.",
      validation: (rule) =>
        rule.custom((updatedAt: string | undefined, context) => {
          const published = (context.document as { publishedAt?: string } | undefined)?.publishedAt;
          return updatedAt && published && updatedAt < published ? "An update can't come before the publication date." : true;
        }),
    }),
    { ...httpsUrlList("sources", "Sources", "Where the article's figures and claims come from. Listed at the end of the article and given to search engines."), group: "details" },
    defineField({
      name: "reviewedAt",
      title: "Last reviewed",
      type: "date",
      group: "details",
      description: "When someone last confirmed the article is still accurate. Shown as \"Reviewed\"; the AEO Manager lists articles unreviewed for a year.",
      validation: (rule) => rule.custom((date: string | undefined) => (date && date > new Date().toISOString().slice(0, 10) ? "A review can't be in the future." : true)),
    }),
    defineField({
      name: "reviewedBy",
      title: "Checked by",
      type: "reference",
      to: [{ type: "author" }],
      group: "details",
      description: "The person who reviewed it. Shown next to the date.",
    }),
    defineField({
      name: "related",
      title: "Read next",
      type: "array",
      group: "details",
      description: "Up to three related articles, linked at the end (internal links help readers and search engines).",
      of: [defineArrayMember({ type: "reference", to: [{ type: "post" }], options: { filter: ({ document }) => ({ filter: "_id != $id && !(_id in path('drafts.**'))", params: { id: (document._id ?? "").replace(/^drafts\./, "") } }) } })],
      validation: (rule) => rule.unique().max(3),
    }),
    faqsField("details"),
    defineField({ name: "seo", title: "SEO and sharing", type: "seo", group: "seo" }),
    defineField({ name: "review", title: "Review", type: "review", group: "publishing" }),
  ],
  orderings: [{ title: "Publication date, newest first", name: "publishedAtDesc", by: [{ field: "publishedAt", direction: "desc" }] }],
  preview: {
    select: { title: "title", date: "publishedAt", author: "author.name", media: "mainImage" },
    prepare: ({ title, date, author, media }) => ({
      title: title || "Untitled article",
      subtitle: [author, date ? new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "No date"].filter(Boolean).join(" · "),
      media,
    }),
  },
});

export const author = defineType({
  name: "author",
  title: "Author",
  type: "document",
  icon: UserIcon,
  fields: [
    lineField("name", "Name", 60),
    lineField("role", "Role", 80, { required: false, description: "Their role at Hirvello, e.g. Co-founder." }),
    lineField("bio", "Short bio", 300, { rows: 3, required: false, description: "Factual: what they do and know. Shown under their articles." }),
    imageField("image", "Photo"),
    httpsUrlList("links", "Profiles", "Their own public profiles (LinkedIn, personal site)."),
  ],
  preview: { select: { title: "name", subtitle: "role", media: "image" } },
});

export const category = defineType({
  name: "category",
  title: "Category",
  type: "document",
  icon: TagIcon,
  fields: [
    lineField("title", "Name", 40),
    defineField({ name: "slug", title: "Address", type: "slug", options: { source: "title", maxLength: 60 }, validation: (rule) => rule.required() }),
    lineField("description", "Description", 200, { rows: 2, required: false }),
  ],
});

export const faq = defineType({
  name: "faq",
  title: "Question and answer",
  type: "document",
  icon: HelpCircleIcon,
  fields: [
    defineField({
      name: "question",
      title: "Question",
      type: "string",
      description: "Asked the way a person would ask it.",
      validation: (rule) => [
        rule.required(),
        rule.max(160),
        rule.custom((question: string | undefined) => (!question || question.trim().endsWith("?") ? true : "A question usually ends with a question mark.")).warning(),
      ],
    }),
    defineField({
      name: "answer",
      title: "Answer",
      type: "text",
      rows: 5,
      description: "Lead with the direct answer in the first sentence, then the detail. Only what's true of Hirvello today: no promises, rankings or claims about others. A blank line starts a new paragraph.",
      validation: (rule) => [rule.required(), rule.min(20).warning("Too short to answer anything."), rule.max(1500).error("Too long for an answer: write an article and link it."), rule.max(600).warning("Answers people (and answer engines) can quote are usually under 600 characters.")],
    }),
    defineField({
      name: "shortAnswer",
      title: "Short answer",
      type: "string",
      description: "The answer in one plain sentence, shown first on the page and the part AI assistants and search engines are likeliest to quote. Leave empty if the answer's first sentence already does this.",
      validation: (rule) => [rule.max(200), rule.min(20).warning("Too short to answer anything.")],
    }),
    httpsUrlList("sources", "Sources", "Where a figure or a claim in the answer comes from. Kept for the team; not shown on the page."),
    defineField({
      name: "reviewedAt",
      title: "Last checked",
      type: "date",
      description: "When someone last confirmed the answer is still true. Answers unchecked for six months appear under Needs checking.",
      initialValue: () => new Date().toISOString().slice(0, 10),
    }),
    defineField({
      name: "reviewedBy",
      title: "Checked by",
      type: "reference",
      to: [{ type: "author" }],
      
      description: "Who confirmed it. Kept for the team.",
    }),
    defineField({ name: "review", title: "Review", type: "review" }),
  ],
  preview: { select: { title: "question", subtitle: "answer" } },
});

/** A term and what it means at Hirvello: product definitions and plain-language explanations, for people and answer engines. */
export const definition = defineType({
  name: "definition",
  title: "Definition",
  type: "document",
  icon: BookIcon,
  fields: [
    lineField("term", "Term", 60, { description: "The word or phrase, as people search for it, e.g. Skills-based hiring." }),
    defineField({
      name: "shortDefinition",
      title: "Short definition",
      type: "string",
      description: "One plain sentence that says what it is. Shown first and the part answer engines are likeliest to quote.",
      validation: (rule) => [rule.required(), rule.min(20).warning("Too short to define anything."), rule.max(200), rule.custom((value: string | undefined) => (statesAPrice(value) ? PRICE_MESSAGE : true))],
    }),
    defineField({
      name: "definition",
      title: "More detail",
      type: "text",
      rows: 4,
      description: "Optional: how it works or why it matters. Only what's true today; no promises or invented figures.",
      validation: (rule) => [rule.max(800), rule.custom((value: string | undefined) => (statesAPrice(value) ? PRICE_MESSAGE : true))],
    }),
    httpsUrlList("sources", "Sources", "Where a figure or a claim comes from. Given to search engines with the definition."),
    defineField({
      name: "reviewedAt",
      title: "Last checked",
      type: "date",
      description: "When someone last confirmed the definition is still accurate.",
      initialValue: () => new Date().toISOString().slice(0, 10),
    }),
    defineField({ name: "review", title: "Review", type: "review" }),
  ],
  preview: { select: { title: "term", subtitle: "shortDefinition" } },
});
