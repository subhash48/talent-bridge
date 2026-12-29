// The headers every response carries (lib/security-headers.ts, next.config.ts headers()).
import assert from "node:assert/strict";
import test from "node:test";

const { securityHeaders, studioOrigin, indexable } = await import("../lib/security-headers.ts");

const byName = (headers) => Object.fromEntries(headers.map(({ key, value }) => [key.toLowerCase(), value]));

test("production: the protective headers, and search engines may index", () => {
  const headers = byName(securityHeaders({ VERCEL_ENV: "production" }));
  assert.equal(headers["x-content-type-options"], "nosniff");
  assert.equal(headers["referrer-policy"], "strict-origin-when-cross-origin");
  assert.match(headers["strict-transport-security"], /^max-age=\d{8,}$/);
  assert.match(headers["permissions-policy"], /camera=\(self\)/, "a recorded application uses the camera, on this site's own pages only");
  assert.match(headers["permissions-policy"], /microphone=\(self\)/, "the voice assistant and recorded applications keep the microphone");
  assert.doesNotMatch(headers["permissions-policy"], /\*/, "nothing is opened to other origins or to framed pages");
  for (const feature of ["geolocation", "payment", "usb"]) assert.match(headers["permissions-policy"], new RegExp(`${feature}=\\(\\)`));
  assert.equal(headers["x-robots-tag"], undefined);
});

test("only this site and the Marketing Studio may frame a page", () => {
  assert.equal(byName(securityHeaders({}))["content-security-policy"], "frame-ancestors 'self' https://studio.hirvello.com");
  const custom = byName(securityHeaders({ NEXT_PUBLIC_SANITY_STUDIO_URL: "https://hirvello.sanity.studio/desk/" }));
  assert.equal(custom["content-security-policy"], "frame-ancestors 'self' https://hirvello.sanity.studio");
  assert.equal(studioOrigin({ NEXT_PUBLIC_SANITY_STUDIO_URL: "not a url" }), "https://studio.hirvello.com");
});

test("staging and previews tell search engines to stay out", () => {
  for (const env of [{ VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }, { HIRVELLO_NOINDEX: "true" }]) {
    assert.equal(indexable(env), false);
    assert.equal(byName(securityHeaders(env))["x-robots-tag"], "noindex, nofollow");
  }
  assert.equal(indexable({}), true, "a build outside Vercel is production unless told otherwise");
});
