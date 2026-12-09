import assert from "node:assert/strict";
import test from "node:test";
import { camelize, snakeize } from "../lib/case.ts";

test("keys change case at every depth and values never do", () => {
  const api = { job_id: "x", required_shown: 2, criteria: [{ strongest_context: "leadership", evidence: [{ context_label: "Led" }] }], note: "keep_me" };
  assert.deepEqual(camelize(api), {
    jobId: "x",
    requiredShown: 2,
    criteria: [{ strongestContext: "leadership", evidence: [{ contextLabel: "Led" }] }],
    note: "keep_me",
  });
  assert.deepEqual(snakeize({ jobId: "x", stepsDone: [1, 2], plan: { githubTips: ["a"] } }), {
    job_id: "x",
    steps_done: [1, 2],
    plan: { github_tips: ["a"] },
  });
  assert.equal(camelize(null), null);
  assert.deepEqual(camelize([1, "a_b"]), [1, "a_b"]);
});
