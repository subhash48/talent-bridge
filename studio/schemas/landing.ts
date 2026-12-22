import { RocketIcon } from "@sanity/icons/Rocket";
import { defineField, defineType } from "sanity";

import { API_VERSION } from "../configuration/env";
import { slugify, slugProblem } from "../configuration/slugs";
import { lineField } from "./fields";
import { sectionsField } from "./sections";

/*
 * A landing page: a page of the website built entirely from page builder sections, at hirvello.com/<address>. For
 * campaigns, events and topics the fixed pages don't cover. Its first section's headline is the page's one h1, so it
 * should be a hero.
 */

export const landingPage = defineType({
  name: "landingPage",
  title: "Landing page",
  type: "document",
  icon: RocketIcon,
  groups: [
    { name: "content", title: "Content", default: true },
    { name: "seo", title: "SEO" },
    { name: "publishing", title: "Publishing" },
  ],
  fields: [
    lineField("title", "Page name", 80, { group: "content", description: "For the team, the browser tab and search results when SEO has no title of its own." }),
    defineField({
      name: "slug",
      title: "Address",
      type: "slug",
      group: "content",
      description: "hirvello.com/<this>. Lowercase words and hyphens. Changing it once published breaks links: add a redirect from the old one.",
      options: { source: "title", maxLength: 60, slugify },
      validation: (rule) =>
        rule.required().custom(async (slug: { current?: string } | undefined, context) => {
          const problem = slugProblem(slug?.current);
          if (problem) return problem;
          const id = (context.document?._id ?? "").replace(/^drafts\./, "");
          const taken = await context
            .getClient({ apiVersion: API_VERSION })
            .fetch<number>(`count(*[_type == "landingPage" && slug.current == $slug && !(_id in [$id, "drafts." + $id])])`, { slug: slug?.current, id });
          return taken ? "Another landing page has this address." : true;
        }),
    }),
    {
      ...sectionsField("sections", "Sections", { group: "content", description: "The page, top to bottom. Start with a hero: its headline is the page's main heading (h1)." }),
      validation: (rule) =>
        rule
          .required()
          .min(1)
          .max(30)
          .custom((sections: { _type?: string; hidden?: boolean; title?: string }[] | undefined) => {
            const first = sections?.find((section) => !section.hidden);
            if (!first) return "Add at least one section that isn't hidden.";
            return first._type === "heroSection" && first.title?.trim() ? true : "Start with a hero that has a headline: it's the page's main heading for readers and search engines.";
          }),
    },
    defineField({ name: "seo", title: "SEO and sharing", type: "seo", group: "seo" }),
    defineField({ name: "review", title: "Review", type: "review", group: "publishing" }),
  ],
  preview: {
    select: { title: "title", slug: "slug.current" },
    prepare: ({ title, slug }) => ({ title: title || "Untitled landing page", subtitle: slug ? `/${slug}` : "No address yet" }),
  },
});
