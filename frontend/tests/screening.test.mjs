import assert from "node:assert/strict";
import test from "node:test";
import { queueParams } from "../services/screening.ts";
import { EMPTY_FILTERS } from "../types/screening.ts";

test("screening filters become the API's query, with only what's set", () => {
  const plain = queueParams(EMPTY_FILTERS);
  assert.equal(plain.toString(), "order=applied&page_size=10&page=1");
  const params = queueParams({
    ...EMPTY_FILTERS,
    evidenced: ["a1", "b2"],
    missing: ["c3"],
    unreviewed: true,
    assigned: "me",
    available: ["saturday"],
    q: "  ",
    location: " Austin ",
    pageSize: 5,
    page: 2,
  });
  assert.deepEqual(params.getAll("evidenced"), ["a1", "b2"]);
  assert.equal(params.get("missing"), "c3");
  assert.equal(params.get("unreviewed"), "true");
  assert.equal(params.get("has_conflicts"), null);
  assert.equal(params.get("assigned"), "me");
  assert.equal(params.get("q"), null);
  assert.equal(params.get("location"), "Austin");
  assert.equal(params.get("page_size"), "5");
  assert.equal(params.get("page"), "2");
});
