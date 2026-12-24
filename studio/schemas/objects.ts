import { DocumentIcon } from "@sanity/icons/Document";
import { LinkIcon } from "@sanity/icons/Link";
import { defineArrayMember, defineField, defineType } from "sanity";

import { SeoInput } from "../components/SeoInput";
import { imageField } from "./fields";

/*
 * The objects documents share: SEO (with a search and sharing preview), the review record the publishing workflow
 * keeps, and the article body (Portable Text: stored as data and rendered by the website as React, never as HTML).
 */

export const seo = defineType({
  name: "seo",
  title: "SEO and sharing",
  type: "object",
  components: { input: SeoInput },
  options: { collapsible: true, collapsed: false },
  fields: [
    defineField({
      name: "title",
      title: "Search title",
      type: "string",
      description: "The whole title in search results and browser tabs. Leave empty to use the page's own. About 60 characters.",
      validation: (rule) => rule.max(70).warning("Search results cut titles off after about 60 characters."),
    }),
    defineField({
      name: "description",
      title: "Search description",
      type: "text",
      rows: 3,
      description: "One or two plain sentences on what the page answers. About 155 characters. No keyword lists.",
      validation: (rule) => [
        rule.max(300).error("Too long to be a description."),
        rule.max(160).warning("Search results cut descriptions off after about 160 characters."),
        rule.min(50).warning("Under 50 characters rarely says enough."),
      ],
    }),
    imageField("socialImage", "Sharing image", { description: "Shown when the page is shared (LinkedIn, X, Slack). 1200 × 630 works best." }),
    defineField({
      name: "socialTitle",
      title: "Sharing title",
      type: "string",
      description: "The headline on the card when the page is shared, if it should differ from the search title.",
      validation: (rule) => rule.max(90).warning("Cards cut titles off after about 70 to 90 characters."),
    }),
    defineField({
      name: "socialDescription",
      title: "Sharing description",
      type: "text",
      rows: 2,
      description: "The line under it, if it should differ from the search description.",
      validation: (rule) => rule.max(200).warning("Keep it under about 200 characters."),
    }),
    defineField({
      name: "pageType",
      title: "What kind of page this is (structured data)",
      type: "string",
      description: "Tells search engines what the page is, in its structured data. Most pages are a web page.",
      initialValue: "WebPage",
      options: {
        list: [
          { title: "Web page", value: "WebPage" },
          { title: "About page", value: "AboutPage" },
          { title: "Contact page", value: "ContactPage" },
          { title: "Collection (a list of things)", value: "CollectionPage" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
    defineField({
      name: "canonicalUrl",
      title: "Canonical URL",
      type: "url",
      description: "Only for a page that repeats one published elsewhere: the original's address. Leave empty otherwise.",
      validation: (rule) => rule.uri({ scheme: ["https"] }).error("Use a full https:// address."),
    }),
    defineField({
      name: "noIndex",
      title: "Hide from search engines",
      type: "boolean",
      description: "Keeps the page out of search results and the sitemap. The page itself stays public.",
      initialValue: false,
    }),
  ],
});

export const review = defineType({
  name: "review",
  title: "Review",
  type: "object",
  readOnly: true,
  description: "Kept by the Ask for review, Approve and Request changes buttons.",
  fields: [
    defineField({
      name: "status",
      type: "string",
      options: { list: [{ title: "Waiting for review", value: "inReview" }, { title: "Approved", value: "approved" }, { title: "Changes requested", value: "changesRequested" }] },
    }),
    defineField({ name: "requestedByName", title: "Asked by", type: "string" }),
    defineField({ name: "requestedAt", title: "Asked at", type: "datetime" }),
    defineField({ name: "decidedByName", title: "Decided by", type: "string" }),
    defineField({ name: "decidedAt", title: "Decided at", type: "datetime" }),
    defineField({ name: "requestedBy", type: "string", hidden: true }),
    defineField({ name: "decidedBy", type: "string", hidden: true }),
    defineField({ name: "approvedHash", type: "string", hidden: true }),
    defineField({ name: "publishedRev", type: "string", hidden: true }),
  ],
});

export const richText = defineType({
  name: "richText",
  title: "Body",
  type: "array",
  of: [
    defineArrayMember({
      type: "block",
      styles: [
        { title: "Paragraph", value: "normal" },
        { title: "Heading", value: "h2" },
        { title: "Subheading", value: "h3" },
        { title: "Small heading", value: "h4" },
        { title: "Quote", value: "blockquote" },
      ],
      lists: [
        { title: "Bullets", value: "bullet" },
        { title: "Numbers", value: "number" },
      ],
      marks: {
        decorators: [
          { title: "Bold", value: "strong" },
          { title: "Italic", value: "em" },
          { title: "Code", value: "code" },
        ],
        annotations: [
          defineArrayMember({
            name: "link",
            title: "Link",
            type: "object",
            icon: LinkIcon,
            fields: [
              defineField({
                name: "href",
                title: "Address",
                type: "url",
                description: "https://…, mailto:… or a path on this site such as /for-recruiters.",
                validation: (rule) => [
                  rule.required(),
                  rule.uri({ scheme: ["https", "mailto"], allowRelative: true }).error("Use https://, mailto: or a path starting with /."),
                  rule.custom((href: string | undefined) => (href && /^\/[/\\]/.test(href) ? "A path starts with a single /." : true)),
                ],
              }),
            ],
          }),
          defineArrayMember({
            name: "internalLink",
            title: "Link to a page or article",
            type: "object",
            icon: DocumentIcon,
            fields: [
              defineField({
                name: "reference",
                type: "reference",
                to: [{ type: "post" }, { type: "homePage" }, { type: "recruitersPage" }, { type: "candidatesPage" }, { type: "smallBusinessPage" }],
                validation: (rule) => rule.required(),
              }),
            ],
          }),
        ],
      },
    }),
    defineArrayMember({ ...imageField("figure", "Picture", { caption: true }) }),
  ],
});
