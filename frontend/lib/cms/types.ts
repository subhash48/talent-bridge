/*
 * The shapes the website reads from the Marketing Studio (studio/schemas). Every field is optional: a document may be
 * half-written, and anything missing falls back to the copy built into the page.
 */
import type { PortableTextBlock } from "@portabletext/react";

export type CmsImage = {
  alt?: string;
  caption?: string;
  crop?: { top: number; bottom: number; left: number; right: number };
  hotspot?: { x: number; y: number; height: number; width: number };
  asset?: { _id?: string; _ref?: string; url?: string; mimeType?: string; metadata?: { dimensions?: { width: number; height: number }; lqip?: string } };
};

export type CmsSeo = {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  noIndex?: boolean;
  socialImage?: CmsImage;
};

export type CmsFaq = { _id: string; question?: string; answer?: string; reviewedAt?: string };

export type SiteSettings = {
  organizationName?: string;
  defaultSeo?: CmsSeo;
  sameAs?: string[];
};

export type HomePageContent = {
  hero?: {
    eyebrow?: string;
    title?: string;
    accent?: string;
    description?: string;
    primaryCtaLabel?: string;
    secondaryCtaLabel?: string;
  };
  howItWorks?: { eyebrow?: string; title?: string; intro?: string; steps?: { title?: string; text?: string }[] };
  audiences?: {
    eyebrow?: string;
    title?: string;
    intro?: string;
    recruiters?: { line?: string; image?: CmsImage };
    candidates?: { line?: string; image?: CmsImage };
    smallBusinesses?: { line?: string; image?: CmsImage };
  };
  product?: {
    eyebrow?: string;
    title?: string;
    intro?: string;
    features?: { title?: string; text?: string }[];
    image?: CmsImage;
    ctaLabel?: string;
  };
  closing?: { title?: string; accent?: string; text?: string; primaryCtaLabel?: string; secondaryCtaLabel?: string };
  faqs?: CmsFaq[];
  seo?: CmsSeo;
};

export type RecruitersPageContent = {
  eyebrow?: string;
  title?: string;
  intro?: string;
  groups?: { title?: string; items?: { name?: string; text?: string }[] }[];
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  faqs?: CmsFaq[];
  seo?: CmsSeo;
};

/** One category's words on the pricing page. Never a price: those come from the billing catalog. */
export type PricingCategoryCopy = { intro?: string; basic?: string; plus?: string; pro?: string; note?: string };

export type PricingPageContent = {
  eyebrow?: string;
  title?: string;
  accent?: string;
  intro?: string;
  notice?: string;
  candidate?: PricingCategoryCopy;
  smallBusiness?: PricingCategoryCopy;
  recruiter?: PricingCategoryCopy;
  comparisonTitle?: string;
  creditsTitle?: string;
  creditsIntro?: string;
  faqs?: CmsFaq[];
  seo?: CmsSeo;
};

export type CandidatesPageContent = {
  eyebrow?: string;
  title?: string;
  intro?: string;
  features?: string[];
  example?: { title?: string; applications?: { company?: string; role?: string; stage?: string }[]; caption?: string };
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  tertiaryCtaLabel?: string;
  faqs?: CmsFaq[];
  seo?: CmsSeo;
};

export type SmallBusinessPageContent = {
  eyebrow?: string;
  title?: string;
  intro?: string;
  steps?: { label?: string; text?: string }[];
  example?: { quote?: string; draftLabel?: string; jobTitle?: string; facts?: string[]; caption?: string };
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  faqs?: CmsFaq[];
  seo?: CmsSeo;
};

export type PostAuthor = { name?: string; role?: string; bio?: string; image?: CmsImage; links?: string[] };

export type PostSummary = {
  _id: string;
  title?: string;
  slug?: string;
  excerpt?: string;
  publishedAt?: string;
  updatedAt?: string;
  mainImage?: CmsImage;
  author?: PostAuthor | null;
  categories?: { title?: string; slug?: string }[];
};

export type Post = PostSummary & {
  keyTakeaways?: string[];
  body?: PortableTextBlock[];
  faqs?: CmsFaq[];
  related?: PostSummary[];
  seo?: CmsSeo;
  _updatedAt?: string;
};

export type SitemapEntry = { path: string; updatedAt?: string; noIndex?: boolean };
