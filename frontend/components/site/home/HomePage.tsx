import { createDataAttribute } from "@sanity/visual-editing/create-data-attribute";
import { Fragment, type ReactNode } from "react";

import { DesignTokens } from "@/components/cms/DesignTokens";
import { JsonLd } from "@/components/cms/JsonLd";
import { PreviewBar } from "@/components/cms/PreviewBar";
import { MotionRuntime } from "@/components/motion/MotionRuntime";
import { Sections } from "@/components/cms/sections/Sections";
import { BUSINESS_EMAIL } from "@/components/site/contact";
import { FaqSection } from "@/components/site/FaqSection";
import { EvidenceSection } from "@/components/site/evidence/EvidenceSection";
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
import { cmsConfig, siteUrl } from "@/lib/cms/config";
import { getDesignSettings, getNavigation } from "@/lib/cms/content";
import { isPreview } from "@/lib/cms/fetch";
import { footerColumnsFrom, headerLinksFrom } from "@/lib/cms/navigation";
import { homeLayout, type HomeBuiltIn } from "@/lib/cms/sections";
import { organizationJsonLd, websiteJsonLd } from "@/lib/cms/json-ld";
import type { HomePageContent, SiteSettings } from "@/lib/cms/types";
import { EXPERIENCES, type ExperienceId } from "@/lib/experiences";
import { motionAttributes, motionSettings } from "@/lib/motion";

/**
 * The home page (/) and Business HQ (/business), as approved in December 2026: the skyline hero (2026-12-30), its laptop
 * playing the product demo with three cards circling it, How it works (a sliding product window), the evidence demo (one application read by a keyword filter
 * and by Hirvello), Who it's built for (the connected ecosystem), Meet Bobby (a sample conversation with its human
 * checkpoint), Why Hirvello (three principles), then a compact FAQ, a closing
 * invitation and the footer. Both pages share every section; Business HQ's hero, walkthrough and first Bobby sample
 * speak to employers. The page sits on the ice; the header shares the hero's blue (`hero-tone`, which Design & Branding's Hero colour sets).
 *
 * The Marketing Studio's Home page document (`home`) writes the home page: hero, How it works, Who it's for, Meet
 * Bobby (its "The product" fields), the closing and the FAQs. Every field left empty there shows the built-in copy;
 * Business HQ always shows its built-in copy. `settings` adds the official profiles to the organisation's structured
 * data. The document's Page layout orders, hides or adds sections under the hero (lib/cms/sections.ts homeLayout);
 * without one, the approved order. Business HQ always has the approved order.
 */
export async function HomePage({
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
  const editing = await isPreview();
  const preview = main && editing;
  const [navigation, design] = await Promise.all([getNavigation(), getDesignSettings()]);
  const layoutAttribute = (key: string) =>
    createDataAttribute({ projectId: cmsConfig.projectId, dataset: cmsConfig.dataset, baseUrl: cmsConfig.studioUrl, id: "homePage", type: "homePage", path: `layout[_key=="${key}"]` }).toString();
  return (
    <div className="cms-site home-sky flex min-h-dvh flex-col" {...motionAttributes(motionSettings(design), { preview: editing })}>
      <DesignTokens />
      <MotionRuntime />
      <SkipLink />
      <div className="hero-tone contents">
        <SiteHeader links={headerLinksFrom(navigation)} />
      </div>
      <main id="main" className="flex-1">
        <Hero experience={EXPERIENCES[experience]} content={content?.hero} />
        {homeLayout(content?.layout).map((item) => {
          if (item.kind === "section") {
            return <Sections key={item.key} sections={[item.section]} document={{ id: "homePage", type: "homePage", field: "layout" }} />;
          }
          const built: Record<HomeBuiltIn, ReactNode> = {
            howItWorks: <HowItWorks experience={experience} content={content?.howItWorks} />,
            evidence: <EvidenceSection content={content?.evidence} />,
            audiences: <Ecosystem content={content?.audiences} />,
            product: <MeetBobby initial={EXPERIENCES[experience].bobbyScenario} content={content?.product} />,
            why: <WhyHirvello />,
            faq: <FaqSection faqs={content?.faqs} fallback={HOME_FAQS} />,
            closing: <ClosingCta content={content?.closing} />,
          };
          // In the Studio's Preview, each approved section can be selected and dragged too. One the editor made still
          // sits in a data-still wrapper: its parts are simply there and its demonstration waits for a click.
          return preview || item.still ? (
            <div key={item.key} data-sanity={preview ? layoutAttribute(item.key) : undefined} data-still={item.still ? "" : undefined}>
              {built[item.id]}
            </div>
          ) : (
            <Fragment key={item.key}>{built[item.id]}</Fragment>
          );
        })}
      </main>
      <SiteFooter invitation={false} columns={footerColumnsFrom(navigation)} tagline={navigation?.footerTagline} />
      <JsonLd data={[organizationJsonLd({ base, sameAs: profiles, email: BUSINESS_EMAIL }), websiteJsonLd(base)]} />
      <PreviewBar path={EXPERIENCES[experience].path} />
    </div>
  );
}
