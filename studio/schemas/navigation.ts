import { MenuIcon } from "@sanity/icons/Menu";
import { defineArrayMember, defineField, defineType } from "sanity";

import { lineField } from "./fields";

/*
 * The header's links and the footer's columns, each link an approved destination (a page of the website, a landing
 * page or an article: the ctaLink type). My Hirvello, the logo, the theme switch and the social profiles stay in code.
 * It changes every page at once, so publishing it goes through review with the pages previewed.
 */

export const navigation = defineType({
  name: "navigation",
  title: "Navigation and footer",
  type: "document",
  icon: MenuIcon,
  groups: [
    { name: "header", title: "Header", default: true },
    { name: "footer", title: "Footer" },
    { name: "publishing", title: "Publishing" },
  ],
  fields: [
    defineField({
      name: "headerLinks",
      title: "Header links",
      type: "array",
      group: "header",
      description: "Between the logo and My Hirvello, in this order. On a phone they fold into the menu. Signed in, the three audience pages lead to their sign-in.",
      of: [defineArrayMember({ type: "ctaLink" })],
      validation: (rule) => rule.min(2).max(7).warning("More than seven links won't fit beside the logo on a laptop."),
    }),
    lineField("footerTagline", "Line under the logo", 90, { group: "footer", required: false }),
    defineField({
      name: "footerColumns",
      title: "Footer columns",
      type: "array",
      group: "footer",
      of: [
        defineArrayMember({
          type: "object",
          name: "footerColumn",
          fields: [
            lineField("title", "Heading", 24),
            defineField({ name: "links", title: "Links", type: "array", of: [defineArrayMember({ type: "ctaLink" })], validation: (rule) => rule.required().min(1).max(8) }),
          ],
          preview: { select: { title: "title", count: "links.length" }, prepare: ({ title, count }) => ({ title, subtitle: `${count ?? 0} links` }) },
        }),
      ],
      validation: (rule) => rule.min(1).max(4),
    }),
    defineField({ name: "review", title: "Review", type: "review", group: "publishing" }),
  ],
  preview: { prepare: () => ({ title: "Navigation and footer", subtitle: "Header links and footer columns" }) },
});
