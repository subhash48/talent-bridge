import { JsonLd } from "@/components/cms/JsonLd";
import { PreviewBar } from "@/components/cms/PreviewBar";
import { BUSINESS_EMAIL } from "@/components/site/contact";
import { FaqSection } from "@/components/site/FaqSection";
import { Audiences } from "@/components/site/home/Audiences";
import { ClosingCta } from "@/components/site/home/ClosingCta";
import { Concierge } from "@/components/site/home/Concierge";
import { Hero } from "@/components/site/home/Hero";
import { HowItWorks } from "@/components/site/home/HowItWorks";
import { ProductGlimpse } from "@/components/site/home/ProductGlimpse";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SkipLink } from "@/components/site/SitePage";
import { SiteHeader } from "@/components/site/SiteHeader";
import { socialLinks } from "@/components/site/social";
import { siteUrl } from "@/lib/cms/config";
import { organizationJsonLd, websiteJsonLd } from "@/lib/cms/json-ld";
import type { HomePageContent, SiteSettings } from "@/lib/cms/types";
import { EXPERIENCES, type ExperienceId } from "@/lib/experiences";

/**
 * One of the two home pages: Personal (/) or Business HQ (/business). The hero with Bobby for that experience, how
 * it works, then (for Business HQ) the product and who it's for, the concierge for anyone unsure, any questions and
 * answers, and a closing panel that also leads across to the other experience.
 *
 * The Marketing Studio's Home page document (`home`) writes Personal's hero, steps, closing and FAQs. Its Product and
 * Who it's for sections are only on Business HQ, so they're read there; Business HQ's own hero, steps and closing stay
 * in code. Every field left empty in the Studio shows the built-in copy. `settings` adds the official profiles to the
 * organisation's structured data.
 */
export function HomePage({
  experience,
  home,
  settings,
}: {
  experience: ExperienceId;
  home?: HomePageContent | null;
  settings?: SiteSettings | null;
}) {
  const personal = experience === "personal";
  const base = siteUrl();
  const profiles = [...(settings?.sameAs ?? []), ...socialLinks().map((link) => link.href)];
  return (
    <div className="home-sky flex min-h-dvh flex-col">
      <SkipLink />
      <SiteHeader />
      <main id="main" className="flex-1">
        <Hero experience={EXPERIENCES[experience]} content={personal ? home?.hero : null} />
        <HowItWorks experience={experience} content={personal ? home?.howItWorks : null} />
        {!personal && (
          <>
            <ProductGlimpse content={home?.product} />
            <Audiences content={home?.audiences} />
          </>
        )}
        <section aria-labelledby="concierge-title" className="px-5 pt-16 sm:px-8 sm:pt-20 lg:pt-28">
          <Concierge />
        </section>
        {personal && <FaqSection faqs={home?.faqs} />}
        <ClosingCta experience={experience} content={personal ? home?.closing : null} />
      </main>
      <SiteFooter invitation={false} />
      <JsonLd data={[organizationJsonLd({ base, sameAs: profiles, email: BUSINESS_EMAIL }), websiteJsonLd(base)]} />
      <PreviewBar path={EXPERIENCES[experience].path} />
    </div>
  );
}
