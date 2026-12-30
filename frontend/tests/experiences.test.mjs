// The two home pages (lib/experiences.ts) and Meet Bobby's sample conversations (lib/bobby-scenarios.ts).
// Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { BOBBY_SCENARIOS, scenario } from "../lib/bobby-scenarios.ts";
import { EXPERIENCE_LIST, EXPERIENCES, experienceForPath, typingDelay } from "../lib/experiences.ts";

test("each home page has its own address, and / is the main one", () => {
  assert.equal(EXPERIENCES.personal.path, "/");
  assert.equal(EXPERIENCES.business.path, "/business");
  assert.deepEqual(
    EXPERIENCE_LIST.map((item) => item.label),
    ["Home", "Business HQ"],
  );
});

test("a path belongs to Business HQ only under /business", () => {
  assert.equal(experienceForPath("/"), "personal");
  assert.equal(experienceForPath("/jobs"), "personal");
  assert.equal(experienceForPath("/business"), "business");
  assert.equal(experienceForPath("/business/anything"), "business");
  assert.equal(experienceForPath("/businesses"), "personal");
});

test("the home page keeps the approved headline (the skyline hero, 2026-12-30)", () => {
  const { hero } = EXPERIENCES.personal;
  assert.equal(hero.title.replace("\n", " "), "The hiring agent that finds real ones.");
  assert.equal(hero.accent, "real ones.");
  assert.equal(hero.lede, "AI that screens, shortlists, and helps you hire the right talent, faster.");
});

test("every hero's accent words are in its headline, and its search snippet fits", () => {
  for (const experience of EXPERIENCE_LIST) {
    assert.ok(experience.hero.title.includes(experience.hero.accent), experience.id);
    assert.ok(experience.hero.lede, experience.id);
    assert.ok(!("badge" in experience.hero), `${experience.id}: the approved hero has no pill`);
    assert.ok(experience.meta.title.length <= 60, `${experience.id}: title fits a search result`);
    assert.ok(experience.meta.description.length <= 160, `${experience.id}: description fits a search result`);
    assert.ok(BOBBY_SCENARIOS.some((item) => item.id === experience.bobbyScenario), `${experience.id}: opens on a real scenario`);
  }
});

test("Meet Bobby has three distinct samples, one per audience", () => {
  assert.equal(BOBBY_SCENARIOS.length, 3);
  assert.equal(new Set(BOBBY_SCENARIOS.map((item) => item.id)).size, 3);
  assert.deepEqual(
    BOBBY_SCENARIOS.map((item) => item.audience),
    ["Small business", "Recruiters", "Candidates"],
  );
  assert.equal(scenario("explore-jobs").tab, "Explore jobs");
  assert.equal(scenario("nope").id, "create-job", "an unknown id falls back to the first");
});

test("Bobby's samples never act without a person, and each ends waiting for one", () => {
  for (const item of BOBBY_SCENARIOS) {
    for (const line of [item.reply, ...item.steps.map((step) => `${step.title} ${step.detail}`)]) {
      assert.doesNotMatch(line, /\b(I applied|I sent|I've sent|I posted|I've posted|I rejected|I published)\b/i, line);
    }
    assert.match(item.steps[2].title, /^Waiting for your/, `${item.id}: the last step waits for a person`);
    assert.ok(item.approval.approve && item.approval.decline, `${item.id}: a person can approve or decline`);
  }
});

test("typing takes about the same time for a short and a long line, within bounds", () => {
  assert.equal(typingDelay(""), 28);
  assert.equal(typingDelay("Hi"), 28);
  assert.equal(typingDelay("x".repeat(200)), 12);
  const middle = typingDelay("x".repeat(80));
  assert.ok(middle >= 12 && middle <= 28);
});
