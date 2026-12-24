// The evidence demo (schemas/evidence.ts): the product's own statuses, no score, quotes taken from the résumé itself.
import assert from "node:assert/strict";
import test from "node:test";

const { EVIDENCE_STATUSES, evidenceFields, inResume, soundsLikeScore } = await import("../schemas/evidence.ts");
const { HOME_BUILT_INS, SECTION_TYPES } = await import("../schemas/sections.ts");
const { homePageInitial, recruitersPageInitial } = await import("../configuration/initial-content.ts");
const { schemaTypes } = await import("../schemas/index.ts");

const byName = new Map(schemaTypes.map((type) => [type.name, type]));
const requirementFields = evidenceFields.find((field) => field.name === "requirements").of[0].fields;
const fieldOf = (name) => requirementFields.find((field) => field.name === name);

/** The custom checks a field's validation adds, run with a value and a context, as the Studio would. */
function customChecks(field) {
  const checks = [];
  const rule = new Proxy({}, { get: (_, key) => (key === "custom" ? (check) => (checks.push(check), rule) : () => rule) });
  field.validation(rule);
  return (value, context) => checks.map((check) => check(value, context)).find((result) => result !== true) ?? true;
}

test("the statuses are the product's five, in its own words", () => {
  assert.deepEqual(EVIDENCE_STATUSES.map((status) => status.value), ["evidenced", "partially_evidenced", "related", "needs_verification", "not_evidenced"]);
  assert.deepEqual(EVIDENCE_STATUSES.map((status) => status.title), ["Shown", "Partly shown", "Related experience", "Worth clarifying", "Not shown"]);
});

test("a note can't read like a score, a rank or a rating", () => {
  for (const note of ["Score: 8", "92% match", "Ranked first of ten", "3 out of 5", "4/5", "Five stars", "scored highly", "Rated 4"]) assert.ok(soundsLikeScore(note), note);
  for (const note of ["Led work using it.", "Used in production.", "Listed as a skill, but not described in use.", "Not shown directly. Related experience is: Figma (design tools, like Adobe XD). A person decides whether it transfers."]) {
    assert.equal(soundsLikeScore(note), false, note);
  }
  const check = customChecks(fieldOf("note"));
  assert.match(String(check("A 90% fit")), /never scores/);
  assert.equal(check("Used professionally."), true);
});

test("a quote is one of the résumé's lines, and its highlighted words are in it", () => {
  const demo = { resume: [{ heading: "Experience", lines: ["Led the design system used by four product teams.", "Ran UX research interviews."] }] };
  assert.ok(inResume(demo, "Led the design system used by four product teams."));
  assert.ok(inResume(demo, "  Ran  UX research interviews. "));
  assert.equal(inResume(demo, "Led the design system"), false);
  assert.equal(inResume(undefined, "Anything"), false);

  // The requirement sits at layout[_key=s].requirements[_key=r]: the quote finds the résumé three steps up.
  const document = { layout: [{ _key: "s", _type: "evidenceSection", ...demo, requirements: [{ _key: "r" }] }] };
  const path = ["layout", { _key: "s" }, "requirements", { _key: "r" }, "quote"];
  const quote = customChecks(fieldOf("quote"));
  assert.equal(quote("Ran UX research interviews.", { document, path }), true);
  assert.match(String(quote("Ran user interviews.", { document, path })), /isn't one of the résumé's lines/);
  // On a page of its own (homePage.evidence) the same rule finds it.
  assert.equal(quote("Ran UX research interviews.", { document: { evidence: demo }, path: ["evidence", "requirements", { _key: "r" }, "quote"] }), true);

  const match = customChecks(fieldOf("match"));
  assert.equal(match("UX research", { parent: { quote: "Ran UX research interviews." } }), true);
  assert.match(String(match("user research", { parent: { quote: "Ran UX research interviews." } })), /aren't in the passage/);
  assert.match(String(match("UX research", { parent: {} })), /passage first/);
});

test("the demo is a page builder section, a home page section and a part of For recruiters", () => {
  assert.ok(SECTION_TYPES.includes("evidenceSection"));
  const section = byName.get("evidenceSection").fields.map((field) => field.name);
  assert.ok(section.includes("requirements") && section.includes("hidden") && section.includes("appearance"));
  assert.ok(HOME_BUILT_INS.some((option) => option.value === "evidence"));
  for (const page of ["homePage", "recruitersPage"]) assert.equal(byName.get(page).fields.find((field) => field.name === "evidence")?.type, "evidenceDemo", page);
  // The home page hides it in its layout; For recruiters has a switch of its own.
  const hidden = byName.get("evidenceDemo").fields.find((field) => field.name === "hidden").hidden;
  assert.equal(hidden({ document: { _type: "homePage" } }), true);
  assert.equal(hidden({ document: { _type: "recruitersPage" } }), false);
});

test("new pages start with the demo's words and the built-in sample", () => {
  const layout = homePageInitial.layout.map((item) => item.section);
  assert.equal(layout[layout.indexOf("howItWorks") + 1], "evidence");
  for (const evidence of [homePageInitial.evidence, recruitersPageInitial.evidence]) {
    assert.ok(evidence.title.includes(evidence.accent));
    assert.equal(evidence.requirements, undefined);
    assert.ok(evidence.intro.length <= 240);
  }
});
