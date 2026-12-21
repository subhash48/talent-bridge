// Plans and billing on the website (lib/billing/catalog.ts, services/billing.ts, services/api.ts): the prices the
// pricing page shows, how they're written, and which addresses a billing page may send someone to. The backend's
// test_billing_catalog.py checks catalog.json against the catalog checkout charges. Run with `npm test`.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  CATALOG,
  CATEGORY_SLUGS,
  addedFeatures,
  categoryFromSlug,
  annualSaving,
  annualSavingPercent,
  feature,
  formatPrice,
  limitLines,
  monthlyEquivalent,
  planByCode,
  plansFor,
} from "../lib/billing/catalog.ts";
import { ApiError, apiFetch } from "../services/api.ts";
import { isStripeUrl } from "../services/billing.ts";

const PRICES = {
  candidate: [0, 999, 1999],
  small_business: [0, 2900, 7900],
  recruiter: [4900, 14900, 29900],
};

test("each category has Basic, Plus and Pro at the agreed monthly prices, in USD", () => {
  assert.equal(CATALOG.currency, "usd");
  for (const [category, prices] of Object.entries(PRICES)) {
    const plans = plansFor(category);
    assert.deepEqual(
      plans.map((plan) => plan.tier),
      ["basic", "plus", "pro"],
    );
    assert.deepEqual(
      plans.map((plan) => plan.monthly_cents),
      prices,
    );
  }
});

test("a year costs ten months, so annual billing saves 17%", () => {
  assert.equal(CATALOG.annual_months, 10);
  assert.equal(annualSavingPercent(), 17);
  for (const plan of CATALOG.plans) {
    assert.equal(plan.annual_cents, plan.monthly_cents * 10, plan.code);
    assert.equal(annualSaving(plan), plan.monthly_cents * 2, plan.code);
  }
  assert.equal(monthlyEquivalent(planByCode("candidate_plus"), "year"), 833);
  assert.equal(monthlyEquivalent(planByCode("candidate_plus"), "month"), 999);
});

test("prices show cents only when there are some", () => {
  assert.equal(formatPrice(999), "$9.99");
  assert.equal(formatPrice(2900), "$29");
  assert.equal(formatPrice(0), "$0");
  assert.equal(formatPrice(299000), "$2,990");
  assert.equal(formatPrice(9990), "$99.90");
});

test("plan limits read the way the cards say them", () => {
  assert.deepEqual(limitLines(planByCode("candidate_basic")), ["5 AI credits a month"]);
  assert.deepEqual(limitLines(planByCode("small_business_basic")), ["20 AI credits a month", "1 active job", "1 team member"]);
  assert.deepEqual(limitLines(planByCode("recruiter_pro")), ["10,000 AI credits a month", "100 active jobs", "15 recruiter seats"]);
});

test("every free candidate can find and apply for jobs; paid plans only add to that", () => {
  const [basic, plus, pro] = plansFor("candidate");
  for (const key of ["candidate.job_discovery", "candidate.applications"]) {
    assert.ok(basic.features.includes(key), key);
    assert.ok(plus.features.includes(key), key);
    assert.ok(pro.features.includes(key), key);
  }
  for (const key of basic.features) assert.ok(plus.features.includes(key), `Plus keeps ${key}`);
  for (const key of plus.features) assert.ok(pro.features.includes(key), `Pro keeps ${key}`);
  assert.ok(addedFeatures(plus).every((key) => !basic.features.includes(key)));
});

test("no feature promises a ranking or a hiring advantage for paying", () => {
  const advantage = /rank|priorit(y|ised|ized) (candidate|applicant|application)|boost|featured|stand out|top of/i;
  for (const [key, value] of Object.entries(CATALOG.features)) {
    if (key.startsWith("candidate.")) assert.doesNotMatch(`${value.label} ${value.detail}`, advantage, key);
  }
});

test("the pricing page's address names a category, and anything else is candidates", () => {
  for (const [category, slug] of Object.entries(CATEGORY_SLUGS)) assert.equal(categoryFromSlug(slug), category);
  assert.equal(categoryFromSlug(undefined), "candidate");
  assert.equal(categoryFromSlug("recruiter"), "candidate");
  assert.equal(categoryFromSlug("__proto__"), "candidate");
});

test("an unknown feature counts as planned, never as available", () => {
  assert.deepEqual(feature("nope.not_a_feature"), { label: "nope.not_a_feature", availability: "planned", detail: "" });
});

test("billing pages send people only to Stripe, over https", () => {
  assert.equal(isStripeUrl("https://checkout.stripe.com/c/pay/cs_test_123"), true);
  assert.equal(isStripeUrl("https://billing.stripe.com/p/session/test_123"), true);
  assert.equal(isStripeUrl("http://checkout.stripe.com/c/pay"), false);
  assert.equal(isStripeUrl("https://stripe.com.evil.example/pay"), false);
  assert.equal(isStripeUrl("https://evilstripe.com/pay"), false);
  assert.equal(isStripeUrl("javascript:alert(1)"), false);
  assert.equal(isStripeUrl("/candidate/billing"), false);
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.window;
});

for (const code of ["job_limit", "seat_limit", "plan_upgrade_required", "ai_credits_exhausted", "billing_admins_only", "organization_not_verified"]) {
  test(`a ${code} refusal stays on the page to explain itself`, async () => {
    const went = [];
    globalThis.window = { location: { pathname: "/hire/jobs", search: "", replace: (url) => went.push(url) } };
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { code, message: "Upgrade to post more jobs." } }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    await assert.rejects(apiFetch("/workspace/jobs", { method: "POST" }), (error) => error instanceof ApiError && error.code === code);
    assert.deepEqual(went, []);
  });
}
