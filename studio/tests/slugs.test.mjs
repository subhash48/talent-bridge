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

test("redirects start only at landing page or article addresses, never at the website's own pages", async () => {
  const { redirectFromProblem } = await import("../schemas/redirect.ts");
  assert.equal(redirectFromProblem("/spring-hiring"), null);
  assert.equal(redirectFromProblem("/blog/old-title"), null);
  assert.match(redirectFromProblem("/pricing"), /website's own pages/);
  assert.match(redirectFromProblem("/recruiter/today"), /lowercase/);
  assert.match(redirectFromProblem("https://evil.example"), /lowercase/);
});

test("robots.txt paths can't close the whole website or carry patterns", async () => {
  const { robotsPathProblem } = await import("../configuration/robots.ts");
  assert.equal(robotsPathProblem("/pilot-terms"), null);
  assert.match(robotsPathProblem("/"), /whole website/);
  assert.match(robotsPathProblem("/*"), /whole website/);
  assert.match(robotsPathProblem("/blog/*"), /no \*/);
  assert.match(robotsPathProblem("pilot"), /starts with \//);
});
