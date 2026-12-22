// Landing pages: the Studio's reserved addresses cover every top-level route the website has.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const { RESERVED_SLUGS, slugProblem } = await import("../../studio/configuration/slugs.ts");

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "app");

/** Every top-level route segment: folders (route groups opened up), skipping dynamic segments. */
function topLevelRoutes(dir = APP) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("[") && !entry.name.startsWith("_"))
    .flatMap((entry) => (entry.name.startsWith("(") ? topLevelRoutes(path.join(dir, entry.name)) : [entry.name]));
}

test("no landing page can take the address of a page, a product area or an old redirect", () => {
  const routes = topLevelRoutes();
  assert.ok(routes.includes("pricing") && routes.includes("login"), "found the app's routes");
  for (const route of routes) assert.ok(RESERVED_SLUGS.includes(route), `${route} is reserved`);
  const config = readFileSync(path.join(APP, "..", "next.config.ts"), "utf-8");
  for (const [, source] of config.matchAll(/source: "\/([a-z0-9-]+)"/g)) assert.ok(RESERVED_SLUGS.includes(source), `redirect /${source} is reserved`);
  for (const alias of JSON.parse(/RECRUITER_ALIASES = (\[[^\]]+\])/.exec(config)[1])) assert.ok(RESERVED_SLUGS.includes(alias), `/${alias} is reserved`);
  assert.equal(slugProblem("spring-hiring"), null);
});
