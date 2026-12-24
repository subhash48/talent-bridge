import { author, category, definition, faq, post } from "./content";
import { designSettings } from "./design";
import { evidenceDemo } from "./evidence";
import { landingPage } from "./landing";
import { navigation } from "./navigation";
import { redirect } from "./redirect";
import { testimonial } from "./testimonial";
import {
  builtInSection,
  ctaLink,
  comparisonSection,
  ctaSection,
  definitionsSection,
  evidenceSection,
  faqSection,
  featuresSection,
  gallerySection,
  heroSection,
  mediaSection,
  pricingSection,
  reusableSection,
  sectionAppearance,
  sectionBlock,
  testimonialsSection,
  textSection,
} from "./sections";
import { review, richText, seo } from "./objects";
import { candidatesPage, homePage, pricingPage, recruitersPage, routeSeo, siteSettings, smallBusinessPage } from "./pages";

/** Every content type in the Marketing Studio. Nothing here touches the product's own data (that lives in Supabase). */
export const schemaTypes = [
  homePage,
  recruitersPage,
  candidatesPage,
  smallBusinessPage,
  pricingPage,
  siteSettings,
  designSettings,
  landingPage,
  navigation,
  redirect,
  testimonial,
  routeSeo,
  post,
  author,
  category,
  faq,
  definition,
  sectionBlock,
  seo,
  review,
  richText,
  sectionAppearance,
  ctaLink,
  heroSection,
  featuresSection,
  mediaSection,
  textSection,
  gallerySection,
  faqSection,
  definitionsSection,
  comparisonSection,
  evidenceSection,
  evidenceDemo,
  pricingSection,
  ctaSection,
  reusableSection,
  builtInSection,
  testimonialsSection,
];
