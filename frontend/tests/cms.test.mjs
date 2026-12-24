// The Marketing Studio's website side (lib/cms): falling back to the built-in copy, safe links and redirects,
// metadata, structured data, the sitemap and robots.txt, and the publish webhook's signature check.
import assert from "node:assert/strict";
import test from "node:test";

import { encodeSignatureHeader } from "@sanity/webhook";

// A configured CMS, as a deployment would have it, before the modules read the environment.
process.env.NEXT_PUBLIC_SANITY_PROJECT_ID = "abc123";
process.env.NEXT_PUBLIC_SANITY_DATASET = "production";
process.env.NEXT_PUBLIC_SITE_URL = "https://www.hirvello.com";

const { readCmsConfig, siteUrl } = await import("../lib/cms/config.ts");
const shape = await import("../lib/cms/shape.ts");
const { buildMetadata, canonicalUrl } = await import("../lib/cms/metadata.ts");
const { serializeJsonLd, faqJsonLd, organizationJsonLd, articleJsonLd } = await import("../lib/cms/json-ld.ts");
const { sitemapEntries, robotsRules, PUBLIC_PAGES } = await import("../lib/cms/sitemap.ts");
const { checkWebhook } = await import("../lib/cms/webhook.ts");

const IMAGE = { alt: "A team at a table", asset: { _id: "image-Tb9Ew8CXIwaY6R1kjMvI0uRR-2000x1200-jpg" } };

test("the CMS is off until a valid project id is set, and the site URL is always an https origin", () => {
  assert.equal(readCmsConfig({}).configured, false);
  assert.equal(readCmsConfig({ NEXT_PUBLIC_SANITY_PROJECT_ID: "abc123" }).configured, true);
  assert.equal(readCmsConfig({ NEXT_PUBLIC_SANITY_PROJECT_ID: "ABC 123!" }).configured, false);
  assert.equal(readCmsConfig({ NEXT_PUBLIC_SANITY_PROJECT_ID: "abc123", NEXT_PUBLIC_SANITY_DATASET: "../x" }).configured, false);
  assert.equal(readCmsConfig({ NEXT_PUBLIC_SANITY_PROJECT_ID: "abc123", SANITY_API_HOST: "javascript:x" }).apiHost, undefined);
  assert.equal(siteUrl({ NEXT_PUBLIC_SITE_URL: "https://www.hirvello.com/some/path/" }), "https://www.hirvello.com");
  assert.equal(siteUrl({ NEXT_PUBLIC_SITE_URL: "http://evil.example" }), "https://www.hirvello.com");
  assert.equal(siteUrl({ NEXT_PUBLIC_SITE_URL: "http://localhost:3100" }), "http://localhost:3100");
  assert.equal(siteUrl({}), "https://www.hirvello.com");
});

test("an editor's words replace the built-in copy only when they're usable", () => {
  assert.equal(shape.text("  New headline ", "Old"), "New headline");
  for (const empty of [undefined, null, "", "   "]) assert.equal(shape.text(empty, "Old"), "Old");
  const steps = [{ title: "a" }, { title: "b" }, { title: "c" }];
  const usable = (step) => shape.filled(step.title);
  assert.deepEqual(shape.list([{ title: "x" }, { title: "y" }, { title: "z" }], steps, usable, { exact: 3 }).map((s) => s.title), ["x", "y", "z"]);
  // Two steps where the layout has three pictures: the built-in three stay.
  assert.deepEqual(shape.list([{ title: "x" }, { title: "y" }], steps, usable, { exact: 3 }), steps);
  assert.deepEqual(shape.list([{ title: "x" }, { title: " " }, null], steps, usable, { min: 1 }).map((s) => s.title), ["x"]);
  assert.deepEqual(shape.list(null, ["a"], shape.filled), ["a"]);
});

test("FAQs need a question and an answer, and a question appears once", () => {
  const faqs = shape.usableFaqs([
    { _id: "1", question: " Is it free? ", answer: "Yes, during the beta." },
    { _id: "2", question: "is it free?", answer: "Duplicate." },
    { _id: "3", question: "No answer" },
    null,
  ]);
  assert.deepEqual(faqs, [{ id: "1", question: "Is it free?", answer: "Yes, during the beta." }]);
  assert.deepEqual(shape.paragraphs("One\nline.\n\nTwo."), ["One line.", "Two."]);
});

test("article links go to https, mailto or this site, and nowhere else", () => {
  assert.deepEqual(shape.safeLinkHref("https://example.com/a"), { href: "https://example.com/a", external: true });
  assert.deepEqual(shape.safeLinkHref("/for-recruiters"), { href: "/for-recruiters", external: false });
  assert.deepEqual(shape.safeLinkHref("mailto:business@hirvello.com"), { href: "mailto:business@hirvello.com", external: false });
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "http://example.com", "//evil.example", "/\\evil.example", "mailto:x", "", null]) {
    assert.equal(shape.safeLinkHref(bad), null, String(bad));
  }
  assert.equal(shape.documentPath({ _type: "post", slug: "hello-world" }), "/blog/hello-world");
  assert.equal(shape.documentPath({ _type: "post", slug: "../admin" }), null);
  assert.equal(shape.documentPath({ _type: "recruitersPage" }), "/for-recruiters");
  assert.equal(shape.documentPath({ _type: "faq" }), null);
});

test("preview redirects stay on this site", () => {
  assert.equal(shape.safeRedirectPath("/blog/a?x=1#y"), "/blog/a?x=1#y");
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "evil", "", null]) assert.equal(shape.safeRedirectPath(bad), "/", String(bad));
});

test("a headline's accent words are blue only where the headline has them", () => {
  assert.deepEqual(shape.accentLines("Talent is everywhere.\nFind the real ones.", "real ones."), [
    { before: "Talent is everywhere.", accent: "", after: "" },
    { before: "Find the ", accent: "real ones.", after: "" },
  ]);
  assert.deepEqual(shape.accentLines("Hire faster", "real ones."), [{ before: "Hire faster", accent: "", after: "" }]);
  assert.equal(shape.formatDate("2026-12-19T10:00:00Z"), "19 December 2026");
  assert.equal(shape.formatDate("not a date"), null);
});

test("metadata falls back to the page's own words and takes the Studio's when it has them", () => {
  const fallback = buildMetadata({ path: "/pricing", fallback: { title: "Pricing", description: "Free in beta." } });
  assert.equal(fallback.title, "Pricing");
  assert.equal(fallback.description, "Free in beta.");
  assert.equal(fallback.alternates.canonical, "https://www.hirvello.com/pricing");
  assert.equal(fallback.openGraph.images[0].url, "https://www.hirvello.com/opengraph-image");
  assert.equal(fallback.robots, undefined);

  const cms = buildMetadata({
    path: "/pricing",
    fallback: { title: "Pricing", description: "Free in beta." },
    seo: { title: "Hirvello pricing", description: "What it costs.", noIndex: true, socialImage: IMAGE, canonicalUrl: "https://www.hirvello.com/pricing-2" },
  });
  assert.deepEqual(cms.title, { absolute: "Hirvello pricing" });
  assert.equal(cms.description, "What it costs.");
  assert.equal(cms.alternates.canonical, "https://www.hirvello.com/pricing-2");
  assert.deepEqual(cms.robots, { index: false, follow: true });
  assert.match(cms.openGraph.images[0].url, /^https:\/\/cdn\.sanity\.io\/images\/abc123\/production\/Tb9Ew8CXIwaY6R1kjMvI0uRR-2000x1200\.jpg\?/);
  assert.equal(cms.openGraph.images[0].alt, "A team at a table");
  assert.equal(cms.twitter.card, "summary_large_image");

  // An unsafe canonical override is ignored: the page's own address stays canonical.
  assert.equal(canonicalUrl("/a", "javascript:alert(1)"), "https://www.hirvello.com/a");
  assert.equal(canonicalUrl("/", null), "https://www.hirvello.com/");
});

test("structured data can't break out of its script tag and only says what's true", () => {
  const json = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
  assert.ok(!json.includes("<"));
  assert.deepEqual(JSON.parse(json), { name: "</script><script>alert(1)</script>" });
  assert.equal(faqJsonLd([]), null);
  assert.equal(faqJsonLd([{ question: "Q?", answer: "A." }]).mainEntity[0].acceptedAnswer.text, "A.");
  const org = organizationJsonLd({ base: "https://www.hirvello.com", sameAs: ["https://linkedin.com/company/x", "javascript:x", null, "https://linkedin.com/company/x"] });
  assert.deepEqual(org.sameAs, ["https://linkedin.com/company/x"]);
  assert.ok(!("aggregateRating" in org) && !("review" in org));
  const article = articleJsonLd({ title: "T", description: "D", url: "https://www.hirvello.com/blog/t", base: "https://www.hirvello.com", publishedAt: "2026-12-01" });
  assert.equal(article["@type"], "BlogPosting");
  assert.equal(article.dateModified, "2026-12-01");
  assert.equal(article.author[0]["@type"], "Organization");
});

test("the sitemap lists public pages and published articles, never hidden pages or an empty blog", () => {
  const base = "https://www.hirvello.com";
  const empty = sitemapEntries(null, base);
  assert.equal(empty.length, PUBLIC_PAGES.length);
  assert.ok(!empty.some((entry) => entry.url.includes("/blog")));
  assert.ok(!empty.some((entry) => /hirvello\.com\/(recruiter|candidate|hire|login|api)(\/|$)/.test(entry.url)));

  const full = sitemapEntries(
    { posts: [{ slug: "first-post", updatedAt: "2026-12-01T00:00:00Z" }, { slug: "../bad" }], hidden: [{ _id: "candidatesPage" }, { _id: "x", route: "/pricing" }] },
    base,
  );
  const urls = full.map((entry) => entry.url);
  assert.ok(urls.includes("https://www.hirvello.com/blog") && urls.includes("https://www.hirvello.com/blog/first-post"));
  assert.ok(!urls.some((url) => url.includes("bad")));
  assert.ok(!urls.includes("https://www.hirvello.com/for-candidates") && !urls.includes("https://www.hirvello.com/pricing"));
});

test("the sitemap lists published landing pages, never a hidden one or one at a reserved address", () => {
  const base = "https://www.hirvello.com";
  const urls = sitemapEntries({ landings: [{ slug: "spring-hiring", updatedAt: "2026-12-20T00:00:00Z" }, { slug: "pricing" }, { slug: "recruiter" }, { slug: "Bad Slug" }] }, base).map((entry) => entry.url);
  assert.ok(urls.includes("https://www.hirvello.com/spring-hiring"));
  assert.equal(urls.filter((url) => url === "https://www.hirvello.com/pricing").length, 1, "the real Pricing page, once");
  assert.ok(!urls.some((url) => /\/recruiter$|Bad/.test(url)));
  assert.equal(sitemapEntries({ landings: [{ slug: "spring-hiring", updatedAt: "2026-12-20T00:00:00Z" }] }, base).at(-1).lastModified, "2026-12-20T00:00:00Z");
});

test("robots.txt opens the website, closes private areas, and closes preview deployments entirely", () => {
  const production = robotsRules("https://www.hirvello.com", "production");
  assert.equal(production.sitemap, "https://www.hirvello.com/sitemap.xml");
  for (const path of ["/api/", "/recruiter", "/candidate", "/hire", "/login"]) assert.ok(production.rules[0].disallow.includes(path), path);
  assert.deepEqual(robotsRules("https://www.hirvello.com", "preview").rules, [{ userAgent: "*", disallow: "/" }]);
  assert.ok(robotsRules("https://www.hirvello.com", undefined).rules[0].allow === "/");
});

test("the publish webhook needs a fresh, correct signature", async () => {
  const secret = "a-long-random-secret";
  const body = JSON.stringify({ _type: "post", _id: "abc" });
  const now = Date.now();
  const good = await encodeSignatureHeader(body, now, secret);
  assert.deepEqual(await checkWebhook(body, good, secret, now), { ok: true });
  assert.equal((await checkWebhook(body, good, "wrong-secret", now)).ok, false);
  assert.equal((await checkWebhook(`${body} `, good, secret, now)).ok, false); // body changed after signing
  assert.equal((await checkWebhook(body, null, secret, now)).ok, false);
  assert.equal((await checkWebhook(body, "t=abc,v1=xyz", secret, now)).ok, false);
  const old = await encodeSignatureHeader(body, now - 10 * 60 * 1000, secret);
  assert.deepEqual(await checkWebhook(body, old, secret, now), { ok: false, status: 401, reason: "stale signature" });
  assert.equal((await checkWebhook("x".repeat(70 * 1024), good, secret, now)).status, 413);
});

test("in preview, text keeps the invisible marker that makes it clickable, and comparisons ignore it", async () => {
  const { vercelStegaCombine } = await import("@vercel/stega");
  const mark = (value, path) => vercelStegaCombine(value, { origin: "sanity.io", href: `/intent/edit/id=homePage;path=${path}` });
  const title = mark("  The hiring agent that finds the\nreal ones.  ", "hero.title");
  const accent = mark("real ones.", "hero.accent");
  const marker = title.slice(shape.splitMarker(title).visible.length);
  assert.ok(marker.length > 10, "the test string carries a marker");

  // The accent is found despite both carrying markers, and the headline's marker survives on its first piece.
  const rows = shape.accentLines(title, accent);
  assert.deepEqual(rows.map((row) => [shape.clean(row.before), row.accent, row.after]), [["The hiring agent that finds the", "", ""], ["", "real ones.", ""]]);
  assert.ok(rows[0].before.endsWith(marker));

  // Trimming keeps the marker whole (it contains U+FEFF, which trim() would cut).
  assert.equal(shape.text(title, "fallback"), "The hiring agent that finds the\nreal ones." + marker);
  assert.equal(shape.text(mark("   ", "hero.title"), "fallback"), "fallback");
  assert.deepEqual(shape.lines(title).map(shape.clean), ["The hiring agent that finds the", "real ones."]);
  assert.ok(shape.lines(title).at(-1).endsWith(marker));
  assert.ok(shape.paragraphs(mark("One.\n\nTwo.", "answer")).at(-1).length > "Two.".length);

  // Duplicate questions are still caught, and structured data never carries a marker.
  const faqs = shape.usableFaqs([{ _id: "a", question: mark("Is it free?", "q1"), answer: "Yes." }, { _id: "b", question: mark("is it free?", "q2"), answer: "Yes." }]);
  assert.equal(faqs.length, 1);
  assert.equal(serializeJsonLd(faqJsonLd(faqs)).includes(marker.slice(0, 4)), false);
  assert.equal(JSON.parse(serializeJsonLd(faqJsonLd(faqs))).mainEntity[0].name, "Is it free?");
  const meta = buildMetadata({ path: "/", fallback: { title: "T", description: "D" }, seo: { title: mark("Hirvello", "seo.title") } });
  assert.equal(meta.title.absolute, "Hirvello");
});

test("a shared card can have its own title and description; the page type is one of four", async () => {
  const meta = buildMetadata({ path: "/spring", fallback: { title: "Spring", description: "D" }, seo: { title: "Spring hiring | Hirvello", description: "Search words.", socialTitle: "Hiring this spring?", socialDescription: "Card words." } });
  assert.equal(meta.title.absolute, "Spring hiring | Hirvello");
  assert.equal(meta.description, "Search words.");
  assert.equal(meta.openGraph.title, "Hiring this spring?");
  assert.equal(meta.openGraph.description, "Card words.");
  assert.equal(meta.twitter.title, "Hiring this spring?");
  const { webPageJsonLd } = await import("../lib/cms/json-ld.ts");
  assert.equal(webPageJsonLd({ type: "AboutPage", name: "About", url: "https://www.hirvello.com/a", base: "https://www.hirvello.com" })["@type"], "AboutPage");
  assert.equal(webPageJsonLd({ type: "Product", name: "X", url: "https://www.hirvello.com/x", base: "https://www.hirvello.com" })["@type"], "WebPage");
});

test("a short answer leads the answer, on the page and in the structured data alike", () => {
  const [faq] = shape.usableFaqs([{ _id: "a", question: "Is Hirvello free for candidates?", shortAnswer: "Yes, candidates never pay.", answer: "Finding and applying for jobs costs nothing." }]);
  assert.equal(faq.answer, "Yes, candidates never pay.\n\nFinding and applying for jobs costs nothing.");
  const [same] = shape.usableFaqs([{ _id: "b", question: "Q?", shortAnswer: "Yes.", answer: "Yes. And more detail." }]);
  assert.equal(same.answer, "Yes. And more detail.", "not repeated when the answer already starts with it");
});

test("an article's sources become its citations", () => {
  const article = articleJsonLd({ title: "T", description: "D", url: "https://www.hirvello.com/blog/t", base: "https://www.hirvello.com", sources: ["https://example.org/study"] });
  assert.deepEqual(article.citation, ["https://example.org/study"]);
  assert.equal(articleJsonLd({ title: "T", description: "D", url: "u", base: "https://www.hirvello.com" }).citation, undefined);
});
