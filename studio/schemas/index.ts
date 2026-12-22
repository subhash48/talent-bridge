import { author, category, faq, post } from "./content";
import { designSettings } from "./design";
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
  routeSeo,
  post,
  author,
  category,
  faq,
  seo,
  review,
  richText,
];
