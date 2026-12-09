import assert from "node:assert/strict";
import test from "node:test";
import { externalHost, safeExternalUrl } from "../lib/external-url.ts";
import { formatPayRange, parseBoardQuery, SOURCE_TABS } from "../components/jobs/board.ts";

test("only https links with a real host and no credentials leave Hirvello", () => {
  assert.equal(safeExternalUrl("https://boards.greenhouse.io/acme/jobs/1"), "https://boards.greenhouse.io/acme/jobs/1");
  assert.equal(safeExternalUrl("  https://jobs.lever.co/beta/x/apply "), "https://jobs.lever.co/beta/x/apply");
  for (const bad of ["javascript:alert(1)", "http://jobs.lever.co/x", "data:text/html,hi", "https://user:pw@evil.example/", "https://localhost/x", "", null, "not a url"]) {
    assert.equal(safeExternalUrl(bad), null, String(bad));
  }
  assert.equal(externalHost("https://www.acme.com/careers"), "acme.com");
  assert.equal(externalHost("javascript:alert(1)"), null);
});

test("the board has a career-sites tab that survives its URL", () => {
  assert.equal(parseBoardQuery(new URLSearchParams("source=career_sites")).source, "career_sites");
  assert.equal(parseBoardQuery(new URLSearchParams("source=career-sites")).source, "career_sites");
  assert.deepEqual(SOURCE_TABS.map((tab) => tab.count), ["all", "recruiter", "small_business", "career_sites"]);
});

test("a career-site salary says only what its feed states", () => {
  assert.equal(formatPayRange(140000, 180000, "USD", null, { assume: false }), "$140k–$180k");
  assert.equal(formatPayRange(60000, 75000, "GBP", "year", { assume: false }), "£60k–£75k a year");
  assert.equal(formatPayRange(60000, 75000, null, "year", { assume: false }), null); // no currency: not shown
  assert.equal(formatPayRange(140000, 180000, "USD", null), "$140k–$180k a year"); // Hirvello's own default
});
