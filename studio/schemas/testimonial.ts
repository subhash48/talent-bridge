import { CommentIcon } from "@sanity/icons/Comment";
import { defineField, defineType } from "sanity";

import { imageField, lineField } from "./fields";

/*
 * A testimonial: a real person's words about Hirvello, quoted exactly, with their permission on record. The website
 * shows only testimonials whose consent is recorded, and never turns them into ratings or review stars.
 */

export const testimonial = defineType({
  name: "testimonial",
  title: "Testimonial",
  type: "document",
  icon: CommentIcon,
  fieldsets: [{ name: "consent", title: "Permission", description: "Needed before this can be published." }],
  fields: [
    lineField("quote", "Quote", 400, {
      rows: 4,
      description: "Their exact words, from an email, a call note or a review they wrote. Shorten with … but never reword, combine or invent.",
    }),
    lineField("name", "Name", 60, { description: "A real person who agreed to be named. No made-up or composite customers." }),
    lineField("role", "Role", 80, { required: false }),
    lineField("company", "Company", 80, { required: false }),
    imageField("image", "Photo", { description: "Only a photo they sent or agreed to." }),
    defineField({
      name: "consent",
      title: "They agreed to be quoted on the website",
      type: "boolean",
      fieldset: "consent",
      initialValue: false,
      validation: (rule) => rule.custom((value: boolean | undefined) => (value === true ? true : "Record their permission first: the website never shows a testimonial without it.")),
    }),
    defineField({
      name: "consentRecord",
      title: "How they agreed",
      type: "string",
      fieldset: "consent",
      description: "Where the permission is kept, e.g. “Email to Jordan, 3 March 2027”.",
      validation: (rule) => rule.custom((value: string | undefined, context) => ((context.document as { consent?: boolean } | undefined)?.consent && !value?.trim() ? "Say where their permission is recorded." : true)),
    }),
    defineField({
      name: "consentDate",
      title: "When they agreed",
      type: "date",
      fieldset: "consent",
      validation: (rule) => rule.custom((value: string | undefined, context) => ((context.document as { consent?: boolean } | undefined)?.consent && !value ? "Add the date they agreed." : true)),
    }),
    defineField({ name: "review", title: "Review", type: "review" }),
  ],
  preview: {
    select: { title: "name", quote: "quote", consent: "consent", media: "image" },
    prepare: ({ title, quote, consent, media }) => ({ title: title || "Testimonial", subtitle: `${consent ? "" : "No permission yet · "}${quote ?? ""}`, media }),
  },
});
