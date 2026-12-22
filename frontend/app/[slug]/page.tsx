import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";

import { JsonLd } from "@/components/cms/JsonLd";
import { Sections } from "@/components/cms/sections/Sections";
import { SitePage } from "@/components/site/SitePage";
import { siteUrl } from "@/lib/cms/config";
import { getLandingPage, getLandingSlugs, getRedirect, getSiteSettings } from "@/lib/cms/content";
import { webPageJsonLd } from "@/lib/cms/json-ld";
import { buildMetadata, canonicalUrl } from "@/lib/cms/metadata";
import { lines } from "@/lib/cms/shape";

/*
 * A landing page from the Marketing Studio (hirvello.com/<address>): page builder sections, top to bottom, the first
 * one's headline the page's h1. Only addresses no other page has reach this route (Next.js matches its own pages and
 * redirects first, and the Studio refuses reserved addresses). No published page at the address: the Studio's redirect
 * for it, if there is one, else the usual 404.
 */

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  return (await getLandingSlugs()).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [page, settings] = await Promise.all([getLandingPage(slug), getSiteSettings()]);
  if (!page) return {};
  const firstTitle = page.sections?.find((section) => !section.hidden && section.title)?.title;
  return buildMetadata({
    path: `/${slug}`,
    fallback: { title: page.title?.trim() || (firstTitle ? lines(firstTitle).join(" ") : "Hirvello"), description: page.seo?.description ?? "" },
    seo: page.seo,
    settings,
  });
}

export default async function LandingPage({ params }: Props) {
  const { slug } = await params;
  const page = await getLandingPage(slug);
  if (!page) {
    // An old address the Studio redirects (a landing page that moved), else the usual 404.
    const moved = await getRedirect(`/${slug}`);
    if (moved) (moved.permanent ? permanentRedirect : redirect)(moved.href);
    notFound();
  }
  const base = siteUrl();
  const heading = page.sections?.find((section) => !section.hidden && section.title)?.title;
  const name = page.seo?.title?.trim() || page.title?.trim() || (heading ? lines(heading).join(" ") : "Hirvello");
  return (
    <SitePage previewPath={`/${slug}`}>
      <Sections sections={page.sections} document={{ id: page._id, type: "landingPage", field: "sections" }} h1First />
      <JsonLd
        data={webPageJsonLd({ type: page.seo?.pageType, name, description: page.seo?.description?.trim(), url: canonicalUrl(`/${slug}`, page.seo?.canonicalUrl, base), base })}
      />
    </SitePage>
  );
}
