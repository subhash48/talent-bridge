// End-to-end checks of the three journeys on the e2e stack: the website, candidates (sign up, apply first,
// apply again at another employer), Alex's full workspace and Sam's Simple Hire. run.sh starts the stack and
// runs these; `bash e2e/run.sh sam alex` runs only those journeys.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { accessJourneys } from "./access-journeys.mjs";
import { applicationJourneys } from "./application-journeys.mjs";
import { marketingJourneys } from "./marketing-journeys.mjs";
import { platformJourneys } from "./platform-journeys.mjs";
import { routerJourneys } from "./router-journeys.mjs";
import { siteBuilderJourneys } from "./site-builder-journeys.mjs";
import { studioJourneys } from "./studio-journeys.mjs";
import { videoQuestionJourneys } from "./video-questions-journeys.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const pg = require("pg");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = process.env.E2E_WEB_URL ?? "http://localhost:3100";
const AUTH = process.env.E2E_AUTH_URL ?? "http://localhost:8200";
const DATABASE_URL = process.env.E2E_DATABASE_URL;
const PYTHON = process.env.E2E_PYTHON ?? "python";
const PASSWORD = "Demo-pass-2026";
const BOOKING = "https://calendar.app.google/J6jctDawSDETaLWX7"; // Book a demo: the Google Calendar booking page // the seeded accounts' password in the stand-in auth server only
const results = [];
const only = new Set(process.argv.slice(2));
const SHOTS = process.env.E2E_SHOTS ?? path.join(HERE, "shots");

function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  -- ${detail}`}`);
}

async function lastLink(email, kind) {
  const outbox = await (await fetch(`${AUTH}/__outbox`)).json();
  const mails = outbox.filter((mail) => mail.to === email.toLowerCase() && (!kind || mail.kind === kind));
  return mails.at(-1)?.link ?? null;
}

async function sql(query, params = []) {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(query, params)).rows;
  } finally {
    await client.end();
  }
}

async function signIn(page, email, as = null, password = PASSWORD) {
  await page.goto(as ? `${WEB}/login?as=${as}` : `${WEB}/login`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click('button[type="submit"]');
}

/** Waits (up to 10 s) for the locator to show, then says whether it did. */
async function shows(locator) {
  try {
    await locator.first().waitFor({ state: "visible", timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

async function signOutAll(context) {
  await context.clearCookies();
}

const PDF = path.join(tmpdir(), "talent-bridge-e2e-resume.pdf");
writeFileSync(PDF, "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");

async function website(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(WEB);
  // Served with the security headers (lib/security-headers.ts); the production smoke tests check the same ones live.
  const served = response.headers();
  check("security headers: nosniff, referrer policy, frames only from the site and the Studio",
    served["x-content-type-options"] === "nosniff" && served["referrer-policy"] === "strict-origin-when-cross-origin" &&
    /^frame-ancestors 'self' https:\/\/[^ ]+$/.test(served["content-security-policy"] ?? ""), JSON.stringify(served));
  const health = await (await fetch(`${WEB}/healthz`)).json();
  check("/healthz answers", health.status === "ok" && "commit" in health, JSON.stringify(health));
  // The home page, as approved (the skyline hero, 2026-12-30): the headline, Get started and See how it works, over a
  // laptop playing the product demo on its display, with three cards circling it. No pill above the headline.
  const hero = page.locator("section[aria-labelledby=hero-title]");
  check("hero: no pill above the headline", (await hero.getByText("New", { exact: true }).count()) === 0);
  check("hero headline", await page.getByRole("heading", { level: 1, name: /^The hiring agent that finds\s*real ones\.$/ }).isVisible());
  check("hero copy", await hero.getByText("AI that screens, shortlists, and helps you hire the right talent, faster.").isVisible());
  check("hero: Get started", (await hero.getByRole("link", { name: "Get started" }).getAttribute("href")) === "/start");
  check("hero: See how it works", (await hero.getByRole("link", { name: "See how it works" }).getAttribute("href")) === "#how-it-works");
  // The laptop: its display shows a picture (the demo's first frame) first; once the page has loaded, the demo plays
  // over it, silent and looping, filling the display, and the button in its corner pauses it
  // (components/site/home/HeroLaptop.tsx, media/hero-demo).
  const laptop = hero.getByRole("img", { name: /^Hirvello’s recruiter workspace on a laptop/ });
  check("hero: the laptop, described for screen readers", await laptop.isVisible());
  const demo = hero.locator("video");
  const demoRuns = () => demo.evaluate((video) => !video.paused && video.currentTime > 0.2);
  await page.waitForFunction(() => {
    const video = document.querySelector("section[aria-labelledby=hero-title] video");
    return video && !video.paused && video.currentTime > 0.2;
  }, null, { timeout: 20000 }).catch(() => {});
  const video = await demo.evaluate((element) => ({
    muted: element.muted, loop: element.loop, inline: element.playsInline, hidden: element.getAttribute("aria-hidden"),
    sources: [...element.querySelectorAll("source")].map((source) => source.getAttribute("type")),
    size: [element.videoWidth, element.videoHeight],
  })).catch(() => null);
  check("hero: the product demo plays, muted and looping", (await demoRuns().catch(() => false)) && video?.muted && video.loop && video.inline && video.hidden === "true", JSON.stringify(video));
  check("hero: WebM first, MP4 for the rest", video?.sources.join() === "video/webm,video/mp4", JSON.stringify(video));
  const [pictureBox, demoBox] = await Promise.all([laptop.boundingBox(), demo.boundingBox()]);
  check(
    "hero: the demo fills the laptop's display, over its picture, in its own proportions",
    ["x", "y", "width", "height"].every((key) => Math.abs(demoBox[key] - pictureBox[key]) < 1) && Math.abs(demoBox.width / demoBox.height - video?.size[0] / video?.size[1]) < 0.01,
    JSON.stringify({ demoBox, pictureBox, size: video?.size }),
  );
  // The three cards circling the laptop (components/site/home/HeroOrbit.tsx) keep the demo's time: they come out of
  // the screen, circle it and go back in. Wherever they are, they never cover the headline, its line or the buttons.
  const orbit = hero.locator(".orbit");
  await page.waitForFunction(() => document.querySelector("section[aria-labelledby=hero-title] .orbit[data-shown]"), null, { timeout: 10000 }).catch(() => {});
  check(
    "hero: three cards circle the laptop, hidden from screen readers",
    (await orbit.getAttribute("aria-hidden")) === "true" && (await orbit.getAttribute("data-shown")) !== null &&
      (await orbit.locator(".orbit-card b").allInnerTexts()).join("|") === "94% match|Shortlisted|Interview set",
  );
  const clear = [];
  for (const time of [1.5, 3, 4.23, 6, 7.23, 8.6]) {
    clear.push(
      await page.evaluate(async (t) => {
        const section = document.querySelector("section[aria-labelledby=hero-title]");
        const element = section.querySelector("video");
        element.pause();
        element.currentTime = t;
        await new Promise((resolve) => element.addEventListener("seeked", resolve, { once: true }));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const kept = ["h1", ".hero-lede", ".hero-actions"].map((selector) => section.querySelector(selector).getBoundingClientRect());
        return [...section.querySelectorAll(".orbit-card")].every((card) => {
          const box = card.getBoundingClientRect();
          const seen = Number(getComputedStyle(card.parentElement).opacity) > 0.05;
          return !seen || kept.every((keep) => box.bottom <= keep.top || box.top >= keep.bottom || box.right <= keep.left || box.left >= keep.right);
        });
      }, time),
    );
  }
  check("hero: the cards never cover the headline, its line or the buttons", clear.every(Boolean), JSON.stringify(clear));
  await demo.evaluate((element) => element.play());
  await hero.getByRole("button", { name: "Pause the product demo" }).click();
  await page.waitForTimeout(300);
  check("hero: the button pauses the demo", await demo.evaluate((element) => element.paused));
  await hero.getByRole("button", { name: "Play the product demo" }).click();
  await page.waitForTimeout(600);
  check("hero: and plays it again", await demoRuns());
  check("no early-access waitlist", (await page.getByText(/waitlist|early access/i).count()) === 0);
  // Pictures only of Bobby, the hero's laptop and the photographs in the audience rows of "Different needs. One connected
  // platform.": every product screen on the page is drawn in code, not a screenshot (the hero's demo too: it is rendered
  // from HTML in media/hero-demo).
  const pictures = await page.evaluate(() =>
    [...document.images]
      .filter((img) => !img.src.includes("/bobby/"))
      .map((img) => ({
        file: decodeURIComponent(img.src),
        inAudienceRow: Boolean(img.closest("#who-its-for [role=tab]")),
        inHero: Boolean(img.closest("section[aria-labelledby=hero-title]")),
      })),
  );
  check(
    "no pictures but Bobby, the hero's laptop and the audience photographs",
    pictures.every((picture) => (picture.inAudienceRow && picture.file.includes("/images/who-its-for/")) || (picture.inHero && picture.file.includes("/images/hero/"))),
    JSON.stringify(pictures),
  );
  // Reduced motion: the laptop's picture alone, never the video or its button.
  const still = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const stillPage = await still.newPage();
  await stillPage.goto(WEB, { waitUntil: "load" });
  await stillPage.waitForTimeout(2500);
  const stillHero = stillPage.locator("section[aria-labelledby=hero-title]");
  check(
    "reduced motion: the laptop's picture, no video and no circling cards",
    (await stillHero.getByRole("img", { name: /on a laptop/ }).isVisible()) && (await stillHero.locator("video").count()) === 0 && (await stillHero.getByRole("button", { name: /product demo/ }).count()) === 0 &&
      (await stillHero.locator(".orbit[data-shown]").count()) === 0 && !(await stillHero.locator(".orbit-card").first().isVisible()),
  );
  // Reduced motion: nothing waits to come in, and the evidence demo rests on Hirvello's reading with nothing to replay.
  const stillEvidence = stillPage.locator("#evidence");
  await stillEvidence.scrollIntoViewIfNeeded();
  await stillPage.waitForTimeout(1500);
  check(
    "reduced motion: every part of the page is simply there",
    await stillPage.evaluate(() => [...document.querySelectorAll("[data-reveal], [data-enter]")].every((el) => getComputedStyle(el).opacity === "1" && getComputedStyle(el).transform === "none")),
  );
  check(
    "reduced motion: the evidence demo shows Hirvello's reading, still",
    (await stillEvidence.locator("[role=tab][aria-selected=true]").innerText()) === "Hirvello evidence" && (await stillEvidence.getByRole("button", { name: /^Play/ }).count()) === 0,
  );
  await still.close();

  // Without JavaScript every part still shows: nothing is hidden until the motion runtime is there to bring it in.
  const noScript = await browser.newContext({ viewport: { width: 1280, height: 900 }, javaScriptEnabled: false });
  const noScriptPage = await noScript.newPage();
  await noScriptPage.goto(WEB, { waitUntil: "load" });
  await noScriptPage.waitForTimeout(1500);
  check(
    "without JavaScript, every part of the page shows",
    await noScriptPage.evaluate(() => [...document.querySelectorAll("[data-reveal], [data-enter]")].every((el) => getComputedStyle(el).opacity === "1")),
  );
  await noScript.close();

  // The header: the logo; Product, How it works, Recruiters, Small Business, Candidates, Pricing; then My Hirvello.
  const banner = page.getByRole("banner");
  const nav = banner.getByRole("navigation", { name: "Website" });
  check("header: the approved navigation", (await nav.locator("a, button").allInnerTexts()).map((t) => t.trim()).join("|") === "Product|How it works|Recruiters|Small Business|Candidates|Pricing");
  for (const [name, href] of [["Product", "/product"], ["How it works", "/#how-it-works"], ["Recruiters", "/for-recruiters"], ["Small Business", "/for-small-businesses"], ["Candidates", "/for-candidates"], ["Pricing", "/pricing"]]) {
    check(`header: ${name}`, (await nav.getByRole("link", { name, exact: true }).getAttribute("href")) === href);
  }
  check("header: no Employers menu", (await banner.getByRole("button", { name: "Employers" }).count()) === 0);
  check("header: no Business HQ or Book a demo", (await banner.getByRole("link", { name: /^(Business HQ|Book a demo)/ }).count()) === 0);
  check("header: My Hirvello opens the ways in when signed out", (await banner.getByRole("link", { name: "My Hirvello", exact: true }).getAttribute("href")) === "/start");
  check("header: no separate Sign in or Get started", (await banner.getByRole("link", { name: /^(Sign in|Get started)$/ }).count()) === 0);
  check("no Employer portal in the header", (await banner.getByRole("link", { name: "Employer portal" }).count()) === 0);
  const bar = () => banner.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, line: getComputedStyle(el).borderBottomColor }));
  const top = await bar();
  check("header is clear at the top, no box or line", top.bg === "rgba(0, 0, 0, 0)" && top.line === "rgba(0, 0, 0, 0)", JSON.stringify(top));
  await page.evaluate(() => window.scrollTo(0, 900));
  // The bar fades in: wait for it to finish rather than reading it halfway.
  await page
    .waitForFunction(() => {
      const style = getComputedStyle(document.querySelector("header"));
      return style.borderBottomColor !== "rgba(0, 0, 0, 0)" && !style.backgroundColor.endsWith("/ 0)") && style.backgroundColor !== "rgba(0, 0, 0, 0)";
    }, null, { timeout: 5000 })
    .catch(() => {});
  const scrolled = await bar();
  check("header takes the page's colour and a hairline once scrolled", scrolled.bg !== "rgba(0, 0, 0, 0)" && scrolled.line !== "rgba(0, 0, 0, 0)", JSON.stringify(scrolled));

  // Light or dark: the footer's switch, remembered on this device and applied before the page paints.
  const html = page.locator("html");
  await page.getByRole("contentinfo").getByRole("button", { name: "Dark mode" }).click();
  check("the switch turns the page dark", (await html.getAttribute("data-theme")) === "dark");
  await page.reload();
  check("dark is remembered", (await html.getAttribute("data-theme")) === "dark" && (await page.evaluate(() => localStorage.getItem("hirvello-theme"))) === "dark");
  check("the dark mist", (await page.locator("main").evaluate((el) => getComputedStyle(el.parentElement).backgroundColor)) === "rgb(10, 22, 40)");
  await page.getByRole("contentinfo").getByRole("button", { name: "Light mode" }).click();
  check("and back to light", (await html.getAttribute("data-theme")) === "light");
  const night = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "dark" });
  const nightPage = await night.newPage();
  await nightPage.goto(WEB);
  check("with no choice made, the page follows a dark device", (await nightPage.locator("html").getAttribute("data-theme")) === "dark");
  await night.close();

  // The approved sections, in order, then the FAQ and the closing panel.
  await page.goto(WEB);
  const sections = await page.locator("main > section, main section[aria-labelledby]").evaluateAll((els) => [...new Set(els.map((s) => s.getAttribute("aria-labelledby")))]);
  check(
    "the sections, in order",
    sections.join("|") === "hero-title|how-it-works-title|evidence-title|who-its-for-title|meet-bobby-title|why-hirvello-title|faq-title|closing-title",
    sections.join("|"),
  );

  // How it works: one product window sliding between three screens, the steps as tabs beside it.
  const steps = page.locator("#how-it-works");
  await steps.scrollIntoViewIfNeeded();
  check("how it works", await page.getByRole("heading", { name: "Less searching. More clarity." }).isVisible());
  const stepTabs = page.getByRole("tablist", { name: "How it works, step by step" }).getByRole("tab");
  check("three steps", (await stepTabs.allInnerTexts()).map((t) => t.replace(/\s+/g, " ")).every((t, i) => t.includes(["Roles worth a look", "Know where you stand", "Never left guessing"][i])) && (await stepTabs.count()) === 3);
  check("each screen is one labelled picture, and only the one in view is exposed", (await steps.locator("[role=img][aria-label]").count()) === 3 && (await steps.getByRole("img").count()) === 1);
  const previous = page.getByRole("button", { name: "Previous screen" });
  const next = page.getByRole("button", { name: "Next screen" });
  check("the walkthrough starts at the first screen", (await previous.isDisabled()) && (await stepTabs.nth(0).getAttribute("aria-selected")) === "true");
  await next.click();
  check("Next shows the second screen", (await stepTabs.nth(1).getAttribute("aria-selected")) === "true");
  await stepTabs.nth(1).focus();
  await page.keyboard.press("ArrowDown");
  check("arrow keys move between steps", (await stepTabs.nth(2).getAttribute("aria-selected")) === "true" && (await next.isDisabled()));
  check("the screens out of view can't be reached", (await steps.locator("[role=tabpanel][inert]").count()) === 2);

  // Evidence, not keywords: one fictional application, read by a keyword filter and by Hirvello. Never a score.
  const evidence = page.locator("#evidence");
  await evidence.scrollIntoViewIfNeeded();
  check("the evidence demo", await shows(page.getByRole("heading", { name: "Read the experience. Not just the keywords." })));
  const readings = evidence.getByRole("tablist", { name: "Read the application with" }).getByRole("tab");
  check("two readings of one application", (await readings.allInnerTexts()).map((t) => t.trim()).join("|") === "Keyword filter|Hirvello evidence");
  check("labelled as illustrative, with a fictional applicant", await shows(evidence.getByText("Illustrative · a fictional applicant")));
  await readings.nth(0).click();
  check("the keyword filter finds two of the five words", (await shows(evidence.getByText("2 of 5 words found"))) && (await readings.nth(0).getAttribute("aria-selected")) === "true");
  await readings.nth(1).click();
  check("Hirvello's reading: what each requirement shows", await shows(evidence.getByText("3 shown, 1 partly shown, 1 related experience")));
  check("in the product's own words", (await evidence.getByText("Led work using it.").count()) === 1 && (await evidence.getByText("Listed as a skill, but not described in use.").count()) === 1);
  check("each quoted passage is marked in the résumé", (await evidence.locator("mark").count()) === 4, String(await evidence.locator("mark").count()));
  check(
    "no score anywhere in the demo",
    (await shows(evidence.getByText("No score. The hiring team reads the evidence and decides."))) && !/\b\d+\s*%\s*(match|fit)|\bscore:|\b\d+\s*\/\s*10\b/i.test(await evidence.innerText()),
  );

  // Who it's built for: each audience lights its path into the Hirvello mark and links to its page.
  const ecosystem = page.locator("#who-its-for");
  await ecosystem.scrollIntoViewIfNeeded();
  check("who it's built for", await page.getByRole("heading", { name: "Different needs. One connected platform." }).isVisible());
  const audiences = page.getByRole("tablist", { name: "Who Hirvello is for" }).getByRole("tab");
  const audienceNames = (await audiences.allInnerTexts()).map((t) => t.split("\n").map((line) => line.trim()).filter(Boolean)[1]);
  check("three audiences", audienceNames.join("|") === "Recruiters|Small Business|Candidates", audienceNames.join("|"));
  // Each row's photograph: between its words and its round arrow, one of the site's own files (through Next's image
  // optimiser), described, loaded and 16:9.
  const photos = page.getByRole("tablist", { name: "Who Hirvello is for" }).locator("img");
  await photos.last().scrollIntoViewIfNeeded();
  const photosLoaded = await page
    .waitForFunction(() => [...document.querySelectorAll("#who-its-for [role=tab] img")].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 10000 })
    .then(() => true, () => false);
  const photoFacts = await photos.evaluateAll((imgs) =>
    imgs.map((img) => {
      const url = new URL(img.currentSrc || img.src);
      return { alt: img.alt, own: url.origin === location.origin, file: url.searchParams.get("url") ?? url.pathname, ratio: img.naturalWidth / img.naturalHeight };
    }),
  );
  check(
    "a photograph in each audience row, from the site's own files, described and 16:9",
    photosLoaded && photoFacts.length === 3 && photoFacts.every((photo) => photo.own && /^\/images\/who-its-for\/[a-z-]+\.jpg$/.test(photo.file) && photo.alt.length >= 30 && Math.abs(photo.ratio - 16 / 9) < 0.02),
    JSON.stringify(photoFacts),
  );
  const between = [];
  for (const [position, who] of ["Recruiters", "Small Business", "Candidates"].entries()) {
    const [words, photo, arrow] = await Promise.all([
      audiences.nth(position).getByText(who, { exact: true }).boundingBox(),
      photos.nth(position).boundingBox(),
      ecosystem.getByRole("link", { name: `Hirvello for ${who.toLowerCase()}` }).boundingBox(),
    ]);
    between.push(photo.x >= words.x + words.width && photo.x + photo.width <= arrow.x && photo.y < words.y + words.height);
  }
  check("each photograph sits between its row's words and its arrow", between.every(Boolean), JSON.stringify(between));
  await audiences.nth(2).click();
  check("candidates: their workspace", (await audiences.nth(2).getAttribute("aria-selected")) === "true" && (await ecosystem.getByText("Career workspace").isVisible()));
  check("the chosen audience links to its page", (await ecosystem.getByRole("link", { name: /Explore candidates/ }).getAttribute("href")) === "/for-candidates");

  // Meet Bobby: sample conversations, labelled as samples, where a person makes every decision.
  const bobby = page.locator("#meet-bobby");
  await bobby.scrollIntoViewIfNeeded();
  check("Meet Bobby", await page.getByRole("heading", { name: "Less busywork. More human decisions." }).isVisible());
  check("Bobby's conversations are labelled as samples", (await bobby.getByText("Sample conversation · no real actions taken").isVisible()) && (await bobby.getByText(/^Illustrative demo\./).isVisible()));
  const scenarios = page.getByRole("tablist", { name: "Sample conversations" }).getByRole("tab");
  check("three sample conversations", (await scenarios.count()) === 3);
  await scenarios.nth(1).click();
  check("Bobby's answer arrives, and is read out once", await shows(bobby.locator("p.sr-only[aria-live]", { hasText: /^Bobby: Three applicants/ })));
  check("nothing moves without a person", await bobby.getByText("No one is moved or contacted without your decision.").isVisible());
  check("no sample candidates by name", (await page.getByText(/Maya Chen|Daniel Okafor|Priya Raman|Strong fit/).count()) === 0);

  // Why Hirvello: three principles, one at a time.
  const principles = page.getByRole("tablist", { name: "Hirvello’s principles" }).getByRole("tab");
  check("three principles", (await principles.count()) === 3);
  await principles.nth(1).click();
  check("people decide", await page.getByText("Principle 02 / People").isVisible());

  // Scrolled through at a reader's pace, every part has come in: nothing is left hidden.
  await page.evaluate(() => window.scrollTo(0, 0));
  for (let y = 0; y < (await page.evaluate(() => document.documentElement.scrollHeight)); y += 450) {
    await page.mouse.wheel(0, 450);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(1500);
  const waiting = await page.evaluate(() => [...document.querySelectorAll("[data-reveal]:not([data-revealed])")].map((el) => el.outerHTML.slice(0, 80)));
  check("scrolled through, every part has come in", waiting.length === 0, JSON.stringify(waiting.slice(0, 3)));

  // The FAQ, and structured data that says only what it shows.
  const faq = page.locator("#faq");
  await faq.scrollIntoViewIfNeeded();
  await faq.locator("summary").first().click();
  check("an FAQ answer opens", await faq.locator("details").first().evaluate((d) => d.open));
  check("FAQ structured data", (await page.locator("script[type='application/ld+json']").allTextContents()).some((t) => t.includes("FAQPage")));

  const closing = page.locator("section[aria-labelledby=closing-title]");
  await closing.scrollIntoViewIfNeeded();
  check("closing line", await closing.getByRole("heading", { name: "Ready to hire with more clarity?" }).isVisible());
  check("closing: Get started", (await closing.getByRole("link", { name: "Get started" }).getAttribute("href")) === "/start");
  const closingDemo = closing.getByRole("link", { name: /^Book a demo/ });
  check("closing: Book a demo opens the booking page in a new tab", (await closingDemo.getAttribute("href")) === BOOKING && (await closingDemo.getAttribute("target")) === "_blank");
  check("closing: no beta label", (await closing.getByText(/beta is open/i).count()) === 0);
  const footer = page.getByRole("contentinfo");
  await footer.scrollIntoViewIfNeeded();
  // The home page ends on its closing panel: the footer's own invitation is left off here (it stays on the other pages).
  check("home: one closing invitation", (await page.getByText("Better hiring starts here.").count()) === 0 && (await footer.getByRole("link", { name: "Get started" }).count()) === 0);
  const footerLinks = {
    Product: "/product",
    "How it works": "/#how-it-works",
    Pricing: "/pricing",
    Recruiters: "/for-recruiters",
    "Small Business": "/for-small-businesses",
    "Find jobs": "/jobs",
    "Find gigs": "/gigs",
    "For candidates": "/for-candidates",
    About: "/about",
    Careers: "/about/careers",
    Contact: "/contact",
  };
  for (const [label, href] of Object.entries(footerLinks)) {
    check(`footer: ${label}`, (await footer.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: label, exact: true }).getAttribute("href")) === href);
  }
  check("footer: Book a demo opens in a new tab", (await footer.getByRole("link", { name: /^Book a demo/ }).getAttribute("target")) === "_blank");
  check("footer: no Business HQ", (await footer.getByRole("link", { name: "Business HQ" }).count()) === 0);
  for (const heading of ["Product", "Hiring", "Candidates", "Company", "Follow Hirvello"]) {
    check(`footer heading: ${heading}`, await footer.locator("p", { hasText: new RegExp(`^${heading}$`) }).isVisible());
  }
  // The networks are named either way; they're links only when their address is configured (HIRVELLO_*_URL).
  for (const network of ["LinkedIn", "Instagram"]) {
    const link = footer.getByRole("link", { name: new RegExp(`^Hirvello on ${network}`) });
    if (await link.count()) {
      const href = await link.getAttribute("href");
      check(`footer: ${network} opens in a new tab`, (await link.getAttribute("target")) === "_blank" && (await link.getAttribute("rel")) === "noopener noreferrer" && href.startsWith("https://"), href);
    } else {
      check(`footer: ${network} named, not linked`, await footer.getByText(network, { exact: true }).isVisible());
    }
  }
  check("footer copyright", await footer.getByText("© 2026 Hirvello").isVisible());
  check("footer: the theme switch", await footer.getByRole("button", { name: "Dark mode" }).isVisible());
  check("footer: no card around it", (await footer.locator(".sky-card, .glass").count()) === 0);
  check("no made-up claims", !(await page.content()).match(/customers love|trusted by|backed by|funding|market leader/i));
  // The footer's How it works lands on the walkthrough.
  await footer.getByRole("link", { name: "How it works", exact: true }).click();
  await page.waitForTimeout(1000);
  const stepsTop = await page.evaluate(() => document.getElementById("how-it-works").getBoundingClientRect().top);
  check("How it works scrolls to the walkthrough", stepsTop < 160, `top ${stepsTop}`);

  // Business HQ, the employer's version of the home page: no longer in the navigation, but still at its own address,
  // with its headline, ways in and first conversation.
  await page.goto(`${WEB}/business`);
  check("Business HQ headline", await shows(page.getByRole("heading", { level: 1, name: /^Busy day\?\s*Bobby’s got you\.$/ })));
  const businessHero = page.locator("section[aria-labelledby=hero-title]");
  const heroDemo = businessHero.getByRole("link", { name: /^Book a demo/ });
  check("Business HQ: Book a demo opens the booking page in a new tab", (await heroDemo.getAttribute("href")) === BOOKING
    && (await heroDemo.getAttribute("target")) === "_blank" && (await heroDemo.getAttribute("rel")) === "noopener noreferrer");
  check("Book a demo tells screen readers it opens a new tab", /opens in a new tab/.test(await heroDemo.textContent()));
  check("Business HQ: Get started", (await businessHero.getByRole("link", { name: "Get started" }).getAttribute("href")) === "/start");
  check("Business HQ: the same laptop and demo", await businessHero.getByRole("img", { name: /on a laptop/ }).isVisible());
  check("Business HQ: Bobby starts on reviewing candidates", (await page.getByRole("tablist", { name: "Sample conversations" }).getByRole("tab").nth(1).getAttribute("aria-selected")) === "true");
  const businessSteps = page.locator("#how-it-works");
  await businessSteps.scrollIntoViewIfNeeded();
  check("Business HQ: how it works", await page.getByRole("heading", { name: "Three steps. No noise." }).isVisible());
  const businessTabs = (await page.getByRole("tablist", { name: "How it works, step by step" }).getByRole("tab").allInnerTexts()).join(" ");
  check("Business HQ: an employer's three steps", ["Say who you need", "See the real ones", "Keep everyone informed"].every((title) => businessTabs.includes(title)), businessTabs);
  check("Business HQ: closing line", await page.locator("section[aria-labelledby=closing-title]").getByRole("heading", { name: "Ready to hire with more clarity?" }).isVisible());

  // What search engines get: both home pages in the sitemap, the signed-in areas kept out.
  const robots = await (await fetch(`${WEB}/robots.txt`)).text();
  check("robots.txt keeps the portals out and names the sitemap", /Disallow: \/recruiter/.test(robots) && /Disallow: \/candidate/.test(robots) && /Sitemap: /.test(robots), robots);
  const sitemap = await (await fetch(`${WEB}/sitemap.xml`)).text();
  check("the sitemap lists both home pages", /<loc>[^<]*\/business<\/loc>/.test(sitemap) && /<loc>https?:\/\/[^/<]+\/?<\/loc>/.test(sitemap));
  check("Business HQ names its own address", (await page.locator('link[rel="canonical"]').getAttribute("href"))?.endsWith("/business"));

  // The concierge, on Get started: it reads what you type and opens the flow that fits; when it can't tell, it asks.
  await page.goto(`${WEB}/start`);
  const concierge = page.getByPlaceholder("Tell Bobby what you're looking for...");
  check("concierge question", await page.getByRole("heading", { name: "Not sure where to start?" }).isVisible());
  check("concierge promise", await page.getByText("We'll guide you to the right place.").isVisible());
  await concierge.scrollIntoViewIfNeeded();
  await page.getByRole("form", { name: "Your hiring concierge" }).locator("button[type=submit]").click();
  check("concierge asks for a few words first", (await page.getByText("Tell us a little about what you need first.").isVisible()) && new URL(page.url()).pathname === "/start", page.url());
  const ask = async (text) => {
    await page.goto(`${WEB}/start`);
    await concierge.fill(text);
    await concierge.press("Enter");
  };
  await ask("I'm a recruiter looking for developers.");
  await page.waitForURL("**/login?as=recruiter");
  check("recruiter intent opens the recruiter sign-in", (await page.getByRole("heading", { name: "Welcome back" }).isVisible()) && (await page.getByText("Recruiter workspace").first().isVisible()));
  await ask("I'm hiring staff for my café.");
  await page.waitForURL("**/signup/business");
  check("small-business intent opens Simple Hire's onboarding", await page.getByRole("heading", { name: "Start hiring with Simple Hire" }).isVisible());
  await ask("Help me find work.");
  await page.waitForURL("**/login?as=candidate");
  check("candidate intent opens the candidate sign-in", (await page.getByRole("heading", { name: "Welcome back" }).isVisible()) && (await page.getByText("Candidate portal").first().isVisible()));
  await ask("I want to find talent.");
  const choice = page.getByRole("dialog", { name: "Which of these is you?" });
  check("an unclear request asks who you are", (await choice.isVisible()) && page.url() === `${WEB}/start`);
  for (const label of ["I'm a recruiter", "I own a small business", "I'm looking for a job"]) {
    check(`choice: ${label}`, await choice.getByRole("link", { name: new RegExp(`^${label}`) }).isVisible());
  }
  await choice.getByRole("link", { name: /^I own a small business/ }).click();
  await page.waitForURL("**/signup/business");
  check("the choice opens that flow", page.url().endsWith("/signup/business"));

  await page.goto(`${WEB}/pricing`);
  check("pricing page", await page.getByRole("heading", { level: 1, name: "Simple plans for every side of hiring." }).isVisible());
  check("pricing: the beta notice while payments are off", await page.getByRole("note").filter({ hasText: "nothing is charged" }).isVisible());
  check("pricing: candidates first, with the catalog's prices", (await page.getByRole("tab", { name: "Candidates", selected: true }).count()) === 1 && (await page.getByText("$9.99", { exact: true }).first().isVisible()));
  await page.getByRole("radio", { name: "Annual" }).click();
  check("pricing: annual is ten months", await page.getByText("$99.90 billed yearly, saving $19.98").isVisible());
  check("pricing: the address remembers", page.url().includes("for=candidates") && page.url().includes("billing=annual"));
  await page.getByRole("tab", { name: "Recruiting teams" }).click();
  check("pricing: recruiting plans book a demo", (await page.getByRole("tabpanel").getByRole("link", { name: /^Book a demo/ }).count()) === 3);
  check("pricing: planned features say so", await page.getByRole("tabpanel").getByText("Coming soon").first().isVisible());
  check("pricing: every plan is in the page for search engines", (await page.locator("main").textContent()).includes("Start hiring free"));
  const pageFooter = page.getByRole("contentinfo");
  check("other pages keep the footer invitation", await pageFooter.getByRole("heading", { name: "Better hiring starts here." }).isVisible());
  check("footer: Get started signs up", (await pageFooter.getByRole("link", { name: "Get started" }).getAttribute("href")) === "/start");

  await page.goto(`${WEB}/for-small-businesses`);
  check("small business page", await page.getByRole("heading", { name: "Hiring shouldn't require learning recruiting software." }).isVisible());
  const hireSteps = (await page.locator("#small-business ol > li p:first-child").allInnerTexts()).join(" | ");
  check("small business: four steps, in order", hireSteps === "Post a job | See who applied | Contact the ones you like | Set up an interview", hireSteps);
  await page.goto(`${WEB}/for-candidates`);
  check("candidates page", await page.getByRole("heading", { name: "Know where every application stands." }).isVisible());
  check("candidates: the example is labelled as one", await page.getByText(/^An example account\./).isVisible());
  await page.goto(`${WEB}/for-recruiters`);
  check("recruiters page", await page.getByRole("heading", { name: "A workspace that keeps every candidate informed." }).isVisible());
  for (const group of ["Your pipeline", "Nobody left waiting", "Help along the way"]) {
    check(`recruiters: ${group}`, await page.getByRole("heading", { name: group, exact: true }).isVisible());
  }
  await page.goto(`${WEB}/about`);
  check("about page", await page.getByRole("heading", { name: "Hiring shouldn't go quiet." }).isVisible());
  await page.goto(`${WEB}/product`);
  check("product page", await page.getByRole("heading", { name: "What Hirvello does." }).isVisible());
  check("product: five numbered rows, each with its audience's page", (await page.locator("#product ol > li").count()) === 5 && (await page.locator('#product ol a[href^="/for-"]').count()) === 5);
  await page.goto(`${WEB}/about/careers`);
  check("company careers page", await page.getByRole("heading", { name: "Help hiring stop going quiet." }).isVisible());
  // Every page opens its sections the approved way: a short label after a small teal dot, over a regular-weight headline.
  for (const path of ["/", "/product", "/for-recruiters", "/pricing"]) {
    await page.goto(`${WEB}${path}`);
    check(`${path}: labels with the teal dot`, (await page.locator("main p > span[aria-hidden][class~=\"size-1.5\"].rounded-full").count()) >= 1);
    check(`${path}: regular-weight headlines`, (await page.locator("main h1, main h2").first().evaluate((h) => getComputedStyle(h).fontWeight)) === "400");
  }
  await page.keyboard.press("Tab");
  check("skip link comes first and lands on the page", (await page.evaluate(() => document.activeElement?.textContent)) === "Skip to content");
  await page.keyboard.press("Enter");
  check("skip link target", page.url().endsWith("#main") && (await page.locator("main#main").count()) === 1);
  await page.goto(`${WEB}/start`);
  check("Get started asks how you'll use it", await page.getByRole("heading", { name: "How will you use Hirvello?" }).isVisible());
  check("Get started offers three ways in", (await page.locator("[data-testid=ways-in] > li").count()) === 3);

  await page.goto(`${WEB}/contact`);
  // Two ways in, each with its own address, and one form that reaches the team its topic names.
  for (const [title, address] of [["Business inquiries", "business@hirvello.com"], ["Customer support", "support@hirvello.com"]]) {
    const main = page.locator("main");
    check(`contact: ${title}`, (await main.getByRole("heading", { name: title }).isVisible()) && (await main.getByRole("link", { name: address }).getAttribute("href")) === `mailto:${address}`);
  }
  await page.getByRole("button", { name: "Send message" }).click();
  check("contact form asks for a subject", await page.getByText("Add a subject.").isVisible());
  await page.getByLabel("Customer support").check();
  await page.fill("#contact-name", "Priya Nair");
  await page.fill("#contact-email", "priya@northwind.example");
  await page.fill("#contact-subject", "Can't see my applicants");
  await page.fill("#contact-message", "The Today page is empty since this morning.");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByText("Thanks, Priya. Your message reached our support team").waitFor({ timeout: 10000 });
  const stored = await sql("select topic, email, message from contact_requests order by created_at desc limit 1");
  check(
    "support request stored with its subject",
    stored[0]?.topic === "support" && stored[0]?.email === "priya@northwind.example" && stored[0]?.message.startsWith("Subject: Can't see my applicants"),
  );
  const footerMail = await page.getByRole("contentinfo").locator('a[href^="mailto:"]').evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  check("footer: business and support addresses", footerMail.join(" ") === "mailto:business@hirvello.com mailto:support@hirvello.com", footerMail.join(" "));
  await page.goto(`${WEB}/about`);
  for (const [name, address] of [["Subhash Galla", "subhash@hirvello.com"], ["Jordan Curri", "jordan.curri@hirvello.com"]]) {
    check(`about: ${name}`, (await page.getByText(name, { exact: true }).isVisible()) && (await page.getByRole("link", { name: address }).count()) === 1);
  }

  // Book a demo is the Google Calendar booking page: a click opens it in a new tab (the page itself is Google's, so it's
  // answered here without leaving the test machine), and the old /book-a-demo address redirects there.
  await page.context().route(`${BOOKING}**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Booking</title>" }));
  await page.goto(`${WEB}/business`);
  const [booking] = await Promise.all([
    page.waitForEvent("popup"),
    page.locator("section[aria-labelledby=hero-title]").getByRole("link", { name: /^Book a demo/ }).click(),
  ]);
  check("Book a demo opens the booking page in a new tab", booking.url() === BOOKING && page.url() === `${WEB}/business`);
  check("the booking tab can't reach back into Hirvello", (await booking.evaluate(() => window.opener)) === null);
  await booking.close();
  const old = await fetch(`${WEB}/book-a-demo`, { redirect: "manual" });
  check("/book-a-demo redirects to the booking page", [307, 308].includes(old.status) && old.headers.get("location") === BOOKING, `${old.status} ${old.headers.get("location")}`);

  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await page.waitForURL("**/privacy");
  check("privacy page says it's a draft", await page.getByText(/not legal advice/).isVisible());
  await page.goto(`${WEB}/terms`);
  check("terms page says it's a draft", await page.getByText(/not legal advice/).isVisible());

  await page.goto(WEB);
  await page.getByRole("banner").getByRole("link", { name: "My Hirvello", exact: true }).click();
  await page.waitForURL("**/start");
  check("My Hirvello asks how you'll use Hirvello", await page.getByRole("heading", { name: "How will you use Hirvello?" }).isVisible());
  // The old Sign in chooser now goes to the one sign-in page, keeping where it was going.
  await page.goto(`${WEB}/signin?next=%2Fcandidate`);
  await page.waitForURL("**/login?next=%2Fcandidate");
  check("/signin goes to the one sign-in page", await page.getByRole("heading", { name: "Welcome back" }).isVisible());

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const small = await phone.newPage();
  await small.goto(WEB);
  const overflow = await small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("no sideways scroll on a phone", overflow <= 1, `overflow ${overflow}px`);
  // On a phone an audience row's photograph goes under its words, its space kept before it loads (it loads lazily).
  const phoneRow = small.getByRole("tablist", { name: "Who Hirvello is for" }).getByRole("tab").first();
  const [phoneWords, phonePhoto] = await Promise.all([phoneRow.getByText("Recruiters", { exact: true }).boundingBox(), phoneRow.locator("img").boundingBox()]);
  check(
    "on a phone the photograph sits under its row's words, its space kept",
    phonePhoto.y >= phoneWords.y + phoneWords.height && phonePhoto.width >= 200 && Math.abs(phonePhoto.width / phonePhoto.height - 16 / 9) < 0.02,
    JSON.stringify({ phoneWords, phonePhoto }),
  );
  await small.getByRole("button", { name: "Open menu" }).click();
  check("phone menu opens", await small.locator("#site-menu").isVisible());
  const menuLinks = (await small.locator("#site-menu a").allInnerTexts()).map((text) => text.replace(/\s*\(opens in a new tab\)/, "").trim());
  check("phone menu: navigation and account links", menuLinks.join("|") === "Product|How it works|Recruiters|Small Business|Candidates|Pricing|Find jobs|Find gigs|My Hirvello", menuLinks.join("|"));
  check("phone menu: the theme switch", await small.locator("#site-menu").getByRole("button", { name: "Dark mode" }).isVisible());
  await small.keyboard.press("Escape");
  check("phone menu closes on Escape", (await small.locator("#site-menu").count()) === 0);
  await small.getByRole("button", { name: "Open menu" }).click();
  await small.screenshot({ path: path.join(SHOTS, "site-phone.png"), fullPage: false });
  await page.goto(WEB);
  await page.screenshot({ path: path.join(SHOTS, "site.png"), fullPage: true });
  check("no page errors on the website", errors.length === 0, errors.join(" | "));
  await phone.close();
  await context.close();
}

async function candidateSignup(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = `test.candidate.${Date.now()}@inbox.example`;
  const [role] = await sql("select id from jobs where title='Kitchen Assistant' limit 1");
  const next = `/jobs/${role.id}/apply`;
  await page.goto(`${WEB}/signup?next=${encodeURIComponent(next)}`);
  await page.setViewportSize({ width: 375, height: 812 });
  const fits = await page.evaluate(() => {
    const password = document.getElementById("password")?.getBoundingClientRect();
    const confirm = document.getElementById("confirm-password")?.getBoundingClientRect();
    return Boolean(password && confirm) && confirm.top > password.bottom && confirm.width === password.width && confirm.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
  });
  check("on a phone, the confirmation sits below the password, as wide, with nothing off the screen", fits);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.fill("#full-name", "Test Candidate");
  await page.fill("#email", email);
  await page.fill("#password", "short1");
  await page.getByRole("button", { name: "Create account" }).click();
  check("weak password refused", await page.getByText("Use at least 8 characters.").isVisible());
  await page.fill("#password", "river-lamp-42");
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  check("password visibility toggle", await page.locator("#password").getAttribute("type") === "text");
  check("each password field shows on its own", (await page.locator("#confirm-password").getAttribute("type")) === "password");
  await page.getByRole("button", { name: "Hide password", exact: true }).click();
  await page.getByRole("button", { name: "Show password confirmation" }).click();
  check("the confirmation has its own show/hide", (await page.locator("#confirm-password").getAttribute("type")) === "text" && (await page.locator("#password").getAttribute("type")) === "password");
  await page.getByRole("button", { name: "Hide password confirmation" }).click();
  check(
    "both password fields are new-password, for password managers",
    (await page.locator("#password").getAttribute("autocomplete")) === "new-password" && (await page.locator("#confirm-password").getAttribute("autocomplete")) === "new-password",
  );
  // Keyboard: the password, its button, then the confirmation and its button, in that order.
  await page.focus("#password");
  await page.keyboard.press("Tab");
  check("tab from the password reaches its show/hide", await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Show password"));
  await page.keyboard.press("Tab");
  check("then the confirmation", await page.evaluate(() => document.activeElement?.id === "confirm-password"));
  await page.keyboard.type("river-lamp-x");
  const confirmation = page.getByTestId("password-confirmation");
  check("a confirmation that can't match says so while it's typed", (await confirmation.textContent()) === "The passwords don't match." && (await page.locator("#confirm-password").getAttribute("aria-invalid")) === "true");
  await page.getByRole("button", { name: "Create account" }).click();
  check("mismatched passwords aren't sent", (await page.getByText("Check your email to verify your account.").count()) === 0 && (await lastLink(email, "signup")) === null);
  await page.fill("#confirm-password", "river-lamp-42");
  check("a matching confirmation says so", (await confirmation.textContent()) === "Passwords match." && (await page.locator("#confirm-password").getAttribute("aria-invalid")) === "false");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Check your email to verify your account.").waitFor({ timeout: 10000 });
  check("signup asks to verify the email", true);
  const link = await lastLink(email, "signup");
  check("verification email sent", Boolean(link));
  await page.goto(link);
  await page.waitForURL(`${WEB}${next}`, { timeout: 20000 });
  check("email signup preserves the selected application", await shows(page.getByRole("heading", { name: "Applying as Test Candidate" })));
  const rows = await sql("select c.first_name, c.last_name, u.role from candidates c join users u on u.id = c.user_id where c.email = $1", [email]);
  check("candidate account created with the names given", rows[0]?.first_name === "Test" && rows[0]?.last_name === "Candidate" && rows[0]?.role === "candidate");
  await page.goto(`${WEB}/candidate`);
  await page.screenshot({ path: path.join(SHOTS, "candidate-new.png") });
  await signOutAll(context);
  await signIn(page, email, "candidate", "river-lamp-42");
  await page.waitForURL("**/candidate**", { timeout: 20000 });
  check("Test Candidate signs in with email and password", page.url().includes("/candidate"));
  await context.close();
}

async function applyFirst(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = `nora.quinn.${Date.now()}@inbox.example`;
  await page.goto(`${WEB}/careers`);
  await page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Kitchen Assistant", exact: true }) }).getByRole("link", { name: "View details" }).click();
  await page.waitForURL("**/jobs/**");
  check("careers page shows the pay", await shows(page.getByText("$18 an hour").first()));
  check("careers page shows the days", await shows(page.getByText("Friday + Saturday", { exact: true })));
  await page.getByRole("link", { name: /Apply/ }).first().click();
  await page.waitForURL("**/apply");
  await page.fill("#apply-first-name", "Nora");
  await page.fill("#apply-last-name", "Quinn");
  await page.fill("#apply-email", email);
  await page.fill("#apply-phone", "+1 503 555 0190");
  check("sharing the number is asked, unticked", !(await page.locator("#apply-phone-consent").isChecked()));
  await page.check("#apply-phone-consent");
  await page.fill("#apply-linkedin", "linkedin.com/in/nora-quinn");
  await page.fill("#apply-experience", "Line cook at a diner for two years.");
  await page.setInputFiles("#apply-resume", PDF);
  await page.getByRole("button", { name: "Submit application" }).click();
  check("days are required for this job", await page.getByText("Choose the days you can work.").isVisible());
  await page.getByLabel("Friday").check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await page.getByText("Your application has been submitted. Create your Hirvello password").waitFor({ timeout: 15000 });
  check("submitted, with the create-your-password message", true);
  const application = await sql(
    "select a.phone, a.availability, a.experience_note, a.linkedin_url from applications a join candidates c on c.id = a.candidate_id where c.email = $1",
    [email],
  );
  check("application stored with what was given", application[0]?.phone === "+1 503 555 0190" && JSON.stringify(application[0]?.availability) === '["friday"]');
  const link = await lastLink(email, "invite");
  check("activation link emailed", Boolean(link));
  await page.goto(link);
  await page.waitForURL("**/welcome", { timeout: 20000 });
  check("activation opens Create your Hirvello password", await page.getByRole("heading", { name: "Create your Hirvello password" }).isVisible());
  await page.fill("#password", "Kitchen-2026");
  await page.fill("#confirm-password", "Kitchen-2026");
  await page.getByRole("button", { name: "Create password and open my portal" }).click();
  await page.waitForURL("**/candidate", { timeout: 20000 });
  check("their application is in the portal", await shows(page.getByText("Kitchen Assistant").first()));
  const portal = await page.locator("main").innerText();
  check("the portal names Sam's Cafe's own contact", !portal.includes("Alex") && portal.includes("Sam"));
  await signOutAll(context);
  await signIn(page, email, "candidate", "Kitchen-2026");
  await page.waitForURL("**/candidate**", { timeout: 20000 });
  check("signs in with the new password, application there", await shows(page.getByText("Kitchen Assistant").first()));
  await page.screenshot({ path: path.join(SHOTS, "apply-first-portal.png") });
  await context.close();
}

async function sophiaElsewhere(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${WEB}/careers`);
  await page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Platform Engineer", exact: true }) }).getByRole("link", { name: "View details" }).click();
  await page.getByRole("link", { name: /Apply/ }).first().click();
  await page.waitForURL("**/apply");
  await page.fill("#apply-first-name", "Sophia");
  await page.fill("#apply-last-name", "Martinez");
  await page.fill("#apply-email", "sophia.martinez@example.com");
  await page.fill("#apply-phone", "+44 20 7946 0958");
  await page.setInputFiles("#apply-resume", PDF);
  await page.getByRole("button", { name: "Submit application" }).click();
  // A first run: she already has an account. A rerun: she already applied to this one.
  await page.getByText(/You already have a Hirvello account|You've applied for/).first().waitFor({ timeout: 15000 });
  check("Sophia is told she already has an account", true);
  const people = await sql("select count(*)::int as n from candidates where email = 'sophia.martinez@example.com'");
  const accounts = await sql("select count(*)::int as n from users where email = 'sophia.martinez@example.com'");
  check("no second candidate or account for Sophia", people[0].n === 1 && accounts[0].n === 1);
  await signIn(page, "sophia.martinez@example.com", "candidate");
  await page.waitForURL("**/candidate**", { timeout: 20000 });
  await page.goto(`${WEB}/candidate/applications`);
  check("the new application is in Sophia's portal", await shows(page.getByText("Platform Engineer").first()));
  check("her other employers are still there", await page.getByText("Harbor Robotics").first().isVisible());
  await signOutAll(context);
  await signIn(page, "sophia.martinez@example.com", "business");
  check("a candidate on the small business sign-in is stopped", await shows(page.getByText("This is a candidate account.")));
  await signIn(page, "sophia.martinez@example.com", "recruiter");
  check("and on the recruiter sign-in", await shows(page.getByText("This is a candidate account.")));
  check("and her session is ended, not kept", (await context.cookies()).every((cookie) => !/-auth-token/.test(cookie.name)));
  await context.close();
}

async function alex(browser) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  await signIn(page, "alex.chen@encord.example", "recruiter");
  await page.waitForURL("**/recruiter**", { timeout: 20000 });
  check("Alex lands in the full workspace", page.url().includes("/recruiter"));
  for (const label of ["Today", "Candidates", "Jobs", "Interviews", "Messages", "Analytics", "Ask Bobby", "Settings"]) {
    check(`full workspace nav: ${label}`, (await page.getByRole("link", { name: label, exact: false }).count()) > 0);
  }
  await page.goto(`${WEB}/recruiter/candidates`);
  await page.getByText("Sophia Martinez").first().waitFor({ timeout: 15000 });
  const text = await page.locator("main").innerText();
  check("Alex sees Encord's pipeline", text.includes("Sophia Martinez"));
  check("Alex never sees Sam's Cafe applicants", !text.includes("Maria Lopez") && !text.includes("Sam's Cafe"));
  await page.goto(`${WEB}/recruiter/today`);
  check("Today still works", await page.getByRole("heading").first().isVisible());
  await page.goto(`${WEB}/hire`);
  await page.waitForURL("**/recruiter**", { timeout: 15000 });
  check("Simple Hire sends a full workspace to /recruiter", page.url().includes("/recruiter"));
  await page.goto(`${WEB}/recruiter/settings`);
  check("Alex sees the company's settings, read-only", await shows(page.getByText("Only your company's admin can change these.")));
  check("how the company hires is shown, not switchable", (await page.getByTestId("workspace-mode").innerText()).includes("Full Recruiting Workspace") && (await page.locator('input[name="workspace-mode"]').count()) === 0);
  check("no team invitations without Hirvello's permission", (await page.getByTestId("team-invitations").count()) === 0);
  await page.screenshot({ path: path.join(SHOTS, "alex.png") });
  await context.close();
}

async function sam(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, "sam@samscafe.example", "business");
  await page.waitForURL("**/hire", { timeout: 20000 });
  check("Sam lands in Simple Hire", page.url().endsWith("/hire"));
  check("What would you like to do?", await page.getByRole("heading", { name: "What would you like to do?" }).isVisible());
  for (const label of ["Post a job", "See applicants", "Contact candidates", "Schedule interview"]) {
    check(`big option: ${label}`, await page.getByRole("button", { name: label }).isVisible());
  }
  const nav = await page.getByRole("navigation", { name: "Simple Hire" }).first().innerText();
  check("minimal navigation", ["Home", "Jobs", "Applicants", "Messages"].every((label) => nav.includes(label)) && !/Analytics|Today|Interviews/.test(nav));
  check("no recruiting jargon on Home", !/SLA|pipeline|stage|Analytics/i.test(await page.locator("main").innerText()));
  await page.screenshot({ path: path.join(SHOTS, "sam-home.png") });
  await page.goto(`${WEB}/recruiter`);
  await page.waitForURL("**/hire", { timeout: 15000 });
  check("the full workspace sends Sam to Simple Hire", page.url().endsWith("/hire"));

  // Post a job by describing it.
  await page.fill("#hire-start", "Post a cashier job paying $16 an hour for weekend shifts.");
  await page.keyboard.press("Enter");
  await page.getByText("Ready to post").first().waitFor({ timeout: 20000 });
  await page.getByText("Ready to post", { exact: true }).first().waitFor({ timeout: 20000 });
  const cardText = await page.locator("main").innerText();
  check("Ready to post: Cashier", cardText.includes("Cashier"));
  check("preview: $16/hour", cardText.includes("$16/hour"));
  check("preview: weekend shifts", cardText.includes("Weekend shifts"));
  check("no giant form before Edit", (await page.locator('input[id$="-pay"]').count()) === 0);
  await page.getByRole("button", { name: "Edit" }).first().click();
  check("Edit opens the short form", (await page.locator('input[id$="-pay"]').count()) === 1);
  await page.getByRole("button", { name: "Post Job" }).first().click();
  await page.getByRole("button", { name: "Posting…" }).first().waitFor({ state: "detached", timeout: 20000 });
  const jobs = await sql("select j.status, j.pay, j.shift, j.work_days from jobs j join companies c on c.id = j.company_id where c.slug = 'sams-cafe' and j.title = 'Cashier'");
  check("the cashier job is posted and open", jobs[0]?.status === "open" && jobs[0]?.pay === "$16/hour");
  await page.screenshot({ path: path.join(SHOTS, "sam-posted.png") });

  // Demo applicants apply, the way real ones do (run.sh exports the backend's settings for this).
  const out = execFileSync(PYTHON, ["-m", "app.db.demo_applicants", "Cashier", "--company", "sams-cafe"], {
    cwd: HERE,
    encoding: "utf-8",
  });
  check("demo applicants applied", out.includes("6 demo applicants applied"), out.trim());

  await page.goto(`${WEB}/hire`);
  await page.fill("#hire-start", "Show me 3 applicants available weekends with customer service experience.");
  await page.keyboard.press("Enter");
  await page.getByText("Grace Liu").first().waitFor({ timeout: 20000 });
  const list = await page.locator("main").innerText();
  check("three applicants, with reasons", ["Grace Liu", "Omar Haddad", "Priya Raman"].every((name) => list.includes(name)));
  check("reasons are shown", list.includes("Cashier experience") && list.includes("Saturday available") && list.includes("Sunday available"));
  check("no score shown", !/score|rank/i.test(list));
  for (const name of ["Grace Liu", "Omar Haddad", "Priya Raman"]) await page.getByLabel(`Choose ${name}`).check();
  await page.screenshot({ path: path.join(SHOTS, "sam-applicants.png"), fullPage: true });

  await page.fill("#hire-prompt", "Show me their phone numbers.");
  await page.keyboard.press("Enter");
  await page.getByText("+1 503 555 0151").first().waitFor({ timeout: 20000 });
  const contacts = await page.locator("main").innerText();
  check("only the three chosen applicants' numbers", ["+1 503 555 0151", "+1 503 555 0152", "+1 503 555 0153"].every((number) => contacts.includes(number)) && !contacts.includes("+1 503 555 0154") && !contacts.includes("+1 503 555 0141"));
  check("each with the role they applied for", contacts.includes("Applied for Cashier"));

  await page.fill("#hire-prompt", "Ask them if they can interview Tuesday afternoon.");
  await page.keyboard.press("Enter");
  await page.getByText("Interview requests to send").first().waitFor({ timeout: 30000 });
  const requests = await page.locator("main").innerText();
  check("interview window shown", requests.includes("between 1 PM and 5 PM"));
  check("no calendar claimed", requests.includes("No calendar is connected"));
  const before = await sql("select count(*)::int as n from messages m join applications a on a.id = m.application_id join jobs j on j.id = a.job_id where j.title = 'Cashier'");
  check("nothing sent before Send", before[0].n === 0);
  await page.getByRole("button", { name: /Send 3 messages/ }).click();
  await page.getByText("Sent, interview booked").first().waitFor({ timeout: 30000 });
  const after = await sql("select count(*)::int as n from interviews i join applications a on a.id = i.application_id join jobs j on j.id = a.job_id where j.title = 'Cashier'");
  check("three interviews recorded after Send", after[0].n === 3);
  await page.screenshot({ path: path.join(SHOTS, "sam-sent.png"), fullPage: true });

  await page.goto(`${WEB}/hire/jobs`);
  await page.screenshot({ path: path.join(SHOTS, "sam-jobs.png"), fullPage: true });
  check("Jobs lists the cashier job", await shows(page.getByText("Cashier").first()));
  await page.goto(`${WEB}/hire/applicants`);
  await page.screenshot({ path: path.join(SHOTS, "sam-applicants-page.png") });
  check("Applicants shows the days they can work", await shows(page.getByText("Can work:").first()));
  await page.goto(`${WEB}/hire/messages`);
  await page.screenshot({ path: path.join(SHOTS, "sam-messages.png") });
  check("Messages has the conversations", await shows(page.getByText("Grace Liu").first()));
  check("no page errors in Simple Hire", errors.length === 0, errors.join(" | "));
  await context.close();

  // On a phone: the bottom bar, and nothing wider than the screen.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const small = await phone.newPage();
  await signIn(small, "sam@samscafe.example", "business");
  await small.waitForURL("**/hire", { timeout: 20000 });
  for (const where of ["/hire", "/hire/jobs", "/hire/applicants", "/hire/messages", "/hire/settings"]) {
    await small.goto(`${WEB}${where}`);
    await small.locator("main").waitFor();
    const overflow = await small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`phone: ${where} fits the screen`, overflow <= 1, `overflow ${overflow}px`);
  }
  await small.goto(`${WEB}/hire`);
  check("phone: bottom bar with four places", (await small.locator("nav[aria-label='Simple Hire'] li").count()) >= 4);
  await small.screenshot({ path: path.join(SHOTS, "sam-phone.png") });
  await phone.close();
}

async function employerSignup(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = `rosie.${Date.now()}@rosiesbakery.example`;
  // The old employer sign-up goes to the small business one; its recruiter link to the page about demos.
  await page.goto(`${WEB}/signup/employer?mode=full`);
  await page.waitForURL("**/onboarding/recruiter");
  check("the old recruiter sign-up offers a demo instead", await page.getByRole("heading", { name: "Let's get your team onboarded." }).isVisible());
  await page.goto(`${WEB}/signup/employer?mode=simple`);
  await page.waitForURL("**/signup/business");
  check("Simple Hire signup", await page.getByRole("heading", { name: "Start hiring with Simple Hire" }).isVisible());
  await page.fill("#full-name", "Rosie Chen");
  await page.fill("#email", email);
  await page.fill("#password", "Bakery-2026");
  await page.fill("#confirm-password", "Bakery-2026");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByText("Check your email to verify it.").waitFor({ timeout: 10000 });
  await page.goto(await lastLink(email, "signup"));
  await page.waitForURL("**/onboarding/workspace**", { timeout: 20000 });
  check("onboarding asks about the business", await shows(page.getByRole("heading", { name: "Tell us about your business" })));
  check("no way to choose a recruiting workspace", (await page.getByText("Full Recruiting Workspace").count()) === 0 && (await page.locator('input[name="mode"]').count()) === 0);
  check("the name from sign-up is filled in", (await page.locator("#name").inputValue()) === "Rosie Chen");
  await page.getByRole("button", { name: "Start hiring" }).click();
  check("the business's details are required", (await page.getByText("Enter your business's name.").isVisible()) && (await page.getByText(/Enter where your business is/).isVisible()) && (await page.getByText("Agree to the terms to continue.").isVisible()));
  await page.screenshot({ path: path.join(SHOTS, "onboarding.png") });
  await page.fill("#company", "Rosie's Bakery");
  await page.fill("#location", "Seattle, WA");
  await page.check("#terms");
  await page.getByRole("button", { name: "Start hiring" }).click();
  await page.waitForURL("**/hire", { timeout: 20000 });
  check("new small business lands in Simple Hire", await page.getByRole("heading", { name: "What would you like to do?" }).isVisible());
  await page.goto(`${WEB}/hire/applicants`);
  check("a new workspace sees nobody else's applicants", await shows(page.getByText("Nobody has applied yet")));
  const rows = await sql("select c.workspace_mode, c.status, c.verified_at, u.role from users u join companies c on c.id = u.company_id where u.email = $1", [email]);
  check("workspace_mode = simple, as admin", rows[0]?.workspace_mode === "simple" && rows[0]?.role === "admin");
  check("a new business is active but not yet verified", rows[0]?.status === "active" && rows[0]?.verified_at === null);
  await page.goto(`${WEB}/hire/settings`);
  check("settings explain the open-jobs limit until verified", await shows(page.getByTestId("unverified-note")));
  check("and offer no way to become a recruiting workspace", (await page.locator('input[name="workspace-mode"]').count()) === 0);
  await context.close();
}

async function jobBoard(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${WEB}/jobs`);
  check("public board opens without sign-in", await shows(page.getByRole("heading", { name: "Find your next opportunity." })));
  await page.screenshot({ path: path.join(SHOTS, "jobs-desktop.png"), fullPage: true });
  const tabs = page.getByRole("navigation", { name: "Who posted the job" });
  await tabs.getByRole("link", { name: /Small Business Jobs/ }).click();
  await page.waitForURL("**source=small_business");
  await page.locator('#job-results[aria-busy="false"]').waitFor();
  check("small business tab only lists small businesses", (await page.locator("article").count()) > 0 && await page.locator("article").filter({ hasText: "Posted by Recruiter" }).count() === 0);
  await tabs.getByRole("link", { name: /Recruiter Jobs/ }).click();
  await page.waitForURL("**source=recruiter");
  await page.locator('#job-results[aria-busy="false"]').waitFor();
  check("recruiter tab only lists recruiter jobs", (await page.locator("article").count()) > 0 && await page.locator("article").filter({ hasText: "Posted by Small Business" }).count() === 0);
  await page.goto(`${WEB}/jobs`);
  await page.fill("#jobs-q", "Kitchen");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.waitForURL("**q=Kitchen");
  await page.locator('#job-results[aria-busy="false"]').waitFor();
  check("keyword search returns the actual job", await page.locator("article").count() === 1 && await shows(page.getByRole("heading", { name: "Kitchen Assistant", exact: true })));
  await page.getByRole("button", { name: "Work arrangement", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Remote", exact: true }).click();
  await page.keyboard.press("Escape");
  check("filters show a clear empty state", await shows(page.getByRole("heading", { name: "No jobs match these filters." })));
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await page.getByRole("link", { name: "View details", exact: true }).click();
  check("public detail includes source and pay", await shows(page.getByText("Posted by Small Business", { exact: true })) && await shows(page.getByText("$18 an hour", { exact: true })));
  await page.getByRole("link", { name: "Apply now", exact: true }).last().click();
  await page.waitForURL((url) => url.pathname.endsWith("/apply"));
  const applyUrl = page.url();
  await page.getByRole("main").getByRole("link", { name: "Sign in", exact: true }).click();
  await page.fill("#email", "sophia.martinez@example.com");
  await page.fill("#password", PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(applyUrl, { timeout: 20000 });
  check("sign in returns to the selected application", await shows(page.getByRole("heading", { name: "Applying as Sophia Martinez" })));
  await page.setInputFiles("#candidate-apply-resume", PDF);
  await page.getByLabel("Friday", { exact: true }).check();
  await page.getByRole("button", { name: "Submit application" }).click();
  check("signed-in application confirms submission", await shows(page.getByRole("heading", { name: /Application sent|You've already applied/ })));
  const rows = await sql("select a.id, co.name from applications a join jobs j on j.id=a.job_id join companies co on co.id=j.company_id join candidates c on c.id=a.candidate_id where c.email=$1 and j.title='Kitchen Assistant'", ["sophia.martinez@example.com"]);
  check("application saved to the correct employer once", rows.length === 1 && rows[0].name === "Sam's Cafe");
  await page.getByRole("link", { name: "View your applications" }).click();
  check("signed-in application is in the candidate dashboard", await shows(page.getByText("Kitchen Assistant", { exact: true })));
  await page.reload();
  check("refresh preserves the candidate session", await shows(page.getByText("Kitchen Assistant", { exact: true })) && page.url().includes("/candidate/applications"));
  await page.goto(applyUrl);
  await page.getByRole("heading", { name: "Applying as Sophia Martinez" }).waitFor();
  await page.setInputFiles("#candidate-apply-resume", PDF);
  await page.getByText(path.basename(PDF), { exact: true }).waitFor();
  await page.getByLabel("Friday", { exact: true }).check();
  await page.getByRole("button", { name: "Submit application" }).click();
  check("duplicate application is explained", await shows(page.getByRole("heading", { name: "You've already applied" })));
  if (!(await page.getByRole("heading", { name: "You've already applied" }).isVisible())) {
    console.error(await page.locator("main").innerText());
  }
  await page.goto(`${WEB}/candidate/applications`);
  await page.getByRole("button", { name: /Sophia Martinez/ }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await page.waitForURL("**reason=signed_out");
  check("logout returns to candidate sign-in", new URL(page.url()).searchParams.get("as") === "candidate");
  await page.goto(`${WEB}/candidate/applications`);
  check("protected candidate page redirects after logout", page.url().includes("/login"));
  for (const route of ["/jobs", "/login?as=candidate", "/signup"]) {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${WEB}${route}`);
    check(`mobile ${route} fits`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(SHOTS, `mobile-${route.split("?")[0].slice(1)}.png`), fullPage: true });
  }
  check("no browser errors in board/apply flow", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function googleAuth(browser) {
  const email = `google.${Date.now()}@inbox.example`;
  const context = await browser.newContext();
  const page = await context.newPage();
  const configure = async (data) => fetch(`${AUTH}/__google`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  await configure({ email, fullName: "Google Candidate", cancel: false, enabled: true });
  const [role] = await sql("select id from jobs where title='Kitchen Assistant' limit 1");
  const next = `/jobs/${role.id}/apply`;
  await page.goto(`${WEB}/signup?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL(`${WEB}${next}`, { timeout: 20000 });
  check("Google signup returns to the selected application", await shows(page.getByRole("heading", { name: "Applying as Google Candidate" })));
  check("first Google sign-in creates a candidate", (await sql("select u.role from users u join candidates c on c.user_id=u.id where c.email=$1", [email]))[0]?.role === "candidate");
  await page.goto(`${WEB}/candidate`);
  await page.reload();
  check("Google session survives refresh", page.url().endsWith("/candidate"));
  await context.clearCookies();
  await page.goto(`${WEB}/login?as=candidate`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL("**/candidate", { timeout: 20000 });
  check("returning Google user reuses the account", (await sql("select id from candidates where email=$1", [email])).length === 1);
  await context.clearCookies();
  await configure({ cancel: true });
  await page.goto(`${WEB}/login?as=candidate`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL(/[?&]reason=google_cancelled(&|$)/, { timeout: 15000 });
  check("Google cancellation returns a helpful notice", await shows(page.getByRole("alert")));
  await configure({ email: "sam@samscafe.example", cancel: false });
  await page.goto(`${WEB}/login?as=business`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL("**/hire", { timeout: 15000 });
  check("Google employer reaches its existing workspace", true);
  await context.clearCookies();
  await page.goto(`${WEB}/login?as=candidate`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL("**reason=wrong_account", { timeout: 15000 });
  check("Google on candidate page never changes an employer's role", (await sql("select role from users where email='sam@samscafe.example'"))[0].role === "admin");
  await configure({ email: `owner.${Date.now()}@inbox.example`, fullName: "Google Owner" });
  await page.goto(`${WEB}/signup/business`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL("**/onboarding/workspace**", { timeout: 15000 });
  check("new Google employer must create a workspace", await shows(page.getByRole("heading", { name: "Tell us about your business" })));
  await page.fill("#company", "Google Test Bakery");
  await page.fill("#location", "Austin, TX");
  await page.check("#terms");
  await page.getByRole("button", { name: "Start hiring", exact: true }).click();
  await page.waitForURL("**/hire", { timeout: 15000 });
  check("Google employer signup creates its own Simple Hire workspace", true);
  await context.clearCookies();
  await configure({ enabled: false });
  await page.goto(`${WEB}/signup`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  check("disabled Google provider gives email fallback", await shows(page.getByText("Google sign-in isn't available right now. Use your email and password.")));
  await configure({ enabled: true });

  // A return address that isn't on Supabase's Redirect URLs list sends people to the Site URL, the home page,
  // with the code: the app still finishes the sign-in and goes back to where it was going.
  await context.clearCookies();
  await configure({ email: `google.site.${Date.now()}@inbox.example`, fullName: "Site Fallback", cancel: false, siteUrl: `${WEB}/` });
  await page.goto(`${WEB}/signup?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL(`${WEB}${next}`, { timeout: 20000 });
  check("Google sent to the home page still returns to the application", await shows(page.getByRole("heading", { name: "Applying as Site Fallback" })));
  await context.clearCookies();
  await page.goto(`${WEB}/login?as=candidate`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL("**/candidate", { timeout: 20000 });
  check("returning Google sign-in sent to the home page opens the portal", page.url() === `${WEB}/candidate`);
  await context.clearCookies();
  await configure({ cancel: true });
  await page.goto(`${WEB}/login?as=candidate`);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await page.waitForURL(/[?&]reason=google_cancelled(&|$)/, { timeout: 15000 });
  check("cancelled Google sent to the home page still says so", await shows(page.getByRole("alert")));
  await page.goto(`${WEB}/?code=not-a-real-code`);
  await page.waitForURL("**/login?reason=link_invalid", { timeout: 15000 });
  check("a stray code on the home page is refused, not ignored", true);
  await configure({ cancel: false, siteUrl: null });
  await context.close();
}

async function employerJobBoard(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const publicPage = await context.newPage();
  await signIn(page, "alex.chen@encord.example");
  await page.waitForURL("**/recruiter/**");
  await page.goto(`${WEB}/recruiter/jobs`);
  await page.getByRole("button", { name: "Create job", exact: true }).click();
  const title = `Board Engineer ${Date.now()}`;
  await page.fill("#new-job-title", title);
  await page.fill("#new-job-location", "Austin, TX");
  await page.selectOption("#new-job-arrangement", "remote");
  await page.fill("#new-job-salary-min", "100000");
  await page.fill("#new-job-salary-max", "120000");
  await page.fill("#new-job-description", "Help build a more thoughtful hiring experience.");
  await page.getByRole("dialog").getByRole("button", { name: "Create job", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  const [job] = await sql("select id, posted_by from jobs where title=$1", [title]);
  check("recruiter form persists the employer's source", job?.posted_by === "recruiter");
  await publicPage.goto(`${WEB}/jobs?q=${encodeURIComponent(title)}`);
  check("new recruiter job appears automatically", await shows(publicPage.getByRole("heading", { name: title, exact: true })));
  check("new recruiter job shows structured pay", await shows(publicPage.getByText("$100k–$120k a year", { exact: true })));
  await page.goto(`${WEB}/recruiter/jobs/${job.id}`);
  await page.getByRole("button", { name: "Edit job", exact: true }).click();
  await page.getByLabel("Show on the Hirvello job board").uncheck();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await publicPage.goto(`${WEB}/jobs/${job.id}`);
  check("making a job private removes its public detail", await shows(publicPage.getByText("This role isn't open anymore", { exact: true })));
  await page.getByRole("button", { name: "Edit job", exact: true }).click();
  await page.getByLabel("Show on the Hirvello job board").check();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Close role", exact: true }).click();
  await page.getByRole("button", { name: "Reopen role", exact: true }).waitFor();
  await publicPage.goto(`${WEB}/jobs/${job.id}`);
  check("closing a job removes its public detail", await shows(publicPage.getByText("This role isn't open anymore", { exact: true })));
  await context.close();
}

async function passwordReset(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${WEB}/forgot-password?as=candidate`);
  await page.fill("#email", "sophia.martinez@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await page.getByText(/we've sent it a link to reset/).waitFor();
  const link = await lastLink("sophia.martinez@example.com", "recovery");
  await page.goto(link);
  await page.waitForURL("**/reset-password", { timeout: 15000 });
  await page.fill("#password", "Changed-pass-2026");
  await page.fill("#confirm-password", "Mismatch-pass-2026");
  await page.getByRole("button", { name: "Set new password" }).click();
  check("reset refuses mismatched confirmation", await shows(page.getByText("The passwords don't match.")));
  await page.fill("#confirm-password", "Changed-pass-2026");
  await page.getByRole("button", { name: "Set new password" }).click();
  await page.waitForURL("**/candidate", { timeout: 15000 });
  // Off the portal before its cookies go: an open page (and a request it still has in flight, whose answer can set the
  // session cookie again) races the next page, which then opens signed in (as access-journeys.mjs does too).
  await page.goto("about:blank");
  await context.clearCookies();
  await signIn(page, "sophia.martinez@example.com", "candidate", "Changed-pass-2026");
  await page.waitForURL("**/candidate", { timeout: 15000 });
  check("reset password works at next sign-in", true);
  await page.goto("about:blank");
  await context.clearCookies();
  await page.goto(`${WEB}/auth/confirm?code=expired`);
  check("invalid confirmation link is explained", page.url().includes("reason=link_invalid"));
  // Restore the fixture's password for other journeys, through the test-only auth endpoint.
  await fetch(`${AUTH}/__seed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "sophia.martinez@example.com", password: PASSWORD }) });
  await context.close();
}

if (!DATABASE_URL) {
  console.error("Set E2E_DATABASE_URL, or run these with e2e/run.sh.");
  process.exit(2);
}
mkdirSync(SHOTS, { recursive: true });
// An installed Chrome (or E2E_BROWSER=msedge): playwright-core downloads no browser of its own.
const browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? "chrome", headless: true });
/**
 * Plans and billing on a stack with no Stripe key, so payments are off (docs/billing.md). Every billing page shows the
 * plan, its limits and the other plans at the catalog's prices; nobody can buy; a recruiter who isn't an admin only
 * looks; Hirvello's billing admin grants and revokes a plan without payment.
 */
async function billing(browser) {
  const API = process.env.E2E_API_URL ?? "http://localhost:8300/api/v1";
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const token = async (email) =>
    (
      await (
        await fetch(`${AUTH}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: { "content-type": "application/json", apikey: "e2e-publishable-key" },
          body: JSON.stringify({ email, password: PASSWORD }),
        })
      ).json()
    ).access_token;
  async function call(bearer, method, where, body) {
    const response = await fetch(`${API}${where}`, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${bearer}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await response.json().catch(() => null);
    return { status: response.status, code: json?.error?.code, json };
  }
  const meterMax = (page, name) => page.getByRole("meter", { name }).getAttribute("aria-valuemax");
  // A plan card says "$29 / month": the amount, not followed by more digits ($29 is not $290 or $299).
  const price = async (page, amount) => new RegExp(`\\${amount.replace(".", "\\.")}(?![\\d.,])`).test(await page.locator("main").first().innerText());

  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  // Sophia: a candidate on the free plan.
  await signIn(page, "sophia.martinez@example.com", "candidate");
  await page.waitForURL("**/candidate**", { timeout: 20000 });
  check("candidate portal links to Plan and billing", (await page.getByRole("link", { name: "Plan and billing" }).count()) > 0);
  await page.goto(`${WEB}/candidate/billing`);
  check("candidate billing page", await shows(page.getByRole("heading", { level: 1, name: "Plan and billing" })));
  check("Sophia is on the free Basic plan", (await page.getByRole("heading", { level: 2, name: "Basic" }).isVisible()) && (await page.getByText("Free plan", { exact: true }).isVisible()));
  check("the page says applying is always free", await page.getByText("Applying for jobs is always free.").isVisible());
  check("Basic's AI credits: 5 a month", (await meterMax(page, "AI credits this month")) === "5");
  check("payments off: nothing to buy", (await page.getByText("Payments aren't open yet.").isVisible()) && (await page.getByRole("button", { name: /^Choose / }).count()) === 0);
  check("candidate Plus and Pro at the catalog's prices", (await price(page, "$9.99")) && (await price(page, "$19.99")));
  await page.getByRole("radio", { name: /Annual/ }).click();
  check("annual: ten months' price, billed yearly", await page.getByText("$99.90 billed yearly").isVisible());
  await page.screenshot({ path: path.join(SHOTS, "billing-candidate.png"), fullPage: true });
  const sophia = await token("sophia.martinez@example.com");
  const checkout = await call(sophia, "POST", "/candidate/billing/checkout", { plan: "candidate_plus", interval: "month" });
  check("the API refuses checkout while payments are off", checkout.status === 503 && checkout.code === "payments_unavailable", `${checkout.status} ${checkout.code}`);
  const invented = await call(sophia, "POST", "/candidate/billing/checkout", { plan: "recruiter_pro", interval: "month" });
  check("and a plan from another category", invented.status === 400 && invented.code === "invalid_plan", `${invented.status} ${invented.code}`);
  const workspace = await call(sophia, "GET", "/workspace/billing");
  check("a candidate can't read a workspace's billing", workspace.status === 403, `${workspace.status}`);
  const overview = await call(sophia, "GET", "/admin/billing/overview");
  check("nor Hirvello's billing admin", overview.status === 403, `${overview.status}`);
  await signOutAll(context);

  // Sam: a small business's admin.
  await signIn(page, "sam@samscafe.example", "business");
  await page.waitForURL("**/hire", { timeout: 20000 });
  await page.getByRole("button", { name: "Your account" }).click();
  check("Simple Hire's account menu links to Plan and billing", await shows(page.getByRole("menuitem", { name: "Plan and billing" })));
  await page.keyboard.press("Escape");
  await page.goto(`${WEB}/hire/billing`);
  check("Simple Hire billing page", await shows(page.getByRole("heading", { level: 1, name: "Plan and billing" })));
  check("Sam's Cafe is on the free Basic plan", await page.getByRole("heading", { level: 2, name: "Basic" }).isVisible());
  check("Basic's limits: 1 active job and 1 team member", (await meterMax(page, "Active jobs")) === "1" && (await meterMax(page, "Team members")) === "1");
  check("small business Plus and Pro at the catalog's prices", (await price(page, "$29")) && (await price(page, "$79")));
  check("the admin sees invoices and credit history", (await page.getByRole("heading", { name: "Invoices" }).isVisible()) && (await page.getByRole("heading", { name: "AI credit history" }).isVisible()));
  await page.screenshot({ path: path.join(SHOTS, "billing-small-business.png"), fullPage: true });
  const [{ open }] = await sql("select count(*)::int as open from jobs j join companies c on c.id = j.company_id where c.name = 'Sam''s Cafe' and j.status = 'open'");
  check("limits aren't enforced yet: Sam's open jobs stay open", open >= 1, `${open} open`);
  await signOutAll(context);

  // Alex: a recruiter at Encord who isn't its admin.
  await signIn(page, "alex.chen@encord.example", "recruiter");
  await page.waitForURL("**/recruiter**", { timeout: 20000 });
  check("the workspace links to Plan and billing", (await page.getByRole("link", { name: "Plan and billing" }).count()) > 0);
  await page.goto(`${WEB}/recruiter/billing`);
  check("recruiting billing page", await shows(page.getByRole("heading", { level: 1, name: "Plan and billing" })));
  check("Encord has no plan yet and keeps what it has", (await page.getByRole("heading", { level: 2, name: "No plan" }).isVisible()) && (await page.getByText("Everything already in your workspace stays available.").isVisible()));
  check("a recruiter who isn't an admin only looks", (await page.getByText("Only your workspace's admins can change its plan or see its invoices.").isVisible()) && (await page.getByRole("heading", { name: "Invoices" }).count()) === 0);
  check("recruiting plans at the catalog's prices", (await price(page, "$49")) && (await price(page, "$149")) && (await price(page, "$299")));
  await page.screenshot({ path: path.join(SHOTS, "billing-recruiter.png"), fullPage: true });
  const alexToken = await token("alex.chen@encord.example");
  const buy = await call(alexToken, "POST", "/workspace/billing/checkout", { plan: "recruiter_plus", interval: "month" });
  check("the API refuses a non-admin's checkout", buy.status === 403 && buy.code === "billing_admins_only", `${buy.status} ${buy.code}`);
  const bills = await call(alexToken, "GET", "/workspace/billing/invoices");
  check("and their invoices", bills.status === 403 && bills.code === "billing_admins_only", `${bills.status} ${bills.code}`);
  const seen = await call(alexToken, "GET", "/workspace/billing");
  check("the workspace's summary offers only recruiting plans", seen.status === 200 && seen.json.options.every((option) => option.code.startsWith("recruiter_")));
  await signOutAll(context);

  // Hirvello's billing admin: metrics from verified data, and a plan granted and revoked without payment.
  const OPS = "billing-ops@hirvello.example";
  await post(`${AUTH}/__seed`, { email: OPS, password: PASSWORD, verified: true });
  const granted = execFileSync(PYTHON, ["-m", "app.db.platform", "grant", OPS, "--name", "Billing Ops"], { cwd: HERE, encoding: "utf-8" });
  check("a platform admin for billing", granted.includes("is a platform admin"), granted.trim());
  await signIn(page, OPS);
  await page.waitForURL("**/admin", { timeout: 20000 });
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Billing" }).click();
  check("billing administration", await shows(page.getByRole("heading", { level: 1, name: "Billing" })));
  check("this stack: payments off, limits not enforced", (await page.getByTestId("stripe-mode").innerText()).includes("Payments off") && (await page.getByText("Limits shown, not enforced").isVisible()));
  check("no revenue without verified subscriptions", (await page.getByTestId("billing-metrics").innerText()).includes("$0"));
  const [cafe] = await sql("select id from companies where name = 'Sam''s Cafe'");
  await page.selectOption("#grant-target", "company");
  await page.fill("#grant-who", cafe.id);
  await page.selectOption("#grant-plan", "small_business_plus");
  await page.selectOption("#grant-kind", "founding");
  await page.fill("#grant-days", "30");
  await page.fill("#grant-reason", "E2E founding customer");
  await page.getByRole("button", { name: "Grant plan" }).click();
  check("a plan granted without payment", await shows(page.getByText(/^Granted Small businesses Plus until /)));
  await page.fill("#billing-search", "Sam's");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByTestId("billing-customers").getByRole("button", { name: /Sam's Cafe/ }).click();
  const panel = page.getByTestId("billing-customer");
  check("Sam's Cafe is on the granted plan", await shows(panel.getByText("Small businesses Plus").first()));
  await page.screenshot({ path: path.join(SHOTS, "billing-admin.png"), fullPage: true });
  await panel.getByTestId("billing-grants").getByRole("button", { name: "Revoke" }).click();
  check("and the grant revoked", await shows(page.getByTestId("billing-customer").getByText("· revoked")));
  const audit = await sql("select action from audit_events where action in ('billing.grant_added', 'billing.grant_revoked') order by created_at");
  check("both in the audit trail", audit.some((row) => row.action === "billing.grant_added") && audit.some((row) => row.action === "billing.grant_revoked"));
  check("billing pages ran without errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

// The job board's sample employers (backend/app/db/board_samples.py) and their Simple Hire test owner. Last, so
// the other journeys see the board as the demo seed left it.
async function boardSamples(browser) {
  const owner = "owner.bluebird@inbox.example";
  await fetch(`${AUTH}/__seed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: owner, password: PASSWORD }) });
  const run = (...args) => execFileSync(PYTHON, ["-m", "app.db.board_samples", ...args], { cwd: HERE, encoding: "utf-8" });
  const out = run("--owner", owner);
  check("samples added with their owner", out.includes("10 companies, 10 jobs") && out.includes("signs in with its Supabase account"), out.trim());
  check("running it again adds nothing", run().includes("0 companies, 0 jobs"));
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${WEB}/jobs?source=recruiter`);
  await page.locator('#job-results[aria-busy="false"]').waitFor();
  for (const company of ["Fernbrook Analytics", "Halcyon Health", "Ridgeline Freight", "Lanternfish Learning", "Solvane Energy"]) {
    check(`recruiter tab lists ${company}`, await page.locator("article").filter({ hasText: company }).count() === 1);
  }
  await page.goto(`${WEB}/jobs?source=small_business`);
  await page.locator('#job-results[aria-busy="false"]').waitFor();
  for (const company of ["Bluebird Coffee Co.", "Greenleaf Landscaping", "Elm Street Auto Repair", "Sunny Paws Pet Care", "Harbor Lane Dental"]) {
    check(`small business tab lists ${company}`, await page.locator("article").filter({ hasText: company }).filter({ hasText: "Posted by Small Business" }).count() === 1);
  }
  await page.screenshot({ path: path.join(SHOTS, "jobs-small-business-samples.png"), fullPage: true });
  await signIn(page, owner);
  await page.waitForURL("**/hire**", { timeout: 20000 });
  check("small business test login opens Simple Hire", await shows(page.getByRole("heading", { name: "What would you like to do?" })));
  await page.goto(`${WEB}/hire/jobs`);
  check("the owner's Jobs page lists Bluebird's barista job", await shows(page.getByText("Barista").first()));
  check("and no other employer's job", await page.getByText("Senior Data Engineer").count() === 0 && await page.getByText("Dog Walker").count() === 0);
  const [mine] = await sql("select count(*)::int as n from jobs j join users u on u.company_id = j.company_id where u.email = $1", [owner]);
  check("the owner's workspace has only its own job", mine.n === 1);
  await context.close();
  check("hide closes the samples", run("--hide").includes("Closed 10 sample jobs"));
  const [open] = await sql("select count(*)::int as n from jobs j join companies c on c.id = j.company_id where c.slug = 'bluebird-coffee' and j.status = 'open'");
  check("hidden samples are off the board", open.n === 0);
}

const platform = platformJourneys({ WEB, AUTH, PASSWORD, PYTHON, SHOTS, check, shows, sql, signIn, lastLink });
const access = accessJourneys({ WEB, AUTH, PASSWORD, PYTHON, SHOTS, BOOKING, check, shows, sql, signIn, lastLink });
// The Marketing Studio's journeys run last: the Studio itself, then what its page builder, design, SEO and AEO tools
// publish reaching the site. Each leaves the stand-in content lake empty, as the journeys before them expect.
const studioJourney = studioJourneys({ WEB, SHOTS, check });
const builder = siteBuilderJourneys({ WEB, SHOTS, check });
const cms = marketingJourneys({ WEB, SHOTS, check, shows });
// Applications made by describing experience: a recorded answer, its evidence and the gate on the recording.
const applications = applicationJourneys({ WEB, AUTH, PASSWORD, PYTHON, SHOTS, check, shows, sql, signIn });
// Small Business video applications to the employer's own questions.
const videoQuestions = videoQuestionJourneys({ WEB, AUTH, PASSWORD, SHOTS, check, shows, sql, signIn });
const SCENARIOS = { website, candidateSignup, applyFirst, sophiaElsewhere, alex, sam, employerSignup, jobBoard, googleAuth, employerJobBoard, passwordReset, ...platform, ...access, ...applications, ...videoQuestions, boardSamples, billing, ...studioJourney, ...builder, ...cms };
Object.assign(SCENARIOS, routerJourneys({ WEB, AUTH, PASSWORD, PYTHON, SHOTS, check, shows, sql, signIn })); // the model router, against the AI stand-in
// A mistyped name would otherwise run nothing and "pass" with 0/0 checks, which a CI gate would take for success.
const unknown = [...only].filter((name) => !(name in SCENARIOS));
if (unknown.length) {
  console.error(`No such journey: ${unknown.join(", ")}. Journeys: ${Object.keys(SCENARIOS).join(", ")}`);
  await browser.close();
  process.exit(2);
}
const journeyOf = new Map();
for (const [name, run] of Object.entries(SCENARIOS)) {
  if (only.size && !only.has(name)) continue;
  console.log(`\n== ${name}`);
  const first = results.length;
  try {
    await run(browser);
  } catch (error) {
    check(`${name} finished`, false, error.message.split("\n")[0]);
    console.error(error.message);
    for (const context of browser.contexts()) {
      for (const page of context.pages()) {
        console.error(`Page at failure: ${page.url()}`);
        await page.screenshot({ path: path.join(SHOTS, `${name}-failure.png`), fullPage: true }).catch(() => {});
      }
      await context.close();
    }
  }
  for (const result of results.slice(first)) journeyOf.set(result, name);
}
await browser.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
// E2E_REPORT: every check as JSON, for CI's summary, its artifacts and the nightly flaky-check comparison.
if (process.env.E2E_REPORT) {
  const report = results.map((result) => ({ journey: journeyOf.get(result) ?? "", ...result }));
  writeFileSync(process.env.E2E_REPORT, JSON.stringify({ journeys: [...new Set(report.map((r) => r.journey))], results: report }, null, 2));
}
process.exit(failed.length || !results.length ? 1 : 0);
