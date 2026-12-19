// The home page's two experiences (lib/experiences.ts): Personal and Business HQ, and Bobby's sample lines.
// Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { EXPERIENCE_LIST, EXPERIENCES, experienceForPath, typingDelay } from "../lib/experiences.ts";

test("each experience has its own address, and / is Personal", () => {
  assert.equal(EXPERIENCES.personal.path, "/");
  assert.equal(EXPERIENCES.business.path, "/business");
  assert.deepEqual(
    EXPERIENCE_LIST.map((item) => item.label),
    ["Personal", "Business HQ"],
  );
});

test("a path belongs to Business HQ only under /business", () => {
  assert.equal(experienceForPath("/"), "personal");
  assert.equal(experienceForPath("/jobs"), "personal");
  assert.equal(experienceForPath("/business"), "business");
  assert.equal(experienceForPath("/business/anything"), "business");
  assert.equal(experienceForPath("/businesses"), "personal");
});

test("every experience says hello, asks and answers, and offers three questions", () => {
  for (const experience of EXPERIENCE_LIST) {
    assert.equal(experience.headline.length, 2, experience.id);
    assert.ok(experience.hello && experience.lede && experience.opening && experience.disclosure, experience.id);
    assert.equal(experience.exchanges.length, 3, experience.id);
    const questions = experience.exchanges.map((exchange) => exchange.question);
    assert.equal(new Set(questions).size, 3, `${experience.id}: questions are distinct`);
    for (const { question, answer } of experience.exchanges) {
      assert.ok(question.length <= 24, `${experience.id}: "${question}" fits on a chip`);
      assert.ok(answer.length > 40 && answer.length <= 200, `${experience.id}: "${question}" has a short, real answer`);
    }
    assert.ok(experience.meta.title.length <= 60, `${experience.id}: title fits a search result`);
    assert.ok(experience.meta.description.length <= 160, `${experience.id}: description fits a search result`);
  }
});

test("Bobby's sample lines never promise to act without the person", () => {
  for (const experience of EXPERIENCE_LIST) {
    for (const line of [experience.opening, ...experience.exchanges.map((exchange) => exchange.answer)]) {
      assert.doesNotMatch(line, /\b(I applied|I sent|I've sent|I posted|I've posted|I rejected)\b/i, line);
    }
  }
});

test("typing takes about the same time for a short and a long line, within bounds", () => {
  assert.equal(typingDelay(""), 28);
  assert.equal(typingDelay("Hi"), 28);
  assert.equal(typingDelay("x".repeat(200)), 12);
  const middle = typingDelay("x".repeat(80));
  assert.ok(middle >= 12 && middle <= 28);
});
