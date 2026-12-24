// The page builder on the website (lib/cms/sections.ts, lib/cms/destinations.ts): what's shown, how, and where buttons go.
import assert from "node:assert/strict";
import test from "node:test";

process.env.NEXT_PUBLIC_SANITY_PROJECT_ID = "abc123";

const { visibleSections, appearanceOf, pricingCategory, columnsOf } = await import("../lib/cms/sections.ts");
const { resolveLink, DESTINATION_PATHS } = await import("../lib/cms/destinations.ts");
const { APPROVED_DESTINATIONS } = await import("../../studio/configuration/destinations.ts");
const { DEMO_BOOKING_URL } = await import("../lib/booking.ts");

test("the website resolves exactly the destinations the Studio offers", () => {
  assert.deepEqual([...DESTINATION_PATHS], APPROVED_DESTINATIONS.map((destination) => destination.value));
});

test("buttons go to approved pages and live articles only", () => {
  assert.deepEqual(resolveLink({ label: "See pricing", kind: "page", page: "/pricing" }), { href: "/pricing", label: "See pricing", external: false });
  assert.deepEqual(resolveLink({ label: "Book a demo", page: "demo" }), { href: DEMO_BOOKING_URL, label: "Book a demo", external: true });
  assert.equal(resolveLink({ label: "Evil", page: "https://evil.example" }), null);
  assert.equal(resolveLink({ label: "Evil", page: "javascript:alert(1)" }), null);
  assert.equal(resolveLink({ label: "", page: "/pricing" }), null);
  assert.equal(resolveLink({ label: "Read", kind: "post", post: { slug: "evidence-first-hiring", live: true } }).href, "/blog/evidence-first-hiring");
  assert.equal(resolveLink({ label: "Read", kind: "post", post: { slug: "scheduled", live: false } }), null, "a scheduled article isn't linked yet");
  assert.equal(resolveLink({ label: "Read", kind: "post", post: null }), null, "an unpublished article isn't linked");
  assert.equal(resolveLink({ label: "Spring", kind: "landing", landing: { slug: "spring-hiring" } }).href, "/spring-hiring");
  assert.equal(resolveLink({ label: "Bad", kind: "landing", landing: { slug: "../admin" } }), null);
});

test("hidden sections and unknown kinds are dropped; reusable blocks show the section they hold", () => {
  const shown = visibleSections([
    { _key: "a", _type: "heroSection", title: "Hi" },
    { _key: "b", _type: "featuresSection", hidden: true },
    { _key: "c", _type: "htmlEmbed", title: "<script>" },
    { _key: "d", _type: "reusableSection", block: { _id: "x", section: { _key: "inner", _type: "ctaSection", title: "Join" } } },
    { _key: "e", _type: "reusableSection", hidden: true, block: { section: { _type: "ctaSection" } } },
    { _key: "f", _type: "reusableSection", block: { section: { _type: "ctaSection", hidden: true } } },
    { _key: "g", _type: "reusableSection", block: null },
    null,
  ]);
  assert.deepEqual(shown.map((section) => [section._type, section.path]), [["heroSection", "a"], ["ctaSection", "d"]]);
});

test("appearance comes from the fixed choices; anything else is the default", () => {
  const still = { motion: "none", direction: "below", sequence: "stagger", intensity: "site" };
  // A section saved before the motion choices ("Rise in") keeps its meaning: move in from below, one part after another.
  assert.deepEqual(appearanceOf({ background: "brand", align: "center", width: "narrow", motion: "rise" }), {
    background: "brand",
    align: "center",
    width: "narrow",
    motion: "rise",
    direction: "below",
    sequence: "stagger",
    intensity: "site",
  });
  assert.deepEqual(appearanceOf({ motion: "zoom", motionDirection: "left", motionSequence: "together", motionIntensity: "subtle" }), {
    background: "page",
    align: "left",
    width: "standard",
    motion: "zoom",
    direction: "left",
    sequence: "together",
    intensity: "subtle",
  });
  assert.deepEqual(appearanceOf({ background: "url(x)", align: "justify;", width: 3, motion: "spin", motionDirection: "up", motionSequence: 2, motionIntensity: "max" }), {
    background: "page",
    align: "left",
    width: "standard",
    ...still,
  });
  assert.deepEqual(appearanceOf(undefined), { background: "page", align: "left", width: "standard", ...still });
  assert.equal(pricingCategory("smallBusiness"), "small_business");
  assert.equal(pricingCategory("anything"), "candidate");
  assert.equal(columnsOf(4, [2, 3, 4], 3), 4);
  assert.equal(columnsOf(9, [2, 3], 3), 3);
});

test("the home page keeps the approved order until an editor lays it out, then follows the layout", async () => {
  const { homeLayout, HOME_BUILT_INS } = await import("../lib/cms/sections.ts");
  assert.deepEqual(homeLayout(undefined).map((item) => item.id), [...HOME_BUILT_INS]);
  assert.deepEqual(homeLayout([]).map((item) => item.id), [...HOME_BUILT_INS]);
  const items = homeLayout([
    { _key: "c", _type: "builtInSection", section: "closing" },
    { _key: "n", _type: "ctaSection", title: "Spring offer" },
    { _key: "h", _type: "builtInSection", section: "howItWorks", hidden: true },
    { _key: "f", _type: "builtInSection", section: "faq" },
    { _key: "f2", _type: "builtInSection", section: "faq" },
    { _key: "x", _type: "builtInSection", section: "pricingTable" },
    { _key: "z", _type: "featuresSection", hidden: true },
  ]);
  // The evidence demo came after this layout was saved: it comes in where How it works is listed, hidden or not.
  assert.deepEqual(items.map((item) => (item.kind === "builtIn" ? item.id : item.section.title)), ["closing", "Spring offer", "evidence", "faq"]);
});

test("a newer home section comes in after the section it follows until the layout lists it", async () => {
  const { homeLayout } = await import("../lib/cms/sections.ts");
  const ids = (layout) => homeLayout(layout).map((item) => (item.kind === "builtIn" ? item.id : item.section.title));
  const saved = [
    { _key: "h", _type: "builtInSection", section: "howItWorks" },
    { _key: "a", _type: "builtInSection", section: "audiences" },
    { _key: "c", _type: "builtInSection", section: "closing" },
  ];
  assert.deepEqual(ids(saved), ["howItWorks", "evidence", "audiences", "closing"]);
  // Without the section it follows, it comes last.
  assert.deepEqual(ids(saved.slice(1)), ["audiences", "closing", "evidence"]);
  // Listed, it goes where the editor put it, and listed hidden, it isn't shown.
  assert.deepEqual(ids([...saved, { _key: "e", _type: "builtInSection", section: "evidence" }]), ["howItWorks", "audiences", "closing", "evidence"]);
  assert.deepEqual(ids([{ _key: "e", _type: "builtInSection", section: "evidence", hidden: true }, ...saved]), ["howItWorks", "audiences", "closing"]);
});

test("definitions: each term once, only with a short definition, as DefinedTerm structured data", async () => {
  const { usableDefinitions } = await import("../lib/cms/sections.ts");
  const { definedTermSetJsonLd } = await import("../lib/cms/json-ld.ts");
  const terms = usableDefinitions([
    { _id: "a", term: "Skills-based hiring", shortDefinition: "Hiring on what people can do, shown by their work.", sources: ["https://example.org/a", "http://bad.example"] },
    { _id: "b", term: "skills-based hiring", shortDefinition: "A duplicate." },
    { _id: "c", term: "No definition" },
    null,
  ]);
  assert.deepEqual(terms.map((term) => term._id), ["a"]);
  const data = definedTermSetJsonLd("Glossary", terms);
  assert.equal(data["@type"], "DefinedTermSet");
  assert.equal(data.hasDefinedTerm[0]["@type"], "DefinedTerm");
  assert.deepEqual(data.hasDefinedTerm[0].subjectOf, ["https://example.org/a"]);
  assert.equal(definedTermSetJsonLd("Glossary", []), null);
});

test("comparisons: 2 to 4 columns, one cell per column, rows need a criterion", async () => {
  const { comparisonTable } = await import("../lib/cms/sections.ts");
  const table = comparisonTable({
    columnTitles: ["Hirvello", "Spreadsheets"],
    rows: [{ _key: "r1", criterion: "Candidate updates", values: ["Automatic", "Manual", "extra"] }, { _key: "r2", criterion: "Shortlist", values: ["Yes"] }, { _key: "r3", values: ["x", "y"] }],
  });
  assert.deepEqual(table.columns, ["Hirvello", "Spreadsheets"]);
  assert.deepEqual(table.rows.map((row) => row.values), [["Automatic", "Manual"], ["Yes", ""]]);
  assert.equal(comparisonTable({ columnTitles: ["Only one"], rows: [{ criterion: "x", values: ["y"] }] }), null);
  assert.equal(comparisonTable({ columnTitles: ["A", "B"], rows: [] }), null);
});

test("a section's parts come in as its appearance says, in the order they appear", async () => {
  const { partMotion } = await import("../lib/cms/sections.ts");
  const look = (value) => appearanceOf(value);
  assert.deepEqual(partMotion(look({ motion: "none" }))(3), {});
  assert.deepEqual(partMotion(look(undefined))(0, "headline"), {});
  const rise = partMotion(look({ motion: "rise" }));
  assert.deepEqual(rise(0, "headline"), { "data-reveal": "rise" });
  assert.deepEqual(rise(2), { "data-reveal": "rise", style: { "--reveal-index": 2 } });
  assert.deepEqual(partMotion(look({ motion: "rise", motionDirection: "right" }))(1), { "data-reveal": "right", style: { "--reveal-index": 1 } });
  const unveil = partMotion(look({ motion: "unveil" }));
  assert.deepEqual(unveil(0, "headline"), { "data-reveal": "unveil" });
  assert.deepEqual(unveil(1), { "data-reveal": "rise", style: { "--reveal-index": 1 } });
  assert.deepEqual(partMotion(look({ motion: "fade", motionSequence: "together" }))(5), { "data-reveal": "fade" });
  // A page's opening section comes in as the page loads.
  assert.deepEqual(partMotion(look({ motion: "zoom" }), { onLoad: true })(1), { "data-enter": "zoom", style: { "--reveal-index": 1 } });
});

test("a home page section the editor made still says so; the others move as designed", async () => {
  const { homeLayout } = await import("../lib/cms/sections.ts");
  const items = homeLayout([
    { _key: "h", _type: "builtInSection", section: "howItWorks", motion: "none" },
    { _key: "a", _type: "builtInSection", section: "audiences", motion: "designed" },
    { _key: "p", _type: "builtInSection", section: "product", motion: "spin" },
    { _key: "e", _type: "builtInSection", section: "evidence", motion: "none" },
  ]);
  const moves = items.map((item) => [item.id, Boolean(item.still)]);
  assert.deepEqual(moves, [["howItWorks", true], ["audiences", false], ["product", false], ["evidence", true]]);
});
