// The Pricing page's copy can't state a price: prices are the billing catalog's (configuration/pricing.ts). Plain Node: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { statesAPrice } from "../configuration/pricing.ts";

test("copy that states an amount of money is refused", () => {
  for (const text of ["Only $9.99 a month", "Pro is € 29", "49 USD per seat", "USD 149", "Just 19.99", "29/mo", "79 per month", "100 dollars"]) {
    assert.equal(statesAPrice(text), true, text);
  }
});

test("ordinary plan copy is fine, numbers included", () => {
  for (const text of [
    "AI help with your résumé, applications and interviews.",
    "Up to 5 jobs and 3 team members.",
    "1,000 AI credits a month for a busy team.",
    "Two months free when you pay yearly.",
    "Save 17% with annual billing.",
    "",
    undefined,
  ]) {
    assert.equal(statesAPrice(text), false, String(text));
  }
});

test("the Pricing page has no field for prices, limits or Stripe", () => {
  const schema = readFileSync(new URL("../schemas/pages.ts", import.meta.url), "utf8");
  const pricing = schema.slice(schema.indexOf("export const pricingPage"), schema.indexOf("export const siteSettings"));
  assert.ok(pricing.includes('name: "pricingPage"'));
  for (const word of ["price", "amount", "cents", "stripe", "credits:", "limit", "seats", "currency"]) {
    assert.ok(!new RegExp(`(name: |pricingCopy\\()"${word}`, "i").test(pricing), `a ${word} field`);
  }
  assert.ok(pricing.includes("statesAPrice") || schema.includes("statesAPrice(value)"), "every field checks for amounts");
});
