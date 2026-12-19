import type { Viewport } from "next";

import { THEME_COLORS } from "@/lib/theme";

/**
 * Where the website lives, for canonical links, the sitemap and social cards. Set NEXT_PUBLIC_SITE_URL where the
 * site is built (a preview or staging deploy sets its own); it defaults to the production address.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.hirvello.com").replace(/\/+$/, "");

/**
 * Only the production deployment asks search engines in. Vercel sets VERCEL_ENV ("production", "preview",
 * "development"); a build elsewhere is treated as production unless HIRVELLO_NOINDEX=true.
 */
export const INDEXABLE = process.env.VERCEL_ENV ? process.env.VERCEL_ENV === "production" : process.env.HIRVELLO_NOINDEX !== "true";

/** The browser toolbar's colour, following the device's light or dark setting. Every layout uses it. */
export const THEMED_VIEWPORT: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
  colorScheme: "light dark",
};
