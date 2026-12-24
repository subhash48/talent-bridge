// The evidence demo (lib/evidence-demo.ts): a real keyword filter on the résumé shown, and the editor's sample checked.
import assert from "node:assert/strict";
import test from "node:test";

const { BUILT_IN_SAMPLE, keywordFound, keywordIn, readings, usableSample } = await import("../lib/evidence-demo.ts");

test("the built-in sample: a keyword filter finds 2 of 5 words, and the evidence engine's statuses", () => {
  const found = Object.fromEntries(BUILT_IN_SAMPLE.requirements.map((requirement) => [requirement.label, keywordFound(BUILT_IN_SAMPLE, requirement.keyword)]));
  // "design system" and "UX research" are written differently from the job's words; Prototyping is only listed.
  assert.deepEqual(found, { Figma: true, "Design systems": false, "User research": false, Prototyping: true, "Adobe XD": false });
  const totals = readings(BUILT_IN_SAMPLE);
  assert.equal(totals.keywords, 2);
  assert.equal(totals.total, 5);
  assert.deepEqual(totals.statuses, { evidenced: 3, partially_evidenced: 1, related: 1, needs_verification: 0, not_evidenced: 0 });
});

test("every quoted passage is a line of the résumé, and every highlighted word is in its passage", () => {
  const lines = BUILT_IN_SAMPLE.resume.flatMap((section) => section.lines);
  for (const requirement of BUILT_IN_SAMPLE.requirements) {
    assert.ok(lines.includes(requirement.quote), `${requirement.label}'s passage is in the résumé`);
    assert.ok(requirement.quote.toLowerCase().includes(requirement.match.toLowerCase()), `${requirement.label}'s words are in its passage`);
  }
  // The product never scores anyone: no number out of anything, no percentage match, in what the demo says.
  for (const requirement of BUILT_IN_SAMPLE.requirements) assert.doesNotMatch(requirement.note, /score|\d+\s*%|\d+\s*\/\s*\d+/i);
});

test("a keyword filter matches whole words and phrases, ignoring case, and nothing else", () => {
  assert.deepEqual(keywordIn("Figma, Sketch, Prototyping", "figma"), [0, 5]);
  assert.equal(keywordIn("Led the design system used by four teams", "design systems"), null);
  assert.deepEqual(keywordIn("Built design   systems at scale", "Design systems"), [6, 22]);
  assert.equal(keywordIn("JavaScript and TypeScript", "Java"), null);
  assert.equal(keywordIn("Wrote C++ daily", "C++") !== null, true);
  assert.equal(keywordIn("anything", "   "), null);
  assert.equal(keywordIn("a.b", "."), null);
});

test("the editor's sample is used whole when it's usable, otherwise the built-in one", () => {
  assert.equal(usableSample(null), BUILT_IN_SAMPLE);
  assert.equal(usableSample({ role: "Barista" }), BUILT_IN_SAMPLE);
  const edited = usableSample({
    role: "Barista",
    resume: [{ heading: "Experience", lines: ["Made 300 coffees a day at a busy café.", "  "] }, { heading: "", lines: ["dropped"] }],
    requirements: [
      { _key: "a", label: "Espresso", status: "evidenced", note: "Used professionally.", quote: "Made 300 coffees a day at a busy café.", match: "coffees" },
      { _key: "b", label: "Latte art", importance: "preferred", status: "not_evidenced", note: "Not found in what the applicant provided." },
      { _key: "c", label: "Rated 9/10", status: "great", note: "Not a status the product has." },
    ],
  });
  assert.equal(edited.role, "Barista");
  assert.equal(edited.applicant, "Applicant A");
  assert.deepEqual(edited.resume, [{ heading: "Experience", lines: ["Made 300 coffees a day at a busy café."] }]);
  assert.deepEqual(edited.requirements.map((requirement) => [requirement.label, requirement.importance, requirement.keyword, requirement.status]), [
    ["Espresso", "required", "Espresso", "evidenced"],
    ["Latte art", "preferred", "Latte art", "not_evidenced"],
  ]);
  assert.equal(edited.requirements[1].quote, undefined);
  // One usable requirement isn't a comparison: the built-in sample instead.
  assert.equal(usableSample({ role: "Barista", resume: [{ heading: "Skills", lines: ["Espresso"] }], requirements: [{ label: "Espresso", status: "evidenced", note: "Listed." }] }), BUILT_IN_SAMPLE);
});

test("the Studio's evidence demo reaches the website: home page, For recruiters and the page builder", async () => {
  const { HOME_PAGE_QUERY, RECRUITERS_PAGE_QUERY, LANDING_PAGE_QUERY } = await import("../lib/cms/queries.ts");
  const { visibleSections } = await import("../lib/cms/sections.ts");
  const sample = "requirements[]{_key, label, importance, keyword, status, note, quote, match}";
  assert.match(HOME_PAGE_QUERY, /evidence\{eyebrow, title, accent, intro, role, applicant, resume\[\]\{heading, lines\}/);
  assert.match(RECRUITERS_PAGE_QUERY, /evidence\{hidden, eyebrow/);
  for (const query of [HOME_PAGE_QUERY, RECRUITERS_PAGE_QUERY, LANDING_PAGE_QUERY]) assert.ok(query.includes(sample));
  const shown = visibleSections([{ _key: "e", _type: "evidenceSection", role: "Product Designer" }, { _key: "h", _type: "evidenceSection", hidden: true }]);
  assert.deepEqual(shown.map((section) => section.path), ["e"]);
});

test("the Studio starts the demo's words where the website's are, and For recruiters can hide it", async () => {
  const { EVIDENCE_DEFAULTS, RECRUITER_EVIDENCE_DEFAULTS } = await import("../lib/evidence-demo.ts");
  const { homePageInitial, recruitersPageInitial } = await import("../../studio/configuration/initial-content.ts");
  assert.deepEqual(homePageInitial.evidence, EVIDENCE_DEFAULTS);
  const { hidden, ...recruiters } = recruitersPageInitial.evidence;
  assert.equal(hidden, false);
  assert.deepEqual(recruiters, RECRUITER_EVIDENCE_DEFAULTS);
});
