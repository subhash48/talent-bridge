// The page builder (schemas/sections.ts): predefined sections only, each hideable, buttons to approved pages only.
import assert from "node:assert/strict";
import test from "node:test";

const { SECTION_TYPES, sectionsField, ctaLink } = await import("../schemas/sections.ts");
const { APPROVED_DESTINATIONS, isApprovedDestination } = await import("../configuration/destinations.ts");
const { schemaTypes } = await import("../schemas/index.ts");

const byName = new Map(schemaTypes.map((type) => [type.name, type]));

test("every section is a registered type with Hide and Appearance", () => {
  for (const name of SECTION_TYPES) {
    const type = byName.get(name);
    assert.ok(type, `${name} is registered`);
    const fields = type.fields.map((field) => field.name);
    assert.ok(fields.includes("hidden") && fields.includes("appearance"), `${name} can be hidden and styled`);
  }
});

test("a page builder field offers the sections and reusable blocks, nothing else", () => {
  const field = sectionsField("sections", "Sections");
  assert.deepEqual(field.of.map((member) => member.type), [...SECTION_TYPES, "reusableSection"]);
});

test("the appearance choices are fixed lists", () => {
  for (const field of byName.get("sectionAppearance").fields) assert.ok(field.options?.list?.length, `${field.name} is a fixed choice`);
});

test("buttons lead to approved pages only: no address can be typed", () => {
  const page = ctaLink.fields.find((field) => field.name === "page");
  assert.equal(page.type, "string");
  assert.deepEqual(page.options.list.map((option) => option.value), APPROVED_DESTINATIONS.map((destination) => destination.value));
  assert.ok(!ctaLink.fields.some((field) => field.type === "url"), "no URL field");
  assert.equal(isApprovedDestination("https://evil.example"), false);
  assert.equal(isApprovedDestination("/pricing"), true);
  for (const { value } of APPROVED_DESTINATIONS) assert.ok(value === "demo" || (value.startsWith("/") && !value.startsWith("//")), value);
});

test("a testimonial can't be published without the person's recorded permission", async () => {
  const { testimonial } = await import("../schemas/testimonial.ts");
  const consent = testimonial.fields.find((field) => field.name === "consent");
  assert.equal(consent.type, "boolean");
  assert.ok(testimonial.fields.some((field) => field.name === "consentRecord") && testimonial.fields.some((field) => field.name === "consentDate"));
  const section = byName.get("testimonialsSection");
  assert.equal(section.fields.find((field) => field.name === "testimonials").of[0].options.filter, "consent == true");
});

test("a section's animation: the old choices still mean what they did, and the new ones are fixed lists", () => {
  const fields = new Map(byName.get("sectionAppearance").fields.map((field) => [field.name, field]));
  const values = (name) => fields.get(name).options.list.map((choice) => choice.value);
  // Sections saved before (none, rise) keep their meaning.
  assert.ok(values("motion").includes("none") && values("motion").includes("rise"));
  assert.deepEqual(values("motionDirection"), ["below", "left", "right"]);
  assert.deepEqual(values("motionSequence"), ["stagger", "together"]);
  assert.deepEqual(values("motionIntensity"), ["site", "subtle", "standard", "expressive"]);
  // The extra choices only show once the section moves at all.
  assert.equal(fields.get("motionSequence").hidden({ parent: { motion: "none" } }), true);
  assert.equal(fields.get("motionSequence").hidden({ parent: {} }), true);
  assert.equal(fields.get("motionSequence").hidden({ parent: { motion: "fade" } }), false);
  assert.equal(fields.get("motionDirection").hidden({ parent: { motion: "fade" } }), true);
  assert.equal(fields.get("motionDirection").hidden({ parent: { motion: "rise" } }), false);
});
