// Design & Branding's rules (configuration/design.ts): colours, contrast and fixed choices.
import assert from "node:assert/strict";
import test from "node:test";

const design = await import("../configuration/design.ts");
const { designSettings } = await import("../schemas/design.ts");

test("the approved design passes every contrast check", () => {
  assert.deepEqual(design.contrastProblems(design.DEFAULT_DESIGN), []);
  assert.deepEqual(design.contrastProblems({}), []);
});

test("contrast follows WCAG: black on white is 21:1, a colour on itself 1:1", () => {
  assert.equal(design.contrast("#000000", "#ffffff"), 21);
  assert.equal(design.contrast("#08636c", "#08636c"), 1);
  assert.ok(design.contrast("#ffffff", "#477781") >= 4.5, "white on the muted teal");
});

test("a pale brand colour or grey text on the page is caught, naming the pair", () => {
  const problems = design.contrastProblems({ brandColor: "#9fe3ea", textColor: "#b0b0b0" });
  const labels = problems.map((problem) => problem.label);
  assert.ok(labels.includes("Button text on the brand colour"));
  assert.ok(labels.includes("Body text on the page"));
  assert.ok(labels.includes("Teal headline words on the page"));
});

test("only six-digit hex colours count; anything else falls back to the default", () => {
  for (const bad of ["red", "#fff", "#08636c; background:url(x)", "url(javascript:1)", "#GGGGGG", 12]) assert.equal(design.isHex(bad), false, String(bad));
  assert.equal(design.effectiveColor({ brandColor: "red" }, "brandColor"), "#08636c");
  assert.equal(design.effectiveColor({}, "page"), design.DEFAULT_PAGE_BACKGROUND);
});

test("every design field is a colour, a fixed choice, or the review", () => {
  for (const field of designSettings.fields) {
    if (field.name === "review") continue;
    const fixed = Boolean(field.options?.list?.length);
    assert.ok(design.COLOR_FIELDS.includes(field.name) || fixed, `${field.name} is free-form`);
  }
});

test("Motion: every setting is a fixed choice, the defaults are among them, and nothing else validates", async () => {
  const fields = designSettings.fields.filter((field) => field.group === "motion");
  assert.deepEqual(fields.map((field) => field.name).sort(), Object.keys(design.MOTION_CHOICES).sort());
  for (const field of fields) {
    const values = field.options.list.map((choice) => choice.value);
    assert.ok(values.includes(design.DEFAULT_MOTION[field.name]), `${field.name}'s default is a choice`);
    assert.ok(design.isMotionChoice(field.name, undefined), "empty means the default");
    for (const bad of ["", "spin", "on;}", 1]) assert.equal(design.isMotionChoice(field.name, bad), false, `${field.name} refuses ${bad}`);
  }
  // A new Design & Branding document starts with the approved motion.
  assert.equal(designSettings.initialValue.motion, "on");
  assert.equal(designSettings.initialValue.previewMotion, "still");
});
