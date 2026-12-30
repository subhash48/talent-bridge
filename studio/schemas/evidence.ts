import { HighlightIcon } from "@sanity/icons/Highlight";
import { defineArrayMember, defineField, defineType, type Path, type StringRule } from "sanity";

import { lineField } from "./fields";

/*
 * The evidence demo: one fictional application, read by a keyword filter and by Hirvello (the website's
 * components/site/evidence and lib/evidence-demo.ts). The website runs the keyword filter on the résumé itself, so an
 * editor writes the job, the résumé and what Hirvello says about each requirement, never which words a filter "finds".
 * The statuses are the product's own five, and a note can't read like a score: Hirvello never scores anyone.
 */

export const EVIDENCE_STATUSES = [
  { title: "Shown", value: "evidenced" },
  { title: "Partly shown", value: "partially_evidenced" },
  { title: "Related experience", value: "related" },
  { title: "Worth clarifying", value: "needs_verification" },
  { title: "Not shown", value: "not_evidenced" },
];

const SCORE = /\bscor(e|es|ed|ing)\b|\brank(s|ed|ing)?\b|\brat(ed|ing|ings)\b|\d+\s*%\s*(match|fit)|\b\d+\s*(\/|out of)\s*\d+\b|\bstars?\b/i;

/** Whether a note reads like a score, a rank or a rating (refused: the product has none). */
export function soundsLikeScore(value: string | undefined): boolean {
  return Boolean(value && SCORE.test(value));
}

/** The value at a path inside a document: the demo a requirement belongs to, found from the requirement's path. */
function valueAt(document: unknown, path: Path): unknown {
  let value: unknown = document;
  for (const segment of path) {
    if (value == null) return undefined;
    if (typeof segment === "object" && segment && "_key" in segment) value = (value as { _key?: string }[]).find?.((item) => item?._key === segment._key);
    else value = (value as Record<string | number, unknown>)[segment as string | number];
  }
  return value;
}

type Demo = { resume?: { lines?: string[] }[] };

/** Whether a passage is one of the résumé's lines (spacing aside). */
export function inResume(demo: Demo | undefined, quote: string): boolean {
  const normal = (value: string) => value.replace(/\s+/g, " ").trim();
  return (demo?.resume ?? []).some((section) => (section?.lines ?? []).some((line) => typeof line === "string" && normal(line) === normal(quote)));
}

const requirement = defineArrayMember({
  type: "object",
  name: "evidenceRequirement",
  title: "Requirement",
  fields: [
    lineField("label", "Requirement", 50, { description: "As the job states it: “Design systems”." }),
    defineField({
      name: "importance",
      title: "Importance",
      type: "string",
      initialValue: "required",
      options: { list: [{ title: "Required", value: "required" }, { title: "Preferred", value: "preferred" }], layout: "radio", direction: "horizontal" },
    }),
    lineField("keyword", "Words a keyword filter searches for (optional)", 50, {
      required: false,
      description: "Leave empty to search for the requirement itself. The website searches the résumé for these exact words.",
    }),
    defineField({
      name: "status",
      title: "What Hirvello shows",
      type: "string",
      description: "The product's own words for each requirement. There is no score.",
      options: { list: EVIDENCE_STATUSES, layout: "radio" },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "note",
      title: "What it says",
      type: "string",
      description: "One line, as the product would put it: “Led work using it.”, “Listed as a skill, but not described in use.”",
      validation: (rule: StringRule) => [
        rule.required().max(220),
        rule.custom((value: string | undefined) => (soundsLikeScore(value) ? "Hirvello never scores, ranks or rates anyone: say what the résumé shows instead." : true)),
      ],
    }),
    defineField({
      name: "quote",
      title: "The passage that shows it (optional)",
      type: "string",
      description: "Copy one line of the résumé below exactly. It's highlighted and numbered back to this requirement.",
      validation: (rule: StringRule) =>
        rule.custom((value: string | undefined, context) => {
          if (!value) return true;
          const demo = valueAt(context.document, (context.path ?? []).slice(0, -3)) as Demo | undefined;
          return inResume(demo, value) ? true : "This isn't one of the résumé's lines: copy it from the résumé exactly.";
        }),
    }),
    defineField({
      name: "match",
      title: "Words in the passage to highlight (optional)",
      type: "string",
      description: "The words that count, such as “UX research” for User research.",
      validation: (rule: StringRule) =>
        rule.custom((value: string | undefined, context) => {
          const quote = (context.parent as { quote?: string } | undefined)?.quote;
          if (!value) return true;
          if (!quote) return "Add the passage first.";
          return quote.toLowerCase().includes(value.toLowerCase().trim()) ? true : "These words aren't in the passage.";
        }),
    }),
  ],
  preview: {
    select: { label: "label", status: "status" },
    prepare: ({ label, status }) => ({ title: label || "Requirement", subtitle: EVIDENCE_STATUSES.find((item) => item.value === status)?.title ?? "No status yet" }),
  },
});

/** The demo's own fields: its words, then the sample (job, résumé, requirements). */
export const evidenceFields = [
  lineField("eyebrow", "Label", 40, { required: false }),
  defineField({ name: "title", title: "Headline", type: "text", rows: 2, description: "Press Enter where the line should break.", validation: (rule) => rule.max(90) }),
  defineField({
    name: "accent",
    title: "Words in blue italics (optional)",
    type: "string",
    validation: (rule: StringRule) =>
      rule.custom((value: string | undefined, context) => (!value || (context.parent as { title?: string } | undefined)?.title?.includes(value) ? true : "These words aren't in the headline.")),
  }),
  lineField("intro", "Intro", 240, { rows: 3, required: false }),
  lineField("role", "The job", 60, { required: false, description: "A fictional role, such as “Product Designer”." }),
  lineField("applicant", "The applicant", 40, { required: false, description: "Never a real person: “Applicant A”." }),
  defineField({
    name: "resume",
    title: "The résumé",
    type: "array",
    description: "One to four parts (Experience, Projects, Skills…), each a few lines. A fictional person, never a real one.",
    of: [
      defineArrayMember({
        type: "object",
        name: "resumePart",
        fields: [
          lineField("heading", "Heading", 40),
          defineField({ name: "lines", title: "Lines", type: "array", of: [defineArrayMember({ type: "string", validation: (rule) => rule.max(200) })], validation: (rule) => rule.min(1).max(8) }),
        ],
        preview: { select: { title: "heading", lines: "lines" }, prepare: ({ title, lines }) => ({ title: title || "Part", subtitle: `${lines?.length ?? 0} lines` }) },
      }),
    ],
    validation: (rule) => rule.max(4),
  }),
  defineField({
    name: "requirements",
    title: "The job's requirements",
    type: "array",
    description: "Two to six. Leave the sample empty to keep the built-in one, which was checked against Hirvello's evidence engine.",
    of: [requirement],
    validation: (rule) => rule.max(6).custom((items: unknown[] | undefined) => (!items?.length || items.length >= 2 ? true : "Add at least two requirements, or none to keep the built-in sample.")),
  }),
];

/** The demo on a page of its own (the home page, For recruiters): its fields, and on For recruiters a switch to hide it. */
export const evidenceDemo = defineType({
  name: "evidenceDemo",
  title: "Evidence demo",
  type: "object",
  icon: HighlightIcon,
  options: { collapsible: true, collapsed: true },
  fields: [
    defineField({
      name: "hidden",
      title: "Hide the evidence demo on this page",
      type: "boolean",
      initialValue: false,
      // The home page hides and orders it in its Page layout instead.
      hidden: ({ document }) => document?._type === "homePage",
    }),
    ...evidenceFields,
  ],
});
