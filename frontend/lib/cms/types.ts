/*
 * The shapes the website reads from the Marketing Studio (studio/schemas). Every field is optional: a document may be
 * half-written, and anything missing falls back to the copy built into the page.
 */
import type { PortableTextBlock } from "@portabletext/react";

import type { CmsEvidenceDemo, CmsEvidenceSample } from "@/lib/evidence-demo";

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
  socialTitle?: string;
  socialDescription?: string;
  pageType?: string;
  canonicalUrl?: string;
  noIndex?: boolean;
  socialImage?: CmsImage;
};

export type CmsFaq = { _id: string; question?: string; shortAnswer?: string; answer?: string; reviewedAt?: string };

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
  evidence?: CmsEvidenceDemo;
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
  /** The order of the sections under the hero: approved ones (builtInSection) and page builder sections. */
  layout?: CmsSection[];
  faqs?: CmsFaq[];
  seo?: CmsSeo;
};

export type RecruitersPageContent = {
  eyebrow?: string;
  title?: string;
  intro?: string;
  groups?: { title?: string; items?: { name?: string; text?: string }[] }[];
  /** The evidence demo under the feature groups, with its own hide switch. */
  evidence?: CmsEvidenceDemo;
  primaryCtaLabel?: string;
  secondaryCtaLabel?: string;
  /** Page builder sections after the page's own content. */
  sections?: CmsSection[];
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
  /** Page builder sections after the page's own content. */
  sections?: CmsSection[];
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
  /** Page builder sections after the page's own content. */
  sections?: CmsSection[];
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
  /** Page builder sections after the page's own content. */
  sections?: CmsSection[];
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
  reviewedAt?: string;
  reviewedBy?: string | null;
  sources?: string[];
  body?: PortableTextBlock[];
  faqs?: CmsFaq[];
  related?: PostSummary[];
  seo?: CmsSeo;
  _updatedAt?: string;
};

/** A button from the Studio (lib/cms/destinations.ts resolves it). */
export type CmsCta = { label?: string; kind?: string; page?: string; post?: { slug?: string | null; live?: boolean } | null; landing?: { slug?: string | null } | null };

/** One page builder section (studio/schemas/sections.ts). Which fields it has depends on its _type. */
/** A page builder section: each kind has only its own fields (an Evidence demo section has the sample's). */
export type CmsSection = CmsEvidenceSample & {
  _key?: string;
  _type?: string;
  hidden?: boolean;
  /** A home page layout item's approved section (builtInSection). */
  section?: string;
  /** A home page section's animation, in its layout: "designed" or "none". */
  motion?: string;
  appearance?: { background?: string; align?: string; width?: string; motion?: string; motionDirection?: string; motionSequence?: string; motionIntensity?: string };
  eyebrow?: string;
  title?: string;
  accent?: string;
  text?: string;
  intro?: string;
  columns?: number;
  audience?: string;
  mediaType?: string;
  autoplay?: boolean;
  image?: CmsImage;
  /** A media section's still picture for phones. */
  mobileImage?: CmsImage;
  images?: (CmsImage & { _key?: string })[];
  primaryCta?: CmsCta;
  secondaryCta?: CmsCta;
  items?: { _key?: string; title?: string; text?: string }[];
  faqs?: CmsFaq[];
  body?: PortableTextBlock[];
  video?: { url?: string; mimeType?: string } | null;
  testimonials?: { _id: string; quote?: string; name?: string; role?: string; company?: string; image?: CmsImage }[];
  definitions?: { _id: string; term?: string; shortDefinition?: string; definition?: string; sources?: string[] }[];
  columnTitles?: string[];
  rows?: { _key?: string; criterion?: string; values?: string[] }[];
  sources?: string[];
  block?: { _id?: string; title?: string; section?: CmsSection | null } | null;
};

export type LandingPageContent = { _id: string; title?: string; slug?: string; sections?: CmsSection[]; seo?: CmsSeo };

export type SitemapEntry = { path: string; updatedAt?: string; noIndex?: boolean };
