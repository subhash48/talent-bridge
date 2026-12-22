// Landing page addresses (configuration/slugs.ts).
import assert from "node:assert/strict";
import test from "node:test";

const { slugProblem, slugify, RESERVED_SLUGS } = await import("../configuration/slugs.ts");

test("a landing page can't take an address the website already uses", () => {
  for (const slug of ["pricing", "login", "api", "recruiter", "blog", "careers", "book-a-demo"]) assert.match(slugProblem(slug), /already part of the website/, slug);
  assert.equal(slugProblem("spring-hiring-2027"), null);
  assert.match(slugProblem("Spring Hiring"), /lowercase/);
  assert.match(slugProblem("../admin"), /lowercase/);
  assert.match(slugProblem(""), /address/);
  assert.equal(new Set(RESERVED_SLUGS).size, RESERVED_SLUGS.length, "no duplicates");
});

test("titles become addresses", () => {
  assert.equal(slugify("Hiring in Zürich: a guide!"), "hiring-in-zurich-a-guide");
  assert.equal(slugify("  --Spring  Hiring-- "), "spring-hiring");
});
