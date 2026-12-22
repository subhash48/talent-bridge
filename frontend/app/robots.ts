import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/cms/config";
import { getRobotsSettings } from "@/lib/cms/content";
import { robotsRules } from "@/lib/cms/sitemap";

/**
 * /robots.txt: the public website is open to crawlers; the portals, sign-in, the API and preview deployments aren't.
 * Site settings may add paths and keep AI crawlers out, within the limits lib/cms/sitemap.ts enforces.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  return robotsRules(siteUrl(), process.env.VERCEL_ENV, await getRobotsSettings());
}
