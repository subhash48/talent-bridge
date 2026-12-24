// The Marketing Studio's journey on the e2e stack (journeys.mjs runs it, last): what the marketing team publishes in
// Sanity reaching the website. The Studio itself isn't driven here (it needs a real Sanity project and sign-in); its
// part is played by fake-sanity.mjs, which holds the documents the Studio would have saved, drafts included, and
// answers the website's queries the way Sanity's API does. Checked: drafts stay private, the authorized preview shows
// them, a publish reaches the site only through the signed webhook, metadata, structured data, sitemap, robots, the
// blog, a CMS outage, the secrets staying out of the browser, and a phone's width. kit is journeys.mjs's own helpers.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { encodeSignatureHeader } = require("@sanity/webhook");
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf-8");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SANITY = process.env.E2E_SANITY_URL ?? "http://localhost:8400";
const SECRET = process.env.E2E_REVALIDATE_SECRET ?? "e2e-revalidate-secret";
const TOKEN = process.env.E2E_SANITY_TOKEN ?? "e2e-sanity-read-token";
const PROJECT = process.env.E2E_SANITY_PROJECT ?? "e2e-hirvello";

const PUBLISHED_TITLE = "Hiring that shows its work.";
const DRAFT_TITLE = "A draft headline nobody outside should see.";
const REPUBLISHED_TITLE = "Hiring that keeps its word.";
const BUILT_IN_TITLE = "The hiring agent that finds the real ones.";
const DAY = 24 * 60 * 60 * 1000;

const ref = (id, key) => ({ _type: "reference", _ref: id, ...(key ? { _key: key } : {}) });
const span = (key, text, marks = []) => ({ _type: "span", _key: key, text, marks });

/** What the Studio would hold after the marketing team's work: published documents, one draft of each kind, and noise. */
function contentLake() {
  const past = new Date(Date.now() - 3 * DAY).toISOString();
  const earlier = new Date(Date.now() - 10 * DAY).toISOString();
  const nextWeek = new Date(Date.now() + 7 * DAY).toISOString();
  const socialImage = { _type: "image", alt: "Hirvello: hiring that shows its work", asset: ref("image-e2esocial0123456789-1200x630-png") };
  return [
    { _id: "image-e2esocial0123456789-1200x630-png", _type: "sanity.imageAsset", mimeType: "image/png",
      url: `https://cdn.sanity.io/images/${PROJECT}/production/e2esocial0123456789-1200x630.png`, metadata: { dimensions: { width: 1200, height: 630 } } },
    { _id: "siteSettings", _type: "siteSettings", organizationName: "Hirvello", sameAs: ["https://www.linkedin.com/company/hirvello-e2e"] },
    {
      _id: "homePage", _type: "homePage",
      hero: { title: PUBLISHED_TITLE, accent: "shows its work.", description: "Every match comes with the evidence behind it.", primaryCtaLabel: "Explore Hirvello" },
      // Who it's built for is a section of the home page (/); Business HQ (/business) keeps its built-in words.
      audiences: { title: "Built for every side of the hire." },
      faqs: [ref("faq-drafts", "f1")],
      seo: { _type: "seo", title: "Hirvello | Hiring that shows its work", description: "Evidence-first hiring for recruiters, candidates and small businesses.", socialImage },
    },
    { _id: "drafts.homePage", _type: "homePage", hero: { title: DRAFT_TITLE, accent: "nobody outside should see." } },
    { _id: "faq-drafts", _type: "faq", question: "Does Hirvello post a job without asking me?",
      answer: "No. You describe the role and review the draft. Nothing is posted until you approve it." },
    // The evidence demo's words from the Studio; its sample left empty, so the built-in one shows.
    { _id: "recruitersPage", _type: "recruitersPage", title: "Recruiting with the evidence in view.",
      evidence: { title: "Each requirement, with its proof.", accent: "with its proof." } },
    { _id: "routeSeo-pricing", _type: "routeSeo", route: "/pricing", seo: { _type: "seo", title: "Pricing, hidden from search", noIndex: true } },
    { _id: "author-jordan", _type: "author", name: "Jordan Example", role: "Content lead", links: ["https://www.linkedin.com/in/e2e-example"] },
    { _id: "category-hiring", _type: "category", title: "Hiring", slug: { _type: "slug", current: "hiring" } },
    {
      _id: "post-evidence", _type: "post", title: "What evidence-first hiring means", slug: { _type: "slug", current: "evidence-first-hiring" },
      excerpt: "Why every match should come with the work behind it.", publishedAt: past, author: ref("author-jordan"),
      categories: [ref("category-hiring", "c1")], keyTakeaways: ["Start from the work, not the title.", "Show candidates where they stand."],
      body: [
        { _type: "block", _key: "b1", style: "h2", markDefs: [], children: [span("s1", "Start from the work")] },
        {
          _type: "block", _key: "b2", style: "normal",
          markDefs: [
            { _type: "link", _key: "l1", href: "https://example.com/guide" },
            { _type: "link", _key: "l2", href: "javascript:alert(document.domain)" },
            { _type: "internalLink", _key: "l3", reference: ref("post-informed") },
          ],
          children: [
            span("s2", "Read the "), span("s3", "hiring guide", ["l1"]), span("s4", ", skip the "), span("s5", "unsafe link", ["l2"]),
            span("s6", ", and see "), span("s7", "how we keep candidates informed", ["l3"]), span("s8", ". <img src=x onerror=alert(1)>"),
          ],
        },
        { _type: "unknownWidget", _key: "b3", script: "<script>alert(1)</script>" },
      ],
      related: [ref("post-informed", "r1"), ref("post-scheduled", "r2")],
      faqs: [ref("faq-drafts", "f1")],
      seo: { _type: "seo", description: "Why every match should come with the work behind it, and how Hirvello shows it." },
    },
    { _id: "post-informed", _type: "post", title: "Keeping candidates informed", slug: { _type: "slug", current: "keeping-candidates-informed" },
      excerpt: "Nobody should wait three weeks for an answer.", publishedAt: earlier, author: ref("author-jordan") },
    { _id: "post-scheduled", _type: "post", title: "An article for next week", slug: { _type: "slug", current: "coming-next-week" }, publishedAt: nextWeek },
    { _id: "drafts.post-idea", _type: "post", title: "An idea still in draft", slug: { _type: "slug", current: "unpublished-idea" }, publishedAt: past },
  ];
}

export function marketingJourneys({ WEB, SHOTS, check, shows }) {
  const lake = async (route, body) => {
    const response = await fetch(`${SANITY}${route}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return response.json();
  };

  /** Calls /api/revalidate the way Sanity's webhook does; options break one part of it. */
  async function webhook({ body = JSON.stringify({ _type: "homePage", _id: "homePage" }), timestamp = Date.now(), secret = SECRET, signature } = {}) {
    const header = signature === undefined ? await encodeSignatureHeader(body, timestamp, secret) : signature;
    const response = await fetch(`${WEB}/api/revalidate`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(header ? { "sanity-webhook-signature": header } : {}) },
      body,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }

  /** The page as a visitor with no cookies gets it. */
  async function html(route, init = {}) {
    const response = await fetch(`${WEB}${route}`, { redirect: "manual", ...init });
    return { status: response.status, text: await response.text(), location: response.headers.get("location"), headers: response.headers };
  }

  async function head(page) {
    return page.evaluate(() => {
      const attr = (selector, name = "content") => document.querySelector(selector)?.getAttribute(name) ?? null;
      return {
        title: document.title,
        description: attr('meta[name="description"]'),
        canonical: attr('link[rel="canonical"]', "href"),
        robots: attr('meta[name="robots"]'),
        ogType: attr('meta[property="og:type"]'),
        ogUrl: attr('meta[property="og:url"]'),
        ogImage: attr('meta[property="og:image"]'),
        twitterCard: attr('meta[name="twitter:card"]'),
        jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((script) => {
          const data = JSON.parse(script.textContent);
          return Array.isArray(data) ? data : [data];
        }),
      };
    });
  }

  const headline = (page) => page.locator("h1").first().innerText().then((value) => value.replace(/\s+/g, " ").trim());
  const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  async function axe(page) {
    await page.addScriptTag({ content: AXE });
    const result = await page.evaluate(() => window.axe.run(document, { resultTypes: ["violations"] }));
    return result.violations.filter((violation) => ["serious", "critical"].includes(violation.impact)).map((violation) => violation.id);
  }

  function staticFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? staticFiles(path.join(dir, entry.name)) : /\.(js|css|html|json)$/.test(entry.name) ? [path.join(dir, entry.name)] : [],
    );
  }

  async function marketing(browser) {
    const health = await fetch(`${SANITY}/health`).then((response) => response.ok, () => false);
    check("the stand-in content lake is up", health);
    if (!health) return;
    await lake("/__reset", {});
    await lake("/__docs", { docs: contentLake() });

    // Publishing reaches the site through the signed webhook, which clears the CMS cache.
    const fresh = await webhook();
    check("signed webhook revalidates", fresh.status === 200 && fresh.body?.revalidated === true, JSON.stringify(fresh));

    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(WEB);
    check("home: the published headline", (await headline(page)) === PUBLISHED_TITLE, await headline(page));
    check("home: the published description", await page.getByText("Every match comes with the evidence behind it.").isVisible());
    // Scoped to the hero: Meet Bobby has its own Explore Hirvello link, to the product page.
    const explore = page.locator("section[aria-labelledby=hero-title]").getByRole("link", { name: "Explore Hirvello" });
    check("home: an edited button label keeps its destination", (await explore.getAttribute("href")) === "/start");
    check("home: sections left empty in the Studio keep the built-in copy", await page.getByRole("heading", { name: "Less searching. More clarity." }).isVisible());
    check("home: Who it's built for from the Studio", await page.getByRole("heading", { name: "Built for every side of the hire." }).isVisible());
    const homeHtml = await html("/");
    check("home: the draft is nowhere in the page", !homeHtml.text.includes("nobody outside should see") && !homeHtml.text.includes(DRAFT_TITLE));
    const homeHead = await head(page);
    check("home: the title from the SEO manager", homeHead.title === "Hirvello | Hiring that shows its work", homeHead.title);
    check("home: the description from the SEO manager", homeHead.description === "Evidence-first hiring for recruiters, candidates and small businesses.", homeHead.description);
    // Next.js writes the root's canonical without its trailing slash; the two are the same address.
    check("home: canonical address", [WEB, `${WEB}/`].includes(homeHead.canonical), homeHead.canonical);
    check("home: the social image from the Studio", homeHead.ogImage?.startsWith(`https://cdn.sanity.io/images/${PROJECT}/production/e2esocial0123456789-1200x630.png`), homeHead.ogImage);
    check("home: a large card on X", homeHead.twitterCard === "summary_large_image");
    const faq = page.locator("#faq");
    await faq.scrollIntoViewIfNeeded();
    check("home: the FAQ shows", await faq.getByText("Does Hirvello post a job without asking me?").isVisible());
    await faq.getByText("Does Hirvello post a job without asking me?").click();
    // It opens with a short animation: wait for it.
    check("home: the answer opens", await shows(faq.getByText("Nothing is posted until you approve it.")));
    const faqData = homeHead.jsonLd.find((item) => item["@type"] === "FAQPage");
    check("home: FAQ structured data says only what the page shows",
      faqData?.mainEntity?.length === 1 && faqData.mainEntity[0].name === "Does Hirvello post a job without asking me?", JSON.stringify(faqData));
    const organization = homeHead.jsonLd.find((item) => item["@type"] === "Organization");
    check("home: organization data with the Studio's profiles", organization?.sameAs?.includes("https://www.linkedin.com/company/hirvello-e2e"), JSON.stringify(organization));
    check("home: no ratings or reviews in the structured data", !JSON.stringify(homeHead.jsonLd).match(/aggregateRating|"Review"/));
    await page.goto(`${WEB}/business`);
    check("Business HQ: its own opening stays", (await headline(page)) === "Busy day? Bobby’s got you.", await headline(page));
    check("Business HQ: the Studio's Home page doesn't reach it",
      (await page.getByText("Built for every side of the hire.").count()) === 0 && (await page.getByText("Does Hirvello post a job without asking me?").count()) === 0);
    check("Business HQ: its built-in FAQ", (await page.locator("#faq summary").count()) > 0);
    const asked = await lake("/__log");
    check("public pages ask only for published content", asked.length > 0 && asked.every((entry) => entry.perspective === "published"), JSON.stringify(asked.filter((e) => e.perspective !== "published")));

    // Landing pages and per-page SEO.
    await page.goto(`${WEB}/for-recruiters`);
    check("recruiters page: the Studio's headline", (await headline(page)) === "Recruiting with the evidence in view.", await headline(page));
    const recruiterEvidence = page.locator("#recruiters-evidence");
    check("recruiters page: the evidence demo in the Studio's words, with the built-in sample",
      (await recruiterEvidence.getByRole("heading", { name: "Each requirement, with its proof." }).isVisible()) && (await recruiterEvidence.getByText("The job · Product Designer").isVisible()));
    await page.goto(`${WEB}/pricing`);
    const pricingHead = await head(page);
    check("pricing: hidden from search engines when the SEO manager says so", /noindex/.test(pricingHead.robots ?? ""), pricingHead.robots);
    check("pricing: the SEO manager's title", pricingHead.title === "Pricing, hidden from search", pricingHead.title);
    await page.goto(`${WEB}/about`);
    check("about: untouched pages keep their own title and an indexable page", /About/.test(await page.title()) && !/noindex/.test((await head(page)).robots ?? ""));

    // The blog: only published articles whose date has come.
    await page.goto(`${WEB}/blog`);
    const listing = page.locator("main");
    check("blog: lists the published articles", (await listing.getByRole("link", { name: /What evidence-first hiring means/ }).count()) >= 1
      && (await listing.getByRole("link", { name: /Keeping candidates informed/ }).count()) >= 1);
    check("blog: not the scheduled one or the draft", (await listing.getByText("An article for next week").count()) === 0 && (await listing.getByText("An idea still in draft").count()) === 0);
    check("blog: the category shows", await listing.getByText("Hiring", { exact: true }).first().isVisible());
    check("blog: newest first", (await listing.locator("h2").allInnerTexts()).findIndex((t) => /evidence-first/.test(t)) < (await listing.locator("h2").allInnerTexts()).findIndex((t) => /informed/.test(t)));
    await page.goto(`${WEB}/blog/evidence-first-hiring`);
    const article = page.locator("main");
    check("article: headline and sections", (await headline(page)) === "What evidence-first hiring means" && (await article.getByRole("heading", { name: "Start from the work", level: 2 }).isVisible()));
    check("article: key takeaways", await article.getByText("Start from the work, not the title.").isVisible());
    check("article: the author", await article.getByText("Jordan Example").first().isVisible());
    const external = article.getByRole("link", { name: "hiring guide" });
    check("article: an external link opens safely", (await external.getAttribute("href")) === "https://example.com/guide" && /noopener/.test((await external.getAttribute("rel")) ?? ""));
    check("article: an unsafe link is shown as text, not a link", (await article.getByText("unsafe link").isVisible()) && (await article.locator('a[href^="javascript:"]').count()) === 0);
    check("article: a link to another article", (await article.getByRole("link", { name: "how we keep candidates informed" }).getAttribute("href")) === "/blog/keeping-candidates-informed");
    check("article: markup in the text stays text", (await article.getByText("<img src=x onerror=alert(1)>", { exact: false }).isVisible()) && (await page.locator('img[src="x"]').count()) === 0);
    const readNext = page.locator("section[aria-labelledby=related-title]");
    check("article: Read next links the related article", (await readNext.getByRole("link", { name: /Keeping candidates informed/ }).first().getAttribute("href")) === "/blog/keeping-candidates-informed");
    check("article: Read next leaves out an article not yet published", (await readNext.getByText("An article for next week").count()) === 0);
    check("article: its FAQ shows", await article.getByText("Does Hirvello post a job without asking me?").isVisible());
    check("article: unknown blocks render nothing", (await page.locator("main script:not([type])").count()) === 0 && !(await article.innerText()).includes("alert(1)</script>"));
    const articleHead = await head(page);
    check("article: canonical address", articleHead.canonical === `${WEB}/blog/evidence-first-hiring`, articleHead.canonical);
    check("article: shared as an article", articleHead.ogType === "article" && articleHead.ogUrl === `${WEB}/blog/evidence-first-hiring`);
    const posting = articleHead.jsonLd.find((item) => item["@type"] === "BlogPosting");
    check("article: BlogPosting data names the article and its author",
      posting?.headline === "What evidence-first hiring means" && [posting?.author].flat()[0]?.name === "Jordan Example" && Boolean(posting?.datePublished), JSON.stringify(posting));
    check("article: breadcrumb data", articleHead.jsonLd.some((item) => item["@type"] === "BreadcrumbList"));
    check("article: no serious accessibility problems", (await axe(page)).length === 0);
    for (const slug of ["coming-next-week", "unpublished-idea", "no-such-article", "Bad..Slug"]) {
      check(`article: /blog/${slug} is not found`, (await html(`/blog/${slug}`)).status === 404);
    }

    // Sitemap and robots.
    const sitemap = (await html("/sitemap.xml")).text;
    check("sitemap: the blog and its published articles", sitemap.includes(`${WEB}/blog/evidence-first-hiring`) && sitemap.includes(`<loc>${WEB}/blog</loc>`));
    check("sitemap: the public pages", [`${WEB}/for-recruiters`, `${WEB}/jobs`, `${WEB}/about`].every((loc) => sitemap.includes(`<loc>${loc}</loc>`)));
    check("sitemap: not the scheduled article, the draft or a hidden page",
      !sitemap.includes("coming-next-week") && !sitemap.includes("unpublished-idea") && !sitemap.includes(`<loc>${WEB}/pricing</loc>`));
    check("sitemap: no private areas", !/\/(recruiter|candidate|hire|login|api)(\/|<)/.test(sitemap));
    const robots = (await html("/robots.txt")).text;
    check("robots: the portals and the API are off limits", ["/recruiter", "/candidate", "/hire", "/api/"].every((p) => robots.includes(`Disallow: ${p}`)));
    check("robots: points to the sitemap", robots.includes(`Sitemap: ${WEB}/sitemap.xml`));

    // Preview: only through a secret the Studio creates (valid for an hour), never by guessing.
    const enable = "/api/draft-mode/enable";
    check("preview: refused without a secret", (await html(enable)).status === 401);
    check("preview: refused with a wrong secret", (await html(`${enable}?sanity-preview-secret=guessed&sanity-preview-pathname=/`)).status === 401);
    await lake("/__docs", { docs: [
      { _id: "drafts.e2e-preview-secret", _type: "sanity.previewUrlSecret", secret: "e2e-preview-secret-value", studioUrl: "https://studio.hirvello.example" },
      { _id: "drafts.e2e-old-secret", _type: "sanity.previewUrlSecret", secret: "e2e-old-secret-value", _updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() },
    ] });
    const expired = await html(`${enable}?sanity-preview-secret=e2e-old-secret-value&sanity-preview-pathname=/`);
    check("preview: refused with an expired secret", expired.status === 401 && !(expired.headers.get("set-cookie") ?? "").includes("__prerender_bypass"));
    const offsite = await html(`${enable}?sanity-preview-secret=e2e-preview-secret-value&sanity-preview-pathname=${encodeURIComponent("//evil.example/x")}`);
    check("preview: never sends you to another site", offsite.status === 307 && offsite.location?.startsWith("/") && !offsite.location.startsWith("//"), `${offsite.status} ${offsite.location}`);
    await page.goto(`${WEB}${enable}?sanity-preview-secret=e2e-preview-secret-value&sanity-preview-pathname=/`);
    check("preview: opens on the page asked for", new URL(page.url()).pathname === "/", page.url());
    check("preview: the bar says so", await shows(page.getByRole("status").filter({ hasText: "Preview: unpublished changes are showing" })));
    check("preview: shows the draft", (await headline(page)) === DRAFT_TITLE, await headline(page));
    const outsider = await browser.newContext();
    const stranger = await outsider.newPage();
    await stranger.goto(WEB);
    check("preview: everyone else still sees the published page", (await headline(stranger)) === PUBLISHED_TITLE);
    await outsider.close();
    await page.goto(`${WEB}/blog`);
    check("preview: draft articles show in the blog", await page.getByText("An idea still in draft").first().isVisible());
    await page.screenshot({ path: path.join(SHOTS, "marketing-preview.png"), fullPage: false });
    await page.goto(WEB);
    await page.getByRole("link", { name: "Exit preview" }).click();
    await page.waitForLoadState("load");
    check("preview: Exit preview ends it", (await page.getByText("Preview: unpublished changes are showing").count()) === 0 && (await headline(page)) === PUBLISHED_TITLE);
    check("preview: the disable route stays on the site", (await html("/api/draft-mode/disable?redirect=https://evil.example")).location?.startsWith("/"));

    // Publish: the draft becomes the published document; the site changes when the signed webhook arrives.
    await lake("/__docs", {
      delete: ["drafts.homePage"],
      docs: [{ ...contentLake().find((doc) => doc._id === "homePage"), hero: { title: REPUBLISHED_TITLE, accent: "keeps its word." } }],
    });
    await page.goto(WEB);
    check("publish: the site keeps the cached page until the webhook", (await headline(page)) === PUBLISHED_TITLE, await headline(page));
    const body = JSON.stringify({ _type: "homePage", _id: "homePage" });
    check("webhook: refused without a signature", (await webhook({ signature: "" })).status === 401);
    check("webhook: refused when signed with another secret", (await webhook({ secret: "not-the-secret" })).status === 401);
    check("webhook: refused when replayed after five minutes", (await webhook({ timestamp: Date.now() - 6 * 60 * 1000 })).status === 401);
    check("webhook: refused when malformed", (await webhook({ signature: "t=abc,v1=" })).status === 401);
    const tampered = await encodeSignatureHeader(body, Date.now(), SECRET);
    check("webhook: refused when the body was changed", (await webhook({ body: body.replace("homePage", "post"), signature: tampered })).status === 401);
    check("webhook: refuses an oversized body", (await webhook({ body: JSON.stringify({ padding: "x".repeat(70 * 1024) }) })).status === 413);
    check("webhook: refuses a body that isn't JSON", (await webhook({ body: "not json" })).status === 400);
    check("webhook: only POST", (await html("/api/revalidate")).status === 405);
    await page.reload();
    check("webhook: refused calls changed nothing", (await headline(page)) === PUBLISHED_TITLE);
    check("webhook: a signed call goes through", (await webhook({ body })).status === 200);
    await page.reload();
    check("publish: live after the webhook, no deploy", (await headline(page)) === REPUBLISHED_TITLE, await headline(page));

    // An outage at Sanity: the site shows its built-in copy rather than an error.
    await lake("/__fail", { on: true });
    await webhook();
    const down = await html("/");
    check("outage: the home page still answers", down.status === 200);
    await page.reload();
    check("outage: with the built-in copy", (await headline(page)) === BUILT_IN_TITLE, await headline(page));
    check("outage: the blog answers too", (await html("/blog")).status === 200);
    await lake("/__fail", { on: false });
    await webhook();
    await page.reload();
    check("outage over: the Studio's copy is back", (await headline(page)) === REPUBLISHED_TITLE, await headline(page));

    // The read token and the webhook secret never reach the browser.
    const bundles = staticFiles(path.join(HERE, "..", "frontend", ".next", "static"));
    const leaked = bundles.filter((file) => {
      const text = readFileSync(file, "utf-8");
      return text.includes(TOKEN) || text.includes(SECRET);
    });
    check("secrets: not in any browser bundle", bundles.length > 0 && leaked.length === 0, leaked.join(", "));
    const pages = await Promise.all(["/", "/blog", "/blog/evidence-first-hiring", "/for-recruiters"].map((route) => html(route)));
    check("secrets: not in any page", pages.every((p) => !p.text.includes(TOKEN) && !p.text.includes(SECRET)));
    check("no script errors on the way", errors.length === 0, errors.join(" | "));
    await context.close();

    // A phone.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const small = await phone.newPage();
    await small.goto(WEB);
    check("phone: the Studio's headline fits", (await headline(small)) === REPUBLISHED_TITLE && (await noOverflow(small)));
    await small.goto(`${WEB}/blog/evidence-first-hiring`);
    check("phone: an article fits", await noOverflow(small));
    await small.screenshot({ path: path.join(SHOTS, "marketing-article-phone.png"), fullPage: true });
    await phone.close();

    // Leave the site as the other journeys expect it: no CMS content.
    await lake("/__reset", {});
    await webhook();
    const reset = await browser.newContext();
    const after = await reset.newPage();
    await after.goto(WEB);
    check("reset: back to the built-in copy", (await headline(after)) === BUILT_IN_TITLE && (await after.getByText("Does Hirvello post a job without asking me?").count()) === 0);
    // The static pages are regenerated on their next visit: visit them now, so the pages kept in frontend/.next (which
    // E2E_SKIP_BUILD reuses) hold the built-in copy again, not this journey's.
    await after.goto(`${WEB}/for-recruiters`);
    check("reset: static pages are back to the built-in copy", (await headline(after)) === "A workspace that keeps every candidate informed.", await headline(after));
    await after.goto(`${WEB}/blog`);
    check("reset: the blog is empty again", await after.getByText("The first articles are on their way.").isVisible());
    await after.goto(`${WEB}/business`);
    check("reset: Business HQ is back to the built-in copy", await after.getByRole("heading", { name: "Different needs. One connected platform." }).isVisible());
    for (const route of ["/pricing", "/sitemap.xml"]) await html(route);
    await reset.close();
  }

  return { marketing };
}
