import { TransferIcon } from "@sanity/icons/Transfer";
import { defineField, defineType } from "sanity";

import { APPROVED_DESTINATIONS } from "../configuration/destinations";
import { API_VERSION } from "../configuration/env";
import { RESERVED_SLUGS } from "../configuration/slugs";

/*
 * A redirect: an old address of a landing page or an article that moved, sent on to where it lives now. Only
 * addresses the Studio publishes can be redirected (/<landing page> and /blog/<article>), and only to an approved
 * destination: the website's own pages, landing pages and articles. The website's other pages and the product can't
 * be redirected from here.
 */

const FROM = /^\/(?:blog\/)?[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** What's wrong with a redirect's old address, or null. */
export function redirectFromProblem(from: string | undefined): string | null {
  if (!from) return "Give the old address, e.g. /spring-hiring or /blog/old-title.";
  if (!FROM.test(from)) return "An old landing page (/address) or article (/blog/address): lowercase words and hyphens.";
  const first = from.split("/")[1];
  if (!from.startsWith("/blog/") && RESERVED_SLUGS.includes(first)) return "That address is one of the website's own pages: it can't be redirected from here.";
  return null;
}

export const redirect = defineType({
  name: "redirect",
  title: "Redirect",
  type: "document",
  icon: TransferIcon,
  fields: [
    defineField({
      name: "from",
      title: "Old address",
      type: "string",
      description: "The address people and search engines still use: /<landing page> or /blog/<article>.",
      validation: (rule) =>
        rule.required().custom(async (from: string | undefined, context) => {
          const problem = redirectFromProblem(from);
          if (problem) return problem;
          const id = (context.document?._id ?? "").replace(/^drafts\./, "");
          const client = context.getClient({ apiVersion: API_VERSION });
          const taken = await client.fetch<number>(`count(*[_type == "redirect" && from == $from && !(_id in [$id, "drafts." + $id])])`, { from, id });
          if (taken) return "Another redirect already starts at this address.";
          const slug = from!.replace(/^\/(blog\/)?/, "");
          const live = await client.fetch<number>(
            from!.startsWith("/blog/") ? `count(*[_type == "post" && slug.current == $slug && !(_id in path("drafts.**"))])` : `count(*[_type == "landingPage" && slug.current == $slug && !(_id in path("drafts.**"))])`,
            { slug },
          );
          return live ? "A published page still lives at this address, so the redirect would never be used." : true;
        }),
    }),
    defineField({
      name: "toKind",
      title: "Send people to",
      type: "string",
      initialValue: "landing",
      options: { list: [{ title: "A landing page", value: "landing" }, { title: "An article", value: "post" }, { title: "A page of the website", value: "page" }], layout: "radio", direction: "horizontal" },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "toLanding",
      title: "Landing page",
      type: "reference",
      to: [{ type: "landingPage" }],
      hidden: ({ document }) => document?.toKind !== "landing",
      validation: (rule) => rule.custom((value, context) => (context.document?.toKind === "landing" && !value ? "Choose the landing page." : true)),
    }),
    defineField({
      name: "toPost",
      title: "Article",
      type: "reference",
      to: [{ type: "post" }],
      hidden: ({ document }) => document?.toKind !== "post",
      validation: (rule) => rule.custom((value, context) => (context.document?.toKind === "post" && !value ? "Choose the article." : true)),
    }),
    defineField({
      name: "toPage",
      title: "Page",
      type: "string",
      options: { list: APPROVED_DESTINATIONS.filter((destination) => destination.value !== "demo").map(({ title, value }) => ({ title, value })) },
      hidden: ({ document }) => document?.toKind !== "page",
      validation: (rule) => rule.custom((value, context) => (context.document?.toKind === "page" && !value ? "Choose the page." : true)),
    }),
    defineField({
      name: "permanent",
      title: "The move is permanent",
      type: "boolean",
      initialValue: true,
      description: "On: search engines move the old address's standing to the new one (308). Off for a temporary move (307).",
    }),
    defineField({ name: "review", title: "Review", type: "review" }),
  ],
  preview: {
    select: { from: "from", landing: "toLanding.slug.current", post: "toPost.slug.current", page: "toPage", permanent: "permanent" },
    prepare: ({ from, landing, post, page, permanent }) => ({
      title: from || "New redirect",
      subtitle: `→ ${landing ? `/${landing}` : post ? `/blog/${post}` : (page ?? "?")}${permanent === false ? " (temporary)" : ""}`,
    }),
  },
});
