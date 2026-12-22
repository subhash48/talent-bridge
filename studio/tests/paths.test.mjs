// Where documents appear on the website, and the device preview's links (configuration/paths.ts).
import assert from "node:assert/strict";
import test from "node:test";

const { documentPath, previewLink, fitScale, DEVICES } = await import("../configuration/paths.ts");

test("each kind of document has its path, and nothing unsafe becomes one", () => {
  assert.equal(documentPath({ _type: "homePage" }), "/");
  assert.equal(documentPath({ _type: "pricingPage" }), "/pricing");
  assert.equal(documentPath({ _type: "post", slug: { current: "evidence-first-hiring" } }), "/blog/evidence-first-hiring");
  assert.equal(documentPath({ _type: "post", slug: { current: "../admin" } }), null);
  assert.equal(documentPath({ _type: "landingPage", slug: { current: "spring-hiring" } }), "/spring-hiring");
  assert.equal(documentPath({ _type: "routeSeo", route: "/about" }), "/about");
  assert.equal(documentPath({ _type: "siteSettings" }), null);
  assert.equal(documentPath(null), null);
});

test("a preview link goes through the website's draft-mode check, to a path on the site only", () => {
  const link = new URL(previewLink("https://www.hirvello.com", "s3cret", "/for-recruiters"));
  assert.equal(link.origin + link.pathname, "https://www.hirvello.com/api/draft-mode/enable");
  assert.equal(link.searchParams.get("sanity-preview-secret"), "s3cret");
  assert.equal(link.searchParams.get("sanity-preview-pathname"), "/for-recruiters");
  assert.equal(new URL(previewLink("https://www.hirvello.com", "s", "//evil.example")).searchParams.get("sanity-preview-pathname"), "/");
});

test("devices are desktop, tablet and phone, scaled down to fit and never up", () => {
  assert.deepEqual(DEVICES.map((device) => device.id), ["desktop", "tablet", "mobile"]);
  assert.equal(fitScale(1280, 640), 0.5);
  assert.equal(fitScale(390, 1200), 1);
  assert.equal(fitScale(390, 0), 1);
});
