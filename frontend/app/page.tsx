import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { JsonLd } from "@/components/cms/JsonLd";
import { PreviewBar } from "@/components/cms/PreviewBar";
import { FaqSection } from "@/components/site/FaqSection";
import { Audiences } from "@/components/site/home/Audiences";
import { ClosingCta } from "@/components/site/home/ClosingCta";
import { Hero } from "@/components/site/home/Hero";
import { HowItWorks } from "@/components/site/home/HowItWorks";
import { ProductGlimpse } from "@/components/site/home/ProductGlimpse";
import { BUSINESS_EMAIL } from "@/components/site/contact";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SkipLink } from "@/components/site/SitePage";
import { SiteHeader } from "@/components/site/SiteHeader";
import { socialLinks } from "@/components/site/social";
import { homePath } from "@/lib/auth";
import { siteUrl } from "@/lib/cms/config";
import { getHomePage, getSiteSettings } from "@/lib/cms/content";
import { organizationJsonLd, websiteJsonLd } from "@/lib/cms/json-ld";
import { buildMetadata, SITE_DESCRIPTION } from "@/lib/cms/metadata";
import { getSignedInUser } from "@/lib/session";

const TITLE = "Hirvello: talent is everywhere. Find the real ones.";

// The words come from the Marketing Studio's Home page when it has them, else the copy built into each section.
export async function generateMetadata(): Promise<Metadata> {
  const [home, settings] = await Promise.all([getHomePage(), getSiteSettings()]);
  return buildMetadata({ path: "/", fallback: { absoluteTitle: TITLE, description: SITE_DESCRIPTION }, seo: home?.seo, settings });
}

// Signed in: straight to your workspace, by the role the API has on record. Signed out: what Hirvello is, from the
// hero down. The longer pages are a click away.
export default async function Home() {
  const user = await getSignedInUser();
  if (user) redirect(homePath(user));

  const [home, settings] = await Promise.all([getHomePage(), getSiteSettings()]);
  const base = siteUrl();
  const profiles = [...(settings?.sameAs ?? []), ...socialLinks().map((link) => link.href)];

  return (
    <div className="home-sky flex min-h-dvh flex-col">
      <SkipLink />
      <SiteHeader />
      <main id="main" className="flex-1">
        <Hero content={home?.hero} />
        <HowItWorks content={home?.howItWorks} />
        <Audiences content={home?.audiences} />
        <ProductGlimpse content={home?.product} />
        <FaqSection faqs={home?.faqs} />
        <ClosingCta content={home?.closing} />
      </main>
      <SiteFooter invitation={false} />
      <JsonLd data={[organizationJsonLd({ base, sameAs: profiles, email: BUSINESS_EMAIL }), websiteJsonLd(base)]} />
      <PreviewBar path="/" />
    </div>
  );
}
