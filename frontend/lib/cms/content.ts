import "server-only";

import type { Metadata } from "next";
import { cache } from "react";

import { cmsFetch } from "@/lib/cms/fetch";
import { buildMetadata } from "@/lib/cms/metadata";
import {
  CANDIDATES_PAGE_QUERY,
  DESIGN_QUERY,
  HOME_PAGE_QUERY,
  LANDING_PAGE_QUERY,
  LLMS_QUERY,
  LANDING_SLUGS_QUERY,
  NAVIGATION_QUERY,
  POST_QUERY,
  POST_SLUGS_QUERY,
  POSTS_QUERY,
  PRICING_PAGE_QUERY,
  RECRUITERS_PAGE_QUERY,
  ROBOTS_QUERY,
  REDIRECT_QUERY,
  ROUTE_SEO_QUERY,
  SITE_SETTINGS_QUERY,
  SITEMAP_QUERY,
  SMALL_BUSINESS_PAGE_QUERY,
} from "@/lib/cms/queries";
import type { DesignSettings } from "@/lib/cms/design";
import type { LlmsContent } from "@/lib/cms/llms";
import type { CmsNavigation } from "@/lib/cms/navigation";
import { isRedirectSource, redirectTarget, type CmsRedirect } from "@/lib/cms/redirects";
import type { RobotsSettings } from "@/lib/cms/sitemap";
import type {
  CandidatesPageContent,
  CmsSeo,
  HomePageContent,
  LandingPageContent,
  Post,
  PostSummary,
  PricingPageContent,
  RecruitersPageContent,
  SiteSettings,
  SmallBusinessPageContent,
} from "@/lib/cms/types";

/*
 * What each public page reads from the Marketing Studio. Each returns null when there's nothing (no CMS, no document,
 * an outage) and the page shows its built-in copy. `cache` shares one result between a page and its generateMetadata.
 */

export const getSiteSettings = cache(() => cmsFetch<SiteSettings>(SITE_SETTINGS_QUERY, {}, "site settings"));
export const getRobotsSettings = cache(() => cmsFetch<NonNullable<RobotsSettings>>(ROBOTS_QUERY, {}, "robots settings"));
export const getDesignSettings = cache(() => cmsFetch<DesignSettings>(DESIGN_QUERY, {}, "design settings"));
export const getNavigation = cache(() => cmsFetch<NonNullable<CmsNavigation>>(NAVIGATION_QUERY, {}, "navigation"));
export const getHomePage = cache(() => cmsFetch<HomePageContent>(HOME_PAGE_QUERY, {}, "home page"));
export const getRecruitersPage = cache(() => cmsFetch<RecruitersPageContent>(RECRUITERS_PAGE_QUERY, {}, "recruiters page"));
export const getCandidatesPage = cache(() => cmsFetch<CandidatesPageContent>(CANDIDATES_PAGE_QUERY, {}, "candidates page"));
export const getSmallBusinessPage = cache(() => cmsFetch<SmallBusinessPageContent>(SMALL_BUSINESS_PAGE_QUERY, {}, "small business page"));
export const getPricingPage = cache(() => cmsFetch<PricingPageContent>(PRICING_PAGE_QUERY, {}, "pricing page"));
export const getRouteSeo = cache((route: string) => cmsFetch<CmsSeo>(ROUTE_SEO_QUERY, { route }, `SEO for ${route}`));

/** A landing page's address: lowercase words and hyphens only, so nothing else is ever asked for. */
export const LANDING_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const getLandingPage = cache((slug: string) =>
  LANDING_SLUG.test(slug) && slug.length <= 60 ? cmsFetch<LandingPageContent>(LANDING_PAGE_QUERY, { slug }, `landing page ${slug}`) : Promise.resolve(null),
);
export const getLandingSlugs = cache(async () => ((await cmsFetch<string[]>(LANDING_SLUGS_QUERY, {}, "landing page addresses")) ?? []).filter((slug) => LANDING_SLUG.test(slug)));

/** Where an old landing page or article address goes now, or null. */
export const getRedirect = cache(async (from: string) =>
  isRedirectSource(from) ? redirectTarget(await cmsFetch<NonNullable<CmsRedirect>>(REDIRECT_QUERY, { from }, `redirect ${from}`), from) : null,
);

export const getPosts = cache(async () => (await cmsFetch<PostSummary[]>(POSTS_QUERY, {}, "articles")) ?? []);
export const getPost = cache((slug: string) =>
  /^[a-z0-9-]{1,120}$/.test(slug) ? cmsFetch<Post>(POST_QUERY, { slug }, `article ${slug}`) : Promise.resolve(null),
);
export const getPostSlugs = cache(async () => (await cmsFetch<string[]>(POST_SLUGS_QUERY, {}, "article addresses")) ?? []);
/**
 * Metadata for a page whose words stay in code (Product, Pricing, About...): the SEO the Studio's SEO Manager has for
 * its route, over what the page has always said.
 */
export async function routeMetadata(path: string, fallback: { title: string; description: string }): Promise<Metadata> {
  const [seo, settings] = await Promise.all([getRouteSeo(path), getSiteSettings()]);
  return buildMetadata({ path, fallback, seo, settings });
}

export const getLlmsContent = cache(() => cmsFetch<NonNullable<LlmsContent>>(LLMS_QUERY, {}, "llms.txt"));

export const getSitemapContent = cache(() =>
  cmsFetch<{ posts: { slug: string; updatedAt?: string }[]; landings: { slug: string; updatedAt?: string }[]; hidden: { _id: string; route?: string }[] }>(
    SITEMAP_QUERY,
    {},
    "sitemap",
  ),
);
