import { stegaClean } from "@sanity/client/stega";
import type { Metadata } from "next";

import { siteUrl } from "@/lib/cms/config";
import { hasImage, imageUrl } from "@/lib/cms/image";
import { safeExternalUrl } from "@/lib/external-url";
import type { CmsSeo, SiteSettings } from "@/lib/cms/types";

/*
 * A page's metadata (the Next.js Metadata API), from what the Marketing Studio says about it, falling back to what the
 * page has always said. Pure: tests/cms.test.mjs checks it.
 */

export const SITE_NAME = "Hirvello";

/** What Hirvello is, in a sentence: the description of any page that doesn't have its own. */
export const SITE_DESCRIPTION =
  "Meet Bobby, Hirvello's assistant. For people looking for work: roles from employer career sites and what your résumé says against each one. For businesses: post a job in a sentence and keep every applicant informed.";

/** The shared preview image (app/opengraph-image.tsx), for pages without one of their own. */
export const DEFAULT_SOCIAL_IMAGE = { path: "/opengraph-image", alt: "Hirvello. Hi, I’m Bobby. Job hunting? I’m on it." };

export function absoluteUrl(path: string, base = siteUrl()): string {
  return new URL(path, `${base}/`).href;
}

/** The canonical address: the editor's override when it's a safe https URL, else this page's own address. */
export function canonicalUrl(path: string, override?: string | null, base = siteUrl()): string {
  return safeExternalUrl(override) ?? absoluteUrl(path, base);
}

type BuildOptions = {
  /** The page's path, for its canonical URL ("/for-recruiters"). */
  path: string;
  /** What the page says in code: its title (inside the "· Hirvello" template) and description. */
  fallback: { title?: string; absoluteTitle?: string; description: string };
  seo?: CmsSeo | null;
  settings?: SiteSettings | null;
  /** An article's extra Open Graph fields. */
  article?: { publishedTime?: string; modifiedTime?: string; authors?: string[] };
  base?: string;
};

export function buildMetadata(options: BuildOptions): Metadata {
  // A preview's invisible markers belong in the page, not in its title, description or cards.
  const { path, fallback, seo, settings, article, base = siteUrl() } = stegaClean(options);
  // The Studio's SEO title is the whole title (its preview shows exactly this), so it isn't put in the template.
  const cmsTitle = seo?.title?.trim();
  const title: Metadata["title"] = cmsTitle ? { absolute: cmsTitle } : fallback.absoluteTitle ? { absolute: fallback.absoluteTitle } : fallback.title;
  const shareTitle = cmsTitle ?? fallback.absoluteTitle ?? (fallback.title ? `${fallback.title} · ${SITE_NAME}` : SITE_NAME);
  const description = seo?.description?.trim() || fallback.description || settings?.defaultSeo?.description?.trim() || "";
  const canonical = canonicalUrl(path, seo?.canonicalUrl, base);
  // A shared link's card can say something other than the search result.
  const cardTitle = seo?.socialTitle?.trim() || shareTitle;
  const cardDescription = seo?.socialDescription?.trim() || description;

  const social = [seo?.socialImage, settings?.defaultSeo?.socialImage].find((image) => hasImage(image));
  const image = social
    ? { url: imageUrl(social, 1200, 630) ?? "", width: 1200, height: 630, alt: social.alt?.trim() ?? "" }
    : { url: absoluteUrl(DEFAULT_SOCIAL_IMAGE.path, base), width: 1200, height: 630, alt: DEFAULT_SOCIAL_IMAGE.alt };

  return {
    title,
    description,
    alternates: { canonical },
    ...(seo?.noIndex ? { robots: { index: false, follow: true } } : {}),
    openGraph: {
      type: article ? "article" : "website",
      siteName: SITE_NAME,
      url: canonical,
      title: cardTitle,
      description: cardDescription,
      images: [image],
      ...(article
        ? { publishedTime: article.publishedTime, modifiedTime: article.modifiedTime, authors: article.authors?.filter(Boolean) }
        : {}),
    },
    twitter: { card: "summary_large_image", title: cardTitle, description: cardDescription, images: [image.url] },
  };
}
