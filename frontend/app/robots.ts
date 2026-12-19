import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/cms/config";
import { robotsRules } from "@/lib/cms/sitemap";

/** /robots.txt: the public website is open to crawlers; the portals, sign-in, the API and preview deployments aren't. */
export default function robots(): MetadataRoute.Robots {
  return robotsRules(siteUrl(), process.env.VERCEL_ENV);
}
