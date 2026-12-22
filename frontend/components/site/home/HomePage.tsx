import { DesignTokens } from "@/components/cms/DesignTokens";
import { JsonLd } from "@/components/cms/JsonLd";
import { PreviewBar } from "@/components/cms/PreviewBar";
import { BUSINESS_EMAIL } from "@/components/site/contact";
import { FaqSection } from "@/components/site/FaqSection";
import { ClosingCta } from "@/components/site/home/ClosingCta";
import { Ecosystem } from "@/components/site/home/Ecosystem";
import { Hero } from "@/components/site/home/Hero";
import { HOME_FAQS } from "@/components/site/home/home-faqs";
import { HowItWorks } from "@/components/site/home/HowItWorks";
import { MeetBobby } from "@/components/site/home/MeetBobby";
import { WhyHirvello } from "@/components/site/home/WhyHirvello";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SkipLink } from "@/components/site/SitePage";
import { SiteHeader } from "@/components/site/SiteHeader";
import { socialLinks } from "@/components/site/social";
import { siteUrl } from "@/lib/cms/config";
import { organizationJsonLd, websiteJsonLd } from "@/lib/cms/json-ld";
import type { HomePageContent, SiteSettings } from "@/lib/cms/types";
import { EXPERIENCES, type ExperienceId } from "@/lib/experiences";

/**
 * The home page (/) and Business HQ (/business), as approved in December 2026: the hero with a laptop playing the
 * product demo, How it works (a sliding product window), Who it's built for (the connected ecosystem), Meet Bobby (a
 * sample conversation with its human checkpoint), Why Hirvello (three principles), then a compact FAQ, a closing
 * invitation and the footer. Both pages share every section; Business HQ's hero, walkthrough and first Bobby sample
 * speak to employers. The page sits on the ice; the header shares the hero's muted teal (`hero-tone`).
 *
 * The Marketing Studio's Home page document (`home`) writes the home page: hero, How it works, Who it's for, Meet
 * Bobby (its "The product" fields), the closing and the FAQs. Every field left empty there shows the built-in copy;
 * Business HQ always shows its built-in copy. `settings` adds the official profiles to the organisation's structured
 * data.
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
  const main = experience === "personal";
  const content = main ? home : null;
  const base = siteUrl();
  const profiles = [...(settings?.sameAs ?? []), ...socialLinks().map((link) => link.href)];
  return (
    <div className="cms-site home-sky flex min-h-dvh flex-col">
      <DesignTokens />
      <SkipLink />
      <div className="hero-tone contents">
        <SiteHeader />
      </div>
      <main id="main" className="flex-1">
        <Hero experience={EXPERIENCES[experience]} content={content?.hero} />
        <HowItWorks experience={experience} content={content?.howItWorks} />
        <Ecosystem content={content?.audiences} />
        <MeetBobby initial={EXPERIENCES[experience].bobbyScenario} content={content?.product} />
        <WhyHirvello />
        <FaqSection faqs={content?.faqs} fallback={HOME_FAQS} />
        <ClosingCta content={content?.closing} />
      </main>
      <SiteFooter invitation={false} />
      <JsonLd data={[organizationJsonLd({ base, sameAs: profiles, email: BUSINESS_EMAIL }), websiteJsonLd(base)]} />
      <PreviewBar path={EXPERIENCES[experience].path} />
    </div>
  );
}
