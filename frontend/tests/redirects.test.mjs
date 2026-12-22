// Redirects from the Studio (lib/cms/redirects.ts) and the Studio's rules for their old address.
import assert from "node:assert/strict";
import test from "node:test";

const { redirectTarget, isRedirectSource } = await import("../lib/cms/redirects.ts");

test("an old address goes to an approved destination, permanently unless said otherwise", () => {
  assert.deepEqual(redirectTarget({ toKind: "landing", toLanding: "spring-hiring-2027" }, "/spring-hiring"), { href: "/spring-hiring-2027", permanent: true });
  assert.deepEqual(redirectTarget({ toKind: "post", toPost: { slug: "new-title", live: true }, permanent: false }, "/blog/old-title"), { href: "/blog/new-title", permanent: false });
  assert.deepEqual(redirectTarget({ toKind: "page", toPage: "/pricing" }, "/old-pricing-offer"), { href: "/pricing", permanent: true });
});

test("unusable, outside or looping redirects are ignored", () => {
  assert.equal(redirectTarget(null, "/a"), null);
  assert.equal(redirectTarget({ toKind: "page", toPage: "https://evil.example" }, "/a"), null);
  assert.equal(redirectTarget({ toKind: "page", toPage: "demo" }, "/a"), null, "no redirect leaves the site");
  assert.equal(redirectTarget({ toKind: "landing", toLanding: "same" }, "/same"), null, "no loop");
  assert.equal(redirectTarget({ toKind: "post", toPost: { slug: "scheduled", live: false } }, "/blog/old"), null, "not to an article that isn't live");
  assert.equal(isRedirectSource("/spring-hiring"), true);
  assert.equal(isRedirectSource("/blog/old-title"), true);
  assert.equal(isRedirectSource("/recruiter/today"), false);
  assert.equal(isRedirectSource("//evil.example"), false);
});

