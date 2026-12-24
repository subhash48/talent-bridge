/*
 * The GROQ queries the website runs against the Marketing Studio's dataset. Each asks for named fields only (no `...`
 * spread at the top level), so a field an editor adds later never reaches a page by accident.
 *
 * Singletons are fetched by their fixed document id. In preview mode the "drafts" perspective lays each draft over its
 * published document under the published id, so the same queries show the draft.
 */

const IMAGE = `{alt, caption, crop, hotspot, "asset": asset->{_id, url, mimeType, "metadata": metadata{"dimensions": dimensions{width, height}, lqip}}}`;

// A button: its words and destination, and an article's address only once it's live.
const CTA = `{label, kind, page, "post": post->{"slug": slug.current, "live": defined(publishedAt) && publishedAt <= now()}, "landing": landing->{"slug": slug.current}}`;

const BODY = `body[]{
    ...,
    markDefs[]{..., _type == "internalLink" => {"target": reference->{_type, "slug": slug.current}}},
    _type == "figure" => ${IMAGE}
  }`;

// The evidence demo's sample (studio/schemas/evidence.ts), on a page of its own and as a section.
const EVIDENCE_SAMPLE = `role, applicant, resume[]{heading, lines}, requirements[]{_key, label, importance, keyword, status, note, quote, match}`;

// Every page builder section's fields (studio/schemas/sections.ts). Each section only has its own kind's fields.
const SECTION_FIELDS = `_key, _type, hidden, section, motion, appearance{background, align, width, motion, motionDirection, motionSequence, motionIntensity},
  eyebrow, title, accent, text, intro, columns, audience, mediaType, autoplay,
  "image": image${IMAGE}, "mobileImage": mobileImage${IMAGE},
  primaryCta${CTA}, secondaryCta${CTA},
  items[]{_key, title, text},
  "faqs": (faqs[]->{_id, question, shortAnswer, answer, reviewedAt})[defined(question) && defined(answer)],
  "testimonials": (testimonials[]->{_id, quote, name, role, company, consent, "image": image${IMAGE}})[consent == true && defined(quote) && defined(name)],
  "images": images[]{_key, ${IMAGE.slice(1, -1)}},
  "definitions": (definitions[]->{_id, term, shortDefinition, definition, sources})[defined(term) && defined(shortDefinition)],
  columnTitles, rows[]{_key, criterion, values}, sources,
  ${EVIDENCE_SAMPLE},
  ${BODY},
  "video": video.asset->{url, mimeType}`;

/** A page builder field, reusable blocks included (each replaced by the section it holds). */
export const sectionsProjection = (field: string) => `"${field}": ${field}[]{
  ${SECTION_FIELDS},
  _type == "reusableSection" => {"block": block->{_id, title, "section": content[0]{${SECTION_FIELDS}}}}
}`;

const SEO = `"seo": seo{title, description, socialTitle, socialDescription, pageType, canonicalUrl, noIndex, "socialImage": socialImage${IMAGE}}`;

// References to FAQs that aren't published (or were deleted) come back null: drop them here. The parentheses matter:
// without them GROQ applies a filter at the end of a `list[]->{...}` chain to each element, not to the list.
const FAQS = `"faqs": (faqs[]->{_id, question, shortAnswer, answer, reviewedAt})[defined(question) && defined(answer)]`;

export const SITE_SETTINGS_QUERY = `*[_id == "siteSettings"][0]{
  organizationName,
  "defaultSeo": defaultSeo{title, description, "socialImage": socialImage${IMAGE}},
  sameAs
}`;

// robots.txt settings, applied within safe limits by lib/cms/sitemap.ts.
export const ROBOTS_QUERY = `*[_id == "siteSettings"][0].robots{aiCrawlers, disallow}`;

// Design & Branding: tokens and motion choices only, checked again by lib/cms/design.ts and lib/motion.ts before they
// reach a page.
export const DESIGN_QUERY = `*[_id == "designSettings"][0]{
  brandColor, heroTone, pageBackground, surfaceColor, headingColor, textColor, buttonTextColor,
  baseSize, headingWeight, buttonRadius, sectionSpacing, defaultTheme,
  motion, motionIntensity, motionSpeed, motionScroll, motionMobile, demoPlayback, previewMotion
}`;

// Navigation and footer: links only, each resolved to an approved destination by lib/cms/navigation.ts.
export const NAVIGATION_QUERY = `*[_id == "navigation"][0]{
  "headerLinks": headerLinks[]${CTA},
  footerTagline,
  "footerColumns": footerColumns[]{title, "links": links[]${CTA}}
}`;

export const HOME_PAGE_QUERY = `*[_id == "homePage"][0]{
  hero{eyebrow, title, accent, description, primaryCtaLabel, secondaryCtaLabel},
  howItWorks{eyebrow, title, intro, steps[]{title, text}},
  evidence{eyebrow, title, accent, intro, ${EVIDENCE_SAMPLE}},
  audiences{
    eyebrow, title, intro,
    recruiters{line, "image": image${IMAGE}},
    candidates{line, "image": image${IMAGE}},
    smallBusinesses{line, "image": image${IMAGE}}
  },
  product{eyebrow, title, intro, features[]{title, text}, ctaLabel, "image": image${IMAGE}},
  closing{title, accent, text, primaryCtaLabel, secondaryCtaLabel},
  ${sectionsProjection("layout")},
  ${FAQS},
  ${SEO}
}`;

export const RECRUITERS_PAGE_QUERY = `*[_id == "recruitersPage"][0]{
  eyebrow, title, intro, groups[]{title, items[]{name, text}},
  evidence{hidden, eyebrow, title, accent, intro, ${EVIDENCE_SAMPLE}},
  primaryCtaLabel, secondaryCtaLabel, ${sectionsProjection("sections")}, ${FAQS}, ${SEO}
}`;

export const CANDIDATES_PAGE_QUERY = `*[_id == "candidatesPage"][0]{
  eyebrow, title, intro, features, example{title, applications[]{company, role, stage}, caption},
  primaryCtaLabel, secondaryCtaLabel, tertiaryCtaLabel, ${sectionsProjection("sections")}, ${FAQS}, ${SEO}
}`;

export const SMALL_BUSINESS_PAGE_QUERY = `*[_id == "smallBusinessPage"][0]{
  eyebrow, title, intro, steps[]{label, text}, example{quote, draftLabel, jobTitle, facts, caption},
  primaryCtaLabel, secondaryCtaLabel, ${sectionsProjection("sections")}, ${FAQS}, ${SEO}
}`;

// The pricing page's words. Prices, limits and plans come from the billing catalog (lib/billing/catalog.json), never from here.
const CATEGORY_COPY = `{intro, basic, plus, pro, note}`;
export const PRICING_PAGE_QUERY = `*[_id == "pricingPage"][0]{
  eyebrow, title, accent, intro, notice,
  candidate${CATEGORY_COPY}, smallBusiness${CATEGORY_COPY}, recruiter${CATEGORY_COPY},
  comparisonTitle, creditsTitle, creditsIntro, ${sectionsProjection("sections")}, ${FAQS}, ${SEO}
}`;

// A landing page (hirvello.com/<slug>): built entirely from page builder sections.
export const LANDING_PAGE_QUERY = `*[_type == "landingPage" && slug.current == $slug][0]{
  _id, title, "slug": slug.current, ${sectionsProjection("sections")}, ${SEO}
}`;

export const LANDING_SLUGS_QUERY = `*[_type == "landingPage" && defined(slug.current)].slug.current`;

// An old address's redirect (lib/cms/redirects.ts): where it goes now, an article only once it's live.
export const REDIRECT_QUERY = `*[_type == "redirect" && from == $from][0]{
  permanent, toKind, toPage, "toLanding": toLanding->slug.current,
  "toPost": toPost->{"slug": slug.current, "live": defined(publishedAt) && publishedAt <= now()}
}`;

export const ROUTE_SEO_QUERY = `*[_type == "routeSeo" && route == $route][0]{${SEO}}.seo`;

// A post is public once it's published in the Studio and its publication date has come. Preview mode shows the rest.
const LIVE_POST = `_type == "post" && defined(slug.current) && ($preview || (defined(publishedAt) && publishedAt <= now()))`;

const POST_SUMMARY = `_id, title, "slug": slug.current, excerpt, publishedAt, updatedAt, "mainImage": mainImage${IMAGE},
  "categories": (categories[]->{title, "slug": slug.current})[defined(title)]`;

export const POSTS_QUERY = `*[${LIVE_POST}] | order(coalesce(publishedAt, _createdAt) desc)[0...100]{
  ${POST_SUMMARY},
  "author": author->{name, role}
}`;

export const POST_QUERY = `*[${LIVE_POST} && slug.current == $slug][0]{
  ${POST_SUMMARY},
  _updatedAt,
  keyTakeaways,
  reviewedAt,
  "reviewedBy": reviewedBy->name,
  sources,
  body[]{
    ...,
    markDefs[]{..., _type == "internalLink" => {"target": reference->{_type, "slug": slug.current}}},
    _type == "figure" => ${IMAGE}
  },
  "author": author->{name, role, bio, links, "image": image${IMAGE}},
  "related": (related[]->{${POST_SUMMARY}})[defined(slug) && defined(publishedAt) && publishedAt <= now()],
  ${FAQS},
  ${SEO}
}`;

// /llms.txt (lib/cms/llms.ts): the public, indexable content in brief, for AI assistants.
export const LLMS_QUERY = `{
  "settings": *[_id == "siteSettings"][0]{organizationName, "summary": defaultSeo.description, "aiCrawlers": robots.aiCrawlers},
  "hidden": *[(_id in ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage"] || _type == "routeSeo") && seo.noIndex == true]{_id, route},
  "landings": *[_type == "landingPage" && defined(slug.current) && seo.noIndex != true] | order(title asc)[0...50]{title, "slug": slug.current, "description": seo.description},
  "posts": *[${LIVE_POST} && seo.noIndex != true] | order(publishedAt desc)[0...50]{title, "slug": slug.current, excerpt},
  "definitions": *[_type == "definition" && defined(term) && defined(shortDefinition)] | order(term asc)[0...50]{term, shortDefinition},
  "faqs": *[_type == "faq" && defined(question) && defined(answer)] | order(question asc)[0...50]{question, shortAnswer, answer}
}`;

export const POST_SLUGS_QUERY = `*[${LIVE_POST}].slug.current`;

export const SITEMAP_QUERY = `{
  "posts": *[${LIVE_POST} && seo.noIndex != true]{"slug": slug.current, "updatedAt": coalesce(updatedAt, _updatedAt)},
  "landings": *[_type == "landingPage" && defined(slug.current) && seo.noIndex != true]{"slug": slug.current, "updatedAt": _updatedAt},
  "hidden": *[(_id in ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage"] || _type == "routeSeo") && seo.noIndex == true]{_id, route}
}`;
