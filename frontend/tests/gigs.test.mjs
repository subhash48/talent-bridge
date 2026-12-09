import assert from "node:assert/strict";
import test from "node:test";
import { gigSearch, parseGigQuery } from "../services/gigs.ts";
import { gigBudget, gigWhere } from "../types/gigs.ts";

test("the gig board's URL state round-trips and drops anything unknown", () => {
  const query = parseGigQuery(new URLSearchParams("q=python&category=tutoring&mode=remote&budget=20&recurrence=recurring&page=2"));
  assert.deepEqual(parseGigQuery(new URLSearchParams(gigSearch(query))), query);
  const junk = parseGigQuery(new URLSearchParams("category=weapons&mode=moon&budget=12abc&page=-1"));
  assert.equal(junk.category, null);
  assert.equal(junk.mode, null);
  assert.equal(junk.budgetMin, "12");
  assert.equal(junk.page, 1);
});

test("budgets and places read the way people say them, and nothing is invented", () => {
  const base = { currency: "USD", paymentUnit: "hour" };
  assert.equal(gigBudget({ ...base, budgetMin: 15, budgetMax: 20 }), "$15–$20 an hour");
  assert.equal(gigBudget({ ...base, budgetMin: null, budgetMax: 20 }), "Up to $20 an hour");
  assert.equal(gigBudget({ ...base, budgetMin: 300, budgetMax: 300, paymentUnit: "fixed" }), "$300 in total");
  assert.equal(gigBudget({ ...base, budgetMin: null, budgetMax: null }), null);
  assert.equal(gigWhere({ mode: "in_person", location: "Austin" }), "In person · Austin");
  assert.equal(gigWhere({ mode: "remote", location: "Austin" }), "Remote");
});
