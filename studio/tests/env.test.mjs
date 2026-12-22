// The Studio's settings (configuration/env.ts). Plain Node: npm test.
import assert from "node:assert/strict";
import test from "node:test";

const { loopbackApiHost } = await import("../configuration/env.ts");

test("a stand-in API is accepted only on this computer, over plain http", () => {
  assert.equal(loopbackApiHost("http://localhost:8480"), "http://localhost:8480");
  assert.equal(loopbackApiHost(" http://127.0.0.1:8400/ "), "http://127.0.0.1:8400");
  for (const value of [undefined, "", "https://api.sanity.io", "http://evil.example", "http://localhost.evil.example:80", "http://localhost:8480/v1", "javascript:alert(1)", "not a url"]) {
    assert.equal(loopbackApiHost(value), undefined, String(value));
  }
});
