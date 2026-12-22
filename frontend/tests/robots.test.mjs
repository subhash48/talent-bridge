// robots.txt within safe limits (lib/cms/sitemap.ts), and the Studio naming the same crawlers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { robotsRules, extraDisallow, PRIVATE_PATHS, AI_TRAINING_CRAWLERS, AI_ANSWER_CRAWLERS } = await import("../lib/cms/sitemap.ts");
const base = "https://www.hirvello.com";

test("without settings, the public site is open and the private paths are closed", () => {
  const robots = robotsRules(base, "production", null);
  assert.equal(robots.rules.length, 1);
  assert.deepEqual(robots.rules[0].disallow, PRIVATE_PATHS);
  assert.equal(robots.rules[0].allow, "/");
});

test("extra paths add to the private ones, never replace them, never close the site", () => {
  const robots = robotsRules(base, "production", { disallow: ["/pilot-terms", "/", "/*", "/x$", "https://evil.example", "/Upper", "/pilot-terms"] });
  assert.deepEqual(robots.rules[0].disallow, [...PRIVATE_PATHS, "/pilot-terms"]);
  assert.equal(robots.rules[0].allow, "/");
  assert.equal(extraDisallow(Array.from({ length: 30 }, (_, i) => `/p${i}`)).length, 20);
});

test("AI crawlers are kept out only as chosen, and a preview stays closed whatever the settings", () => {
  assert.deepEqual(robotsRules(base, "production", { aiCrawlers: "no-training" }).rules[1], { userAgent: AI_TRAINING_CRAWLERS, disallow: "/" });
  assert.deepEqual(robotsRules(base, "production", { aiCrawlers: "block" }).rules[1].userAgent, [...AI_TRAINING_CRAWLERS, ...AI_ANSWER_CRAWLERS]);
  assert.equal(robotsRules(base, "production", { aiCrawlers: "allow" }).rules.length, 1);
  assert.deepEqual(robotsRules(base, "preview", { aiCrawlers: "allow", disallow: [] }).rules, [{ userAgent: "*", disallow: "/" }]);
});

test("the Studio offers the same crawlers the website writes", () => {
  const studio = readFileSync(new URL("../../studio/configuration/robots.ts", import.meta.url), "utf8");
  for (const name of [...AI_TRAINING_CRAWLERS, ...AI_ANSWER_CRAWLERS]) assert.ok(studio.includes(`"${name}"`), name);
  const list = (label) => JSON.parse(studio.match(new RegExp(`${label} = (\\[[^\\]]+\\])`))[1]);
  assert.deepEqual(list("AI_TRAINING_CRAWLERS"), AI_TRAINING_CRAWLERS);
  assert.deepEqual(list("AI_ANSWER_CRAWLERS"), AI_ANSWER_CRAWLERS);
});
