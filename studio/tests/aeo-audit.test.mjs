// The AEO Manager's checks (configuration/aeo-audit.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { auditAeo, hasFigure, promiseIn, firstSentence } = await import("../configuration/aeo-audit.ts");
const now = "2026-12-22T12:00:00Z";
const codes = (result, id) => result.items.find((item) => item.id === id).issues.map((issue) => issue.code);

test("figures need sources; years and small numbers don't count", () => {
  assert.equal(hasFigure("Recruiters save 40% of their time."), true);
  assert.equal(hasFigure("Used by 250 teams."), true);
  assert.equal(hasFigure("Founded in 2026, with 3 founders."), false);
  assert.equal(hasFigure("Plain words only."), false);
});

test("promises are flagged for a check", () => {
  assert.equal(promiseIn("We guarantee a hire in a week."), "guarantee");
  assert.equal(promiseIn("The #1 hiring tool."), "#1");
  assert.equal(promiseIn("Get to the top of Google."), "top of Google");
  assert.equal(promiseIn("100% of candidates hear back."), "100%");
  assert.equal(promiseIn("A clear, honest update at each stage."), null);
  assert.equal(firstSentence("Yes, candidates never pay. More detail."), "Yes, candidates never pay.");
});

test("questions: short answers, length, sources, checks, duplicates and placement", () => {
  const long = `${"Hirvello keeps recruiters and candidates informed at every stage of hiring with updates ".repeat(3)}.`;
  const result = auditAeo(
    [
      { _id: "faq-a", _type: "faq", question: "Do candidates pay?", answer: long, reviewedAt: "2026-01-01" },
      { _id: "faq-b", _type: "faq", question: "Do candidates pay?", shortAnswer: "No.", answer: "No, candidates never pay, and 70% of them say so.", reviewedAt: "2026-12-01" },
      { _id: "faq-c", _type: "faq", question: "How fast is it", answer: "We guarantee a reply within a day.", sources: ["https://example.org"] },
      { _id: "homePage", _type: "homePage", faqs: [{ _ref: "faq-b" }] },
    ],
    { now },
  );
  assert.deepEqual(codes(result, "faq-a").sort(), ["duplicate-question", "no-short-answer", "not-placed", "stale"]);
  assert.ok(codes(result, "faq-b").includes("figure-without-source"));
  assert.ok(!codes(result, "faq-b").includes("not-placed"));
  assert.ok(codes(result, "faq-c").includes("promise"));
  assert.ok(codes(result, "faq-c").includes("never-checked"));
  assert.ok(codes(result, "faq-c").includes("not-a-question"));
  assert.equal(result.items[0].id, "faq-b", "a figure without a source comes first");
});

test("articles: takeaways, author, review date and sourced claims", () => {
  const result = auditAeo(
    [
      { _id: "post-a", _type: "post", title: "Hiring in 2026", body: [{ _type: "block", children: [{ text: "Teams answer 35 applications a week." }] }] },
      { _id: "post-b", _type: "post", title: "Clear updates", keyTakeaways: ["Updates at each stage."], author: { _ref: "author-a" }, reviewedAt: "2026-12-01", sources: ["https://example.org"], body: [] },
    ],
    { now },
  );
  assert.deepEqual(codes(result, "post-a").sort(), ["figure-without-source", "never-reviewed", "no-author", "no-takeaways"]);
  assert.deepEqual(codes(result, "post-b"), []);
});

test("the organization's own details", () => {
  const result = auditAeo([{ _id: "siteSettings", _type: "siteSettings", organizationName: "Hirvello" }], { now });
  assert.deepEqual(codes(result, "siteSettings").sort(), ["no-profiles", "no-summary"]);
});

test("the AEO Manager promises no citations or rankings", () => {
  const tool = readFileSync(new URL("../tools/AeoManagerTool.tsx", import.meta.url), "utf8");
  assert.match(tool, /can(&rsquo;|')t make any assistant quote/i);
  assert.doesNotMatch(tool, /\bscore\b/i);
});
