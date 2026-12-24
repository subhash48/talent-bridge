// /llms.txt (lib/cms/llms.ts): only public, indexable content, in plain Markdown, and nothing when AI crawlers are kept out.
import assert from "node:assert/strict";
import test from "node:test";

import { vercelStegaCombine } from "@vercel/stega";

const { llmsText } = await import("../lib/cms/llms.ts");
const base = "https://www.hirvello.com";

test("pages, landing pages, articles, definitions and answers, each linked on the site's own address", () => {
  const text = llmsText(
    {
      settings: { organizationName: "Hirvello", summary: "Talent is everywhere. Hirvello finds the real ones." },
      hidden: [{ _id: "pricingPage" }],
      landings: [{ title: "Spring hiring", slug: "spring-hiring", description: "Hire for spring." }, { title: "Bad", slug: "../x" }],
      posts: [{ title: "What a skills test should measure", slug: "skills-test", excerpt: "Real work, not trivia." }],
      definitions: [{ term: "Skills-based hiring", shortDefinition: "Hiring on what people can do." }],
      faqs: [
        { question: "Do candidates pay?", shortAnswer: "No, candidates never pay.", answer: "Long answer." },
        { question: "How do updates work?", answer: "Each stage sends an update. More detail follows here." },
      ],
    },
    base,
  );
  assert.match(text, /^# Hirvello\n\n> Talent is everywhere\. Hirvello finds the real ones\.\n/);
  assert.match(text, /- \[Home\]\(https:\/\/www\.hirvello\.com\/\)/);
  assert.doesNotMatch(text, /\/pricing\)/, "a page hidden from search engines stays out");
  assert.match(text, /- \[Spring hiring\]\(https:\/\/www\.hirvello\.com\/spring-hiring\): Hire for spring\./);
  assert.doesNotMatch(text, /\.\.\/x|\[Bad\]/);
  assert.match(text, /- \[What a skills test should measure\]\(https:\/\/www\.hirvello\.com\/blog\/skills-test\): Real work, not trivia\./);
  assert.match(text, /- \*\*Skills-based hiring\*\*: Hiring on what people can do\./);
  assert.match(text, /- \*\*Do candidates pay\?\*\* No, candidates never pay\./);
  assert.match(text, /- \*\*How do updates work\?\*\* Each stage sends an update\.\n/, "the answer's first sentence when there's no short answer");
});

test("text can't break the Markdown structure, and stega markers never leak", () => {
  const text = llmsText({ landings: [{ title: vercelStegaCombine("Spring\n## [hiring](javascript:x)", { origin: "sanity.io", href: "/studio" }), slug: "spring" }] }, base);
  assert.doesNotMatch(text, /\n## \[hiring/);
  assert.doesNotMatch(text, /[​-‍﻿]/);
  assert.match(text, /- \[Spring ## hiring\(javascript:x\)\]\(https:\/\/www\.hirvello\.com\/spring\)/);
});

test("no llms.txt when site settings keep all AI crawlers out", () => {
  assert.equal(llmsText({ settings: { aiCrawlers: "block" } }, base), null);
  assert.ok(llmsText({ settings: { aiCrawlers: "no-training" } }, base));
  assert.ok(llmsText(null, base).startsWith("# Hirvello"));
});
