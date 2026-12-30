import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { sans, serif } from "./fonts";
import "./globals.css";
import { INDEXABLE, THEMED_VIEWPORT } from "@/lib/site";
// Lets services/api.ts send the signed-in user's access token when rendering on the server.
import "@/lib/supabase-server";
import { siteUrl } from "@/lib/cms/config";
import { SITE_DESCRIPTION as DESCRIPTION } from "@/lib/cms/metadata";
import { THEME_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = {
  // Makes every relative URL in metadata (canonical, Open Graph images) absolute, on the site's own address.
  metadataBase: new URL(siteUrl()),
  title: { default: "Hirvello", template: "%s · Hirvello" },
  description: DESCRIPTION,
  applicationName: "Hirvello",
  openGraph: { type: "website", siteName: "Hirvello", title: "Hirvello", description: DESCRIPTION, url: "/" },
  twitter: { card: "summary_large_image", title: "Hirvello", description: DESCRIPTION },
  robots: INDEXABLE ? undefined : { index: false, follow: false },
};

export const viewport: Viewport = THEMED_VIEWPORT;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    // The theme script adds data-theme before React hydrates (light is the default without it), so the attribute is
    // expected to differ from the server's HTML.
    <html lang="en" className={`${sans.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
