import { Audiences } from "@/components/site/home/Audiences";
import { ClosingCta } from "@/components/site/home/ClosingCta";
import { Concierge } from "@/components/site/home/Concierge";
import { Hero } from "@/components/site/home/Hero";
import { HowItWorks } from "@/components/site/home/HowItWorks";
import { ProductGlimpse } from "@/components/site/home/ProductGlimpse";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SkipLink } from "@/components/site/SitePage";
import { SiteHeader } from "@/components/site/SiteHeader";
import { EXPERIENCES, type ExperienceId } from "@/lib/experiences";
import { SITE_URL } from "@/lib/site";

// What search engines read about Hirvello: the organisation and its website. Facts only, nothing made up.
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "Hirvello", url: SITE_URL, logo: `${SITE_URL}/icon.svg` },
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "Hirvello", url: SITE_URL, publisher: { "@id": `${SITE_URL}/#organization` } },
  ],
};

/**
 * One of the two home pages: Personal (/) or Business HQ (/business). The hero with Bobby for that experience, how
 * it works, then (for Business HQ) the product and who it's for, the concierge for anyone unsure, and a closing
 * panel that also leads across to the other experience.
 */
export function HomePage({ experience }: { experience: ExperienceId }) {
  return (
    <div className="home-sky flex min-h-dvh flex-col">
      <SkipLink />
      <SiteHeader />
      <main id="main" className="flex-1">
        <Hero experience={EXPERIENCES[experience]} />
        <HowItWorks experience={experience} />
        {experience === "business" && (
          <>
            <ProductGlimpse />
            <Audiences />
          </>
        )}
        <section aria-labelledby="concierge-title" className="px-5 pt-16 sm:px-8 sm:pt-20 lg:pt-28">
          <Concierge />
        </section>
        <ClosingCta experience={experience} />
      </main>
      <SiteFooter invitation={false} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }} />
    </div>
  );
}
