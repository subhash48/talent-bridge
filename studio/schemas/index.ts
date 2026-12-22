import { author, category, faq, post } from "./content";
import { designSettings } from "./design";
import { landingPage } from "./landing";
import {
  builtInSection,
  ctaLink,
  ctaSection,
  faqSection,
  featuresSection,
  gallerySection,
  heroSection,
  mediaSection,
  pricingSection,
  reusableSection,
  sectionAppearance,
  sectionBlock,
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
  routeSeo,
  post,
  author,
  category,
  faq,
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
  pricingSection,
  ctaSection,
  reusableSection,
  builtInSection,
];
