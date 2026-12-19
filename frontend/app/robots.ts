import type { MetadataRoute } from "next";

import { INDEXABLE, SITE_URL } from "@/lib/site";

// Production invites search engines to the public website and keeps them out of the signed-in areas. Previews and
// staging (lib/site.ts INDEXABLE) ask them to stay out altogether, so a test deployment never shows up in results.
export default function robots(): MetadataRoute.Robots {
  if (!INDEXABLE) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/recruiter", "/candidate", "/hire", "/auth", "/demo", "/welcome", "/onboarding"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
