// Cross-browser smoke: the critical public pages and a sign-in in Firefox and WebKit (Safari's engine), at phone, tablet
// and desktop widths, on the e2e stack. The journeys (journeys.mjs) run in Chrome; this checks the same site renders
// and works in the other two engines. CI runs it nightly and on staging:
//
//   E2E_COMMAND="node browsers.mjs" bash e2e/run.sh
//
// Needs the browsers once: `npx playwright-core install --with-deps firefox webkit` (in e2e/). E2E_BROWSERS picks the
// engines (default "firefox,webkit"); E2E_REPORT writes the checks as JSON, like journeys.mjs.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const playwright = require("playwright-core");

const WEB = process.env.E2E_WEB_URL ?? "http://localhost:3100";
const ENGINES = (process.env.E2E_BROWSERS ?? "firefox,webkit").split(",").map((name) => name.trim()).filter(Boolean);
const PAGES = ["/", "/product", "/for-recruiters", "/for-small-businesses", "/for-candidates", "/jobs", "/start", "/login", "/signup", "/signup/business", "/privacy"];
const SIZES = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1440, height: 900 } };
const results = [];

// WebKit rejects a fetch the page cancels by moving on with "Fetch API cannot load <url> due to access control checks.",
// and this journey moves on as soon as a page has loaded, while Next is still prefetching its links (the site's own
// ?_rsc= requests). A same-origin request has no access control to fail, so only that case is ignored; any other
// script error, a cross-origin one included (the API is another origin), still fails the check.
const SITE_HOST = new URL(WEB).host;
const cancelledPrefetch = (message) =>
  message.includes(SITE_HOST) && message.includes("_rsc=") && /due to access control checks\.?$/.test(message);

function check(journey, name, ok, detail = "") {
  results.push({ journey, name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  [${journey}] ${name}${ok || !detail ? "" : `  -- ${detail}`}`);
}

for (const engine of ENGINES) {
  const journey = `browser:${engine}`;
  let browser;
  try {
    browser = await playwright[engine].launch({ headless: true });
  } catch (error) {
    check(journey, `${engine} starts`, false, error.message.split("\n")[0]);
    continue;
  }
  for (const [size, viewport] of Object.entries(SIZES)) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => cancelledPrefetch(error.message) || errors.push(error.message));
    for (const path of PAGES) {
      const response = await page.goto(WEB + path, { waitUntil: "load" }).catch((error) => ({ status: () => 0, error }));
      const status = response.status();
      // Wider than the screen means sideways scrolling on a phone (svg art is allowed past the edge, as in journeys.mjs).
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => -1);
      check(journey, `${size} ${path}: renders without sideways scrolling`, status > 0 && status < 400 && overflow <= 1, `HTTP ${status}, ${overflow}px wider`);
    }
    check(journey, `${size}: no script errors on the public pages`, errors.length === 0, errors.slice(0, 3).join(" | "));
    await context.close();
  }

  // Signing in works in this engine: the seeded candidate (stand-in auth, e2e/fake-auth.mjs) reaches the portal.
  const context = await browser.newContext({ viewport: SIZES.desktop });
  const page = await context.newPage();
  // Wait for the page to settle: an engine that hydrates after the fields were filled empties them again.
  await page.goto(`${WEB}/login?as=candidate`, { waitUntil: "networkidle" });
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.fill("#email", "sophia.martinez@example.com");
    await page.fill("#password", "Demo-pass-2026");
    await page.waitForTimeout(250);
    if ((await page.inputValue("#email")) && (await page.inputValue("#password"))) break;
  }
  await page.click('button[type="submit"]');
  const signedIn = await page.waitForURL("**/candidate**", { timeout: 30000 }).then(() => true, () => false);
  check(journey, "a candidate signs in and reaches the portal", signedIn, page.url());
  // The phone menu opens and offers My Hirvello.
  const phone = await browser.newContext({ viewport: SIZES.phone });
  const menuPage = await phone.newPage();
  await menuPage.goto(WEB);
  const opened = await menuPage.getByRole("button", { name: "Open menu" }).click().then(
    () => menuPage.locator("#site-menu").getByRole("link", { name: "My Hirvello" }).isVisible(),
    () => false,
  );
  check(journey, "phone: the menu opens and offers My Hirvello", opened);
  await browser.close();
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (process.env.E2E_REPORT) writeFileSync(process.env.E2E_REPORT, JSON.stringify({ journeys: ENGINES.map((e) => `browser:${e}`), results }, null, 2));
process.exit(failed.length || !results.length ? 1 : 0);
