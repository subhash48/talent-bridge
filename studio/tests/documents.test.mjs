// The website's singletons and the documents the Administration tool creates (configuration/documents.ts).
import assert from "node:assert/strict";
import test from "node:test";

const { SINGLETONS, PAGE_SINGLETONS, everyArrayObjectKeyed, initialDocument, missingSingletons, singletonStatus } = await import("../configuration/documents.ts");
const { statesAPrice } = await import("../configuration/pricing.ts");
const { schemaTypes } = await import("../schemas/index.ts");

const strings = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);

test("every singleton has a schema type of its own name and starts from the website's copy", () => {
  const types = new Set(schemaTypes.map((type) => type.name));
  for (const singleton of SINGLETONS) {
    assert.ok(types.has(singleton.id), singleton.id);
    const doc = initialDocument(singleton);
    assert.equal(doc._id, singleton.id);
    assert.equal(doc._type, singleton.id);
    assert.ok(Object.keys(doc).length > 2, `${singleton.id} has content`);
    assert.ok(everyArrayObjectKeyed(doc), `${singleton.id}: every object in a list has a _key`);
  }
  // Hirvello's prices are the billing catalog's: the Pricing page's copy never states one. (The small business page's
  // made-up job post may mention a wage: that's an example, not a price.)
  for (const value of strings(initialDocument(SINGLETONS.find((singleton) => singleton.id === "pricingPage")))) {
    assert.equal(statesAPrice(value), false, `the pricing page states a price: ${value}`);
  }
  assert.deepEqual(PAGE_SINGLETONS.map((page) => page.route), ["/", "/for-recruiters", "/for-candidates", "/for-small-businesses", "/pricing"]);
});

test("only singletons with no document at all are created: a draft is someone's work", () => {
  const existing = new Set(["homePage", "drafts.homePage", "drafts.pricingPage", "recruitersPage"]);
  assert.equal(singletonStatus("homePage", existing), "publishedWithDraft");
  assert.equal(singletonStatus("pricingPage", existing), "draftOnly");
  assert.equal(singletonStatus("recruitersPage", existing), "published");
  assert.equal(singletonStatus("siteSettings", existing), "missing");
  assert.deepEqual(missingSingletons(existing).map((singleton) => singleton.id), ["candidatesPage", "smallBusinessPage", "siteSettings", "designSettings", "navigation"]);
});

test("the created document is a copy: editing it can't change the built-in copy", () => {
  const home = SINGLETONS[0];
  const doc = initialDocument(home);
  doc.hero.title = "changed";
  assert.notEqual(home.initial.hero.title, "changed");
  assert.equal(everyArrayObjectKeyed({ list: [{ a: 1 }] }), false);
});
