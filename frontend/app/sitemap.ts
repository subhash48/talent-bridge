import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

// The public website's pages. The portals, sign-in and the demo are left out; each job's own page is reached from
// the board.
const PAGES: { path: string; priority: number }[] = [
  { path: "/", priority: 1 },
  { path: "/business", priority: 0.9 },
  { path: "/jobs", priority: 0.9 },
  { path: "/product", priority: 0.7 },
  { path: "/pricing", priority: 0.7 },
  { path: "/for-candidates", priority: 0.6 },
  { path: "/for-recruiters", priority: 0.6 },
  { path: "/for-small-businesses", priority: 0.6 },
  { path: "/gigs", priority: 0.5 },
  { path: "/about", priority: 0.5 },
  { path: "/about/careers", priority: 0.4 },
  { path: "/contact", priority: 0.4 },
  { path: "/privacy", priority: 0.2 },
  { path: "/terms", priority: 0.2 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map(({ path, priority }) => ({ url: `${SITE_URL}${path === "/" ? "" : path}`, priority }));
}
