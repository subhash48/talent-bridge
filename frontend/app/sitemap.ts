import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/cms/config";
import { getSitemapContent } from "@/lib/cms/content";
import { sitemapEntries } from "@/lib/cms/sitemap";

/**
 * /sitemap.xml: the public website's pages and every published article. Pages an editor marked "hide from search
 * engines" are left out, and so is the blog while it has no articles. Portals, sign-in and the API never appear.
 * Cached with the rest of the CMS content, so a publish updates it too.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return sitemapEntries(await getSitemapContent(), siteUrl());
}
