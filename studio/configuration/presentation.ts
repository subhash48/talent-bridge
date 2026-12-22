import { defineDocuments, defineLocations, type PresentationPluginOptions } from "sanity/presentation";

import { previewOrigin } from "./env";

/*
 * Preview: the website itself, with drafts, beside the editor. The website switches to drafts only after its
 * /api/draft-mode/enable route has checked the one-hour secret this tool creates (sharing previews by link is off).
 * mainDocuments opens the right document for the page on screen; locations lists where a document appears.
 */

const PAGE_ROUTES = [
  { route: "/", id: "homePage", title: "Home page" },
  { route: "/for-recruiters", id: "recruitersPage", title: "For recruiters" },
  { route: "/for-candidates", id: "candidatesPage", title: "For candidates" },
  { route: "/for-small-businesses", id: "smallBusinessPage", title: "For small businesses" },
  { route: "/pricing", id: "pricingPage", title: "Pricing" },
];

export const presentationOptions: PresentationPluginOptions = {
  title: "Preview",
  previewUrl: { origin: previewOrigin, preview: "/", previewMode: { enable: "/api/draft-mode/enable", shareAccess: false } },
  allowOrigins: [previewOrigin],
  resolve: {
    mainDocuments: defineDocuments([
      ...PAGE_ROUTES.map(({ route, id }) => ({ route, filter: `_id == "${id}"` })),
      { route: "/blog/:slug", filter: `_type == "post" && slug.current == $slug` },
      { route: "/:slug", filter: `_type == "landingPage" && slug.current == $slug` },
    ]),
    locations: {
      ...Object.fromEntries(PAGE_ROUTES.map(({ route, id, title }) => [id, defineLocations({ locations: [{ title, href: route }] })])),
      // The Home page's Product and Who it's for sections appear on Business HQ.
      homePage: defineLocations({ locations: [{ title: "Home page", href: "/" }, { title: "Business HQ", href: "/business" }] }),
      post: defineLocations({
        select: { title: "title", slug: "slug.current" },
        resolve: (doc) => ({
          locations: [
            ...(doc?.slug ? [{ title: doc.title || "Untitled article", href: `/blog/${doc.slug}` }] : []),
            { title: "Blog", href: "/blog" },
          ],
        }),
      }),
      landingPage: defineLocations({
        select: { title: "title", slug: "slug.current" },
        resolve: (doc) => ({ locations: doc?.slug ? [{ title: doc.title || "Landing page", href: `/${doc.slug}` }] : [] }),
      }),
      faq: defineLocations({ message: "Shown at the foot of each page or article it's added to." }),
      siteSettings: defineLocations({ message: "Used by every page without its own SEO." }),
    },
  },
};
