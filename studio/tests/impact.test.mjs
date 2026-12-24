// What a site-wide change affects (configuration/impact.ts).
import assert from "node:assert/strict";
import test from "node:test";

const { affectedPages, isSiteWide, presentationLink, WEBSITE_PAGES } = await import("../configuration/impact.ts");

test("design, navigation and site settings reach every marketing page and every landing page", () => {
  const pages = affectedPages("designSettings", [
    { _id: "landing-a", _type: "landingPage", title: "Spring hiring", slug: { current: "spring-hiring" } },
    { _id: "post-a", _type: "post", title: "A post", slug: { current: "a-post" } },
  ]);
  assert.equal(pages.length, WEBSITE_PAGES.length + 1);
  assert.deepEqual(pages.at(-1), { title: "Spring hiring", path: "/spring-hiring" });
});

test("a reusable section reaches only the pages that place it, each once", () => {
  const pages = affectedPages("sectionBlock", [
    { _id: "recruitersPage", _type: "recruitersPage" },
    { _id: "landing-a", _type: "landingPage", title: "Spring", slug: { current: "spring" } },
    { _id: "landing-a", _type: "landingPage", title: "Spring", slug: { current: "spring" } },
    { _id: "post-a", _type: "post", title: "A post", slug: { current: "a-post" } },
  ]);
  assert.deepEqual(pages.map((page) => page.path), ["/for-recruiters", "/spring", "/blog/a-post"]);
});

test("which types are site-wide, and the preview link", () => {
  assert.equal(isSiteWide("navigation"), true);
  assert.equal(isSiteWide("post"), false);
  assert.equal(presentationLink("/for-recruiters"), "/presentation?preview=%2Ffor-recruiters");
  assert.equal(presentationLink("javascript:alert(1)"), "/presentation?preview=%2F");
});
