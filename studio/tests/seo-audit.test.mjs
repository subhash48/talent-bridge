// The SEO Manager's audit (configuration/seo-audit.ts): what it flags, and that it never calls itself a ranking.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { auditSite, latestVersions, searchSnippet } = await import("../configuration/seo-audit.ts");

const options = { now: "2026-12-22T12:00:00Z", siteOrigin: "https://www.hirvello.com", defaultDescription: "Talent is everywhere. Hirvello finds the real ones." };
const image = (alt) => ({ _type: "image", asset: { _ref: "image-abc-1200x630-png" }, ...(alt === undefined ? {} : { alt }) });
const hero = (title, extra = {}) => ({ _type: "heroSection", _key: title, title, ...extra });
const codes = (page) => page.issues.map((issue) => issue.code);
const find = (result, id) => result.pages.find((page) => page.id === id);

test("the latest version is the draft where there is one", () => {
  const versions = latestVersions([
    { _id: "landing-a", _type: "landingPage", title: "Published" },
    { _id: "drafts.landing-a", _type: "landingPage", title: "Draft" },
    { _id: "drafts.landing-b", _type: "landingPage", title: "New" },
  ]);
  assert.equal(versions.find((doc) => doc._id === "landing-a").title, "Draft");
  assert.equal(versions.find((doc) => doc._id === "landing-a")._published, true);
  assert.equal(versions.find((doc) => doc._id === "landing-b")._published, false);
});

test("missing and overlong metadata, built-in fallbacks and noindex", () => {
  const result = auditSite(
    [
      { _id: "homePage", _type: "homePage" },
      { _id: "landing-a", _type: "landingPage", slug: { current: "spring-hiring" }, sections: [hero("Spring hiring")], seo: { title: "x".repeat(70), noIndex: true } },
      { _id: "post-a", _type: "post", title: "A post", publishedAt: "2026-12-01", body: [] },
    ],
    options,
  );
  assert.deepEqual(codes(find(result, "homePage")).sort(), ["built-in-description", "built-in-title"]);
  assert.ok(codes(find(result, "landing-a")).includes("title-long"));
  assert.ok(codes(find(result, "landing-a")).includes("no-description"));
  assert.ok(codes(find(result, "landing-a")).includes("noindex"));
  assert.ok(codes(find(result, "post-a")).includes("no-description"));
  assert.equal(find(result, "post-a").title, "A post · Hirvello");
});

test("duplicate titles and descriptions across pages", () => {
  const seo = { title: "Hire faster with Hirvello today", description: "One description that two pages share, word for word, by mistake." };
  const result = auditSite(
    [
      { _id: "landing-a", _type: "landingPage", slug: { current: "a" }, sections: [hero("A")], seo },
      { _id: "landing-b", _type: "landingPage", slug: { current: "b" }, sections: [hero("B")], seo },
    ],
    options,
  );
  for (const id of ["landing-a", "landing-b"]) {
    assert.ok(codes(find(result, id)).includes("duplicate-title"));
    assert.ok(codes(find(result, id)).includes("duplicate-description"));
  }
  assert.match(find(result, "landing-a").issues.find((issue) => issue.code === "duplicate-title").message, /\/b/);
});

test("pictures without alternative text, wherever they are", () => {
  const result = auditSite(
    [{ _id: "landing-a", _type: "landingPage", slug: { current: "a" }, sections: [hero("A", { image: image("") }), { _type: "gallerySection", images: [image("Team"), image()] }] }],
    options,
  );
  const issue = find(result, "landing-a").issues.find((i) => i.code === "missing-alt");
  assert.match(issue.message, /^2 pictures/);
  assert.equal(issue.level, "critical");
});

test("heading structure: one H1 on a landing page, no skipped levels in an article", () => {
  const result = auditSite(
    [
      { _id: "landing-a", _type: "landingPage", slug: { current: "a" }, sections: [{ _type: "faqSection" }, hero("A"), hero("B")] },
      {
        _id: "post-a",
        _type: "post",
        title: "A post",
        slug: { current: "a-post" },
        publishedAt: "2026-12-01",
        body: [
          { _type: "block", style: "h2", children: [{ text: "Why" }] },
          { _type: "block", style: "h4", children: [{ text: "Detail" }] },
          { _type: "block", style: "h3", children: [{ text: "" }] },
        ],
      },
    ],
    options,
  );
  assert.ok(codes(find(result, "landing-a")).includes("no-h1"));
  assert.ok(codes(find(result, "landing-a")).includes("many-h1"));
  assert.ok(codes(find(result, "post-a")).includes("heading-skip"));
  assert.ok(codes(find(result, "post-a")).includes("empty-heading"));
});

test("broken internal links, unpublished targets and http links", () => {
  const link = (href) => ({ _type: "block", style: "normal", markDefs: [{ _type: "link", _key: href, href }], children: [{ text: "x" }] });
  const result = auditSite(
    [
      { _id: "landing-live", _type: "landingPage", slug: { current: "live" }, sections: [hero("Live")] },
      { _id: "post-future", _type: "post", title: "Later", slug: { current: "later" }, publishedAt: "2027-01-01" },
      {
        _id: "post-a",
        _type: "post",
        title: "A post",
        slug: { current: "a-post" },
        publishedAt: "2026-12-01",
        body: [link("/pricing"), link("/live"), link("/jobs/123"), link("/gone-page"), link("/blog/later"), link("http://example.com"), link("/about/team/x")],
      },
      { _id: "landing-b", _type: "landingPage", slug: { current: "b" }, sections: [hero("B", { primaryCta: { _type: "ctaLink", label: "Read", kind: "post", post: { _ref: "post-future" } } })] },
    ],
    options,
  );
  const messages = find(result, "post-a").issues.map((issue) => issue.message).join("\n");
  assert.match(messages, /\/gone-page/);
  assert.match(messages, /\/blog\/later/, "an article that isn't live yet is a broken link today");
  assert.match(messages, /http:\/\/example\.com/);
  assert.match(messages, /\/about\/team\/x, which the Studio can't check/);
  assert.doesNotMatch(messages, /\/pricing|\/live,|\/jobs\/123/);
  assert.ok(codes(find(result, "landing-b")).includes("broken-link"));
});

test("worst problems first, and counts by level", () => {
  const result = auditSite([{ _id: "homePage", _type: "homePage" }, { _id: "landing-a", _type: "landingPage", sections: [] }], options);
  assert.equal(result.pages[0].id, "landing-a", "no address and no title come first");
  assert.ok(result.counts.critical >= 2);
});

test("search previews cut text the way results usually do, at desktop and phone widths", () => {
  const input = { title: "T".repeat(90), description: "D".repeat(200), path: "/blog/a-post", origin: "https://www.hirvello.com" };
  const desktop = searchSnippet(input, "desktop");
  const mobile = searchSnippet(input, "mobile");
  assert.equal(desktop.title.length, 60);
  assert.equal(mobile.title.length, 78);
  assert.equal(desktop.description.length, 158);
  assert.equal(mobile.description.length, 120);
  assert.equal(desktop.address, "https://www.hirvello.com › blog › a-post");
});

test("the SEO Manager never presents its findings as a score or a ranking", () => {
  const tool = readFileSync(new URL("../tools/SeoManagerTool.tsx", import.meta.url), "utf8");
  assert.match(tool, /not a ranking/i);
  assert.doesNotMatch(tool, /seo score|\bscore\b.*\/ ?100|rank(ed|ing) #/i);
});
