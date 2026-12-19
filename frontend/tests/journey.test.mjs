// The Application Journey's figure and milestones (lib/journey.ts), from the steps the backend sends
// (backend/app/services/candidate_visibility.py build_steps). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { journeyFor } from "../lib/journey.ts";

const STAGES = ["sourced", "screening", "interview", "offer", "hired"];
const LABELS = ["Applied", "Screening", "Interview", "Offer", "Hired"];

/** The five steps as build_steps makes them: complete before `at`, then current (or complete when finished), then upcoming. */
function steps(at, finished = false) {
  const position = STAGES.indexOf(at);
  return STAGES.map((stage, index) => {
    const state = index < position || (finished && index === position) ? "complete" : index === position ? "current" : "upcoming";
    return { stage, label: LABELS[index], state, reachedAt: state === "upcoming" ? null : `2026-12-0${index + 1}T10:00:00Z` };
  });
}

const states = (journey) => journey.milestones.map((milestone) => milestone.state);

test("applying draws the head, review the arms, an interview the legs", () => {
  const applied = journeyFor({ stage: "sourced", status: "active", stageLabel: "Applied", steps: steps("sourced") });
  assert.equal(applied.outcome, "in_progress");
  assert.equal(applied.drawn, 1);
  assert.equal(applied.current, "head");
  assert.equal(applied.title, "Applied");
  assert.deepEqual(states(applied), ["current", "upcoming", "upcoming", "upcoming"]);

  const review = journeyFor({ stage: "screening", status: "active", stageLabel: "Screening", steps: steps("screening") });
  assert.equal(review.drawn, 2);
  assert.equal(review.current, "arms");
  assert.equal(review.title, "In review");
  assert.deepEqual(states(review), ["done", "current", "upcoming", "upcoming"]);

  const interview = journeyFor({ stage: "interview", status: "active", stageLabel: "Interview", steps: steps("interview") });
  assert.equal(interview.drawn, 3);
  assert.equal(interview.current, "legs");
  assert.equal(interview.milestones[2].reachedAt, "2026-12-03T10:00:00Z");
  assert.equal(interview.milestones[3].reachedAt, null);
});

test("a decision completes the figure, and its words say which decision", () => {
  const offer = journeyFor({ stage: "offer", status: "active", stageLabel: "Offer", steps: steps("offer") });
  assert.equal(offer.outcome, "offer");
  assert.equal(offer.drawn, 4);
  assert.equal(offer.current, null);
  assert.equal(offer.milestones[3].label, "Offer made");
  assert.deepEqual(states(offer), ["done", "done", "done", "done"]);

  const hired = journeyFor({ stage: "hired", status: "inactive", stageLabel: "Hired", steps: steps("hired", true) });
  assert.equal(hired.outcome, "hired");
  assert.equal(hired.drawn, 4);
  assert.equal(hired.title, "Hired");
  assert.equal(hired.milestones[3].reachedAt, "2026-12-05T10:00:00Z");
});

test("not being selected is a decision too: the figure completes, the steps it never reached are skipped", () => {
  // Rejected after screening: build_steps shows Applied and Screening complete, the rest upcoming.
  const rejected = journeyFor({ stage: "rejected", status: "no_longer_considered", stageLabel: "No longer under consideration", steps: steps("screening", true) });
  assert.equal(rejected.outcome, "not_selected");
  assert.equal(rejected.drawn, 4);
  assert.equal(rejected.title, "Not selected");
  assert.deepEqual(states(rejected), ["done", "done", "skipped", "done"]);
  assert.equal(rejected.milestones[2].reachedAt, null);
  assert.doesNotMatch(rejected.summary, /offer/i);
});

test("a withdrawn or closed application stops where it got to, without a decision", () => {
  const withdrawn = journeyFor({ stage: "interview", status: "inactive", stageLabel: "Withdrawn", steps: steps("interview", true) });
  assert.equal(withdrawn.outcome, "withdrawn");
  assert.equal(withdrawn.drawn, 3);
  assert.equal(withdrawn.current, null);
  assert.deepEqual(states(withdrawn), ["done", "done", "done", "stopped"]);
  assert.equal(withdrawn.milestones[3].label, "Withdrawn");

  // The applications list says withdrawn outright; its label may be anything.
  const fromList = journeyFor({ stage: "screening", status: "inactive", stageLabel: "Closed", steps: steps("screening", true), withdrawn: true });
  assert.equal(fromList.outcome, "withdrawn");
  assert.equal(fromList.drawn, 2);
  // Nothing is still to come on a journey that ended: the interview it never had reads as not reached.
  assert.deepEqual(states(fromList), ["done", "done", "skipped", "stopped"]);

  const closed = journeyFor({ stage: "screening", status: "inactive", stageLabel: "Role closed", steps: steps("screening", true) });
  assert.equal(closed.outcome, "closed");
  assert.equal(closed.title, "Role closed");
  assert.deepEqual(states(closed), ["done", "done", "skipped", "stopped"]);
});

test("every journey says where it stands in words", () => {
  const cases = [
    ["sourced", "active", "Applied"],
    ["screening", "active", "Screening"],
    ["interview", "active", "Interview"],
    ["offer", "active", "Offer"],
    ["hired", "inactive", "Hired"],
    ["rejected", "no_longer_considered", "No longer under consideration"],
    ["screening", "inactive", "Withdrawn"],
    ["screening", "inactive", "Role closed"],
  ];
  const titles = new Set();
  for (const [stage, status, stageLabel] of cases) {
    const at = stage === "rejected" ? "screening" : stage;
    const journey = journeyFor({ stage, status, stageLabel, steps: steps(at, status !== "active") });
    assert.ok(journey.title.length > 0 && journey.summary.endsWith("."), `${stage}/${status}`);
    assert.equal(journey.milestones.length, 4);
    titles.add(journey.title);
  }
  assert.equal(titles.size, cases.length, "each state has its own title");
});
