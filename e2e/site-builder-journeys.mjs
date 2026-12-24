// The website builder's journey on the e2e stack (journeys.mjs runs it, after the Studio's): what the Studio's page
// builder, Design & Branding, SEO Manager and AEO Manager publish reaching the public website. fake-sanity.mjs holds
// the published documents (plus drafts and broken values that must not get through); each check reads the site as a
// visitor would. Checked: the home page's sections reordered, hidden and added, definitions and comparisons with their
// structured data, design tokens (and a value that tries to inject CSS), Design & Branding's motion settings, a
// section's own animation, the evidence demo as a section with the team's own sample, landing pages, redirects,
// robots.txt settings within safe limits, /llms.txt, the sitemap, accessibility and a phone's width. It leaves the
// content lake empty, as the journeys after it expect.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { encodeSignatureHeader } = require("@sanity/webhook");
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf-8");

const SANITY = process.env.E2E_SANITY_URL ?? "http://localhost:8400";
const SECRET = process.env.E2E_REVALIDATE_SECRET ?? "e2e-revalidate-secret";

const BRAND = "#0a5d66";
const ref = (id, key) => ({ _type: "reference", _ref: id, ...(key ? { _key: key } : {}) });
const block = (key, text) => ({ _type: "block", _key: key, style: "normal", markDefs: [], children: [{ _type: "span", _key: `${key}s`, text, marks: [] }] });
const built = (key, section, extra = {}) => ({ _type: "builtInSection", _key: key, section, ...extra });

const COMPARISON = {
  _type: "comparisonSection", _key: "compare", title: "Evidence first, or keywords first",
  columnTitles: ["Evidence first", "Keyword filters"],
  rows: [
    { _key: "r1", criterion: "What a recruiter sees", values: ["The work behind each match", "A list of matching words"] },
    { _key: "r2", criterion: "What a candidate hears", values: ["Where they stand", ""] },
  ],
};

// The evidence demo as a page builder section, with the team's own fictional sample, set to stay still.
const EVIDENCE = {
  _type: "evidenceSection", _key: "proof", title: "One application, two readings.", role: "Line cook", applicant: "Applicant B",
  appearance: { motion: "none" },
  resume: [{ _key: "x", heading: "Experience", lines: ["Line cook at Harbour Kitchen, 2022–present", "Ran the grill station on busy weekend services."] }],
  requirements: [
    { _key: "a", label: "Grill station", importance: "required", keyword: "grill", status: "evidenced", note: "Used professionally.",
      quote: "Ran the grill station on busy weekend services.", match: "grill station" },
    { _key: "b", label: "Food safety certificate", importance: "required", status: "not_evidenced", note: "Not shown in the résumé." },
  ],
};

/** What the Studio would hold after the team built pages with it. */
function contentLake() {
  const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  return [
    {
      _id: "siteSettings", _type: "siteSettings", organizationName: "Hirvello",
      defaultSeo: { _type: "seo", description: "Hirvello is a hiring platform that shows the evidence behind every match." },
      // "/" can't close the website and "/login" is already off limits: only the public path is added.
      robots: { aiCrawlers: "no-training", disallow: ["/pilot-terms", "/", "/*"] },
    },
    {
      _id: "designSettings", _type: "designSettings", brandColor: BRAND, buttonRadius: "soft", sectionSpacing: "compact",
      // Neither gets through: one isn't a colour, the other would make body text unreadable on the page.
      headingColor: "#111111;}</style><script>alert(1)</script>", textColor: "#d9e2e5",
      // Motion: lively and quick, still on phones, demonstrations wait for a click. A value off the list is dropped.
      motion: "on", motionIntensity: "expressive", motionSpeed: "quick", motionScroll: "spin;}</style>", motionMobile: "off", demoPlayback: "click",
    },
    {
      _id: "homePage", _type: "homePage",
      layout: [
        built("l1", "product"),
        built("l2", "howItWorks"),
        { _type: "textSection", _key: "plain", title: "Hiring, in plain words.", body: [block("b1", "Every shortlist shows the work behind it.")],
          appearance: { motion: "fade", motionSequence: "together" } },
        built("l4", "audiences", { hidden: true }),
        { _type: "definitionsSection", _key: "terms", title: "Words we use", definitions: [ref("def-evidence", "d1"), ref("def-shortlist", "d2"), ref("def-unpublished", "d3")] },
        COMPARISON,
        built("l7", "faq"),
        built("l8", "closing"),
        { _type: "textSection", _key: "hidden", hidden: true, title: "A section switched off", body: [block("b2", "Not shown.")] },
        built("l10", "howItWorks"),
        { _type: "rawHtml", _key: "raw", html: "<script>alert(1)</script>" },
      ],
    },
    { _id: "def-evidence", _type: "definition", term: "Evidence-first hiring", shortDefinition: "Hiring where every match comes with the work that supports it.",
      sources: ["https://example.com/evidence-guide"] },
    { _id: "def-shortlist", _type: "definition", term: "Shortlist", shortDefinition: "The few candidates a recruiter chooses to look at closely for a role." },
    { _id: "drafts.def-unpublished", _type: "definition", term: "A term still in draft", shortDefinition: "Nobody outside the Studio should read this definition." },
    {
      _id: "landing-spring", _type: "landingPage", title: "Spring hiring", slug: { _type: "slug", current: "spring-hiring" },
      sections: [{ _type: "heroSection", _key: "h", title: "Spring hiring, with the evidence in view.", text: "Every match comes with the work behind it." }, COMPARISON, EVIDENCE],
      seo: { _type: "seo", description: "Hire for spring with every match explained." },
    },
    {
      _id: "landing-pilot", _type: "landingPage", title: "Pilot terms", slug: { _type: "slug", current: "pilot-terms" },
      sections: [{ _type: "heroSection", _key: "h", title: "The pilot's terms." }],
      seo: { _type: "seo", noIndex: true },
    },
    { _id: "post-guide", _type: "post", title: "A guide to evidence-first hiring", slug: { _type: "slug", current: "evidence-guide" }, publishedAt: past },
    { _id: "redirect-spring", _type: "redirect", from: "/spring", toKind: "landing", toLanding: ref("landing-spring"), permanent: true },
    { _id: "redirect-guide", _type: "redirect", from: "/blog/old-guide", toKind: "post", toPost: ref("post-guide"), permanent: false },
    { _id: "redirect-offsite", _type: "redirect", from: "/book", toKind: "page", toPage: "demo", permanent: true },
    // A live page always wins over a redirect from its address.
    { _id: "redirect-live", _type: "redirect", from: "/spring-hiring", toKind: "page", toPage: "/pricing", permanent: true },
  ];
}

export function siteBuilderJourneys({ WEB, SHOTS, check }) {
  const lake = (route, body) => fetch(`${SANITY}${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  /** Sanity's webhook, signed: the site drops its cached CMS content. */
  async function webhook() {
    const body = JSON.stringify({ _type: "homePage", _id: "homePage" });
    const signature = await encodeSignatureHeader(body, Date.now(), SECRET);
    return fetch(`${WEB}/api/revalidate`, { method: "POST", headers: { "content-type": "application/json", "sanity-webhook-signature": signature }, body });
  }

  async function html(route) {
    const response = await fetch(`${WEB}${route}`, { redirect: "manual" });
    return { status: response.status, text: await response.text(), location: response.headers.get("location"), type: response.headers.get("content-type") ?? "" };
  }

  /** robots.txt as its groups: the user agents of each and their rules. */
  function robotsGroups(text) {
    const groups = [];
    for (const raw of text.split("\n")) {
      const [field, ...rest] = raw.split(":");
      const value = rest.join(":").trim();
      if (/^user-agent$/i.test(field)) {
        if (!groups.length || groups.at(-1).rules.length) groups.push({ agents: [], rules: [] });
        groups.at(-1).agents.push(value);
      } else if (/^(dis)?allow$/i.test(field) && groups.length) groups.at(-1).rules.push(`${field.toLowerCase()}: ${value}`);
    }
    return groups;
  }

  const jsonLd = (page) =>
    page.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((script) => [JSON.parse(script.textContent)].flat()));
  const meta = (page, name) => page.evaluate((key) => document.querySelector(`meta[name="${key}"]`)?.getAttribute("content") ?? null, name);
  const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  /** Waits (up to 10 s) for the locator to show, then says whether it did. */
  const shows = (locator) => locator.first().waitFor({ state: "visible", timeout: 10000 }).then(() => true, () => false);

  async function axe(page) {
    // Contrast read mid-animation is wrong (a fading word is half transparent): wait for whatever is moving to settle.
    // Loops and scroll-linked animations never finish, so they're left out; five seconds at most.
    await page.evaluate(() => Promise.race([
      Promise.all(document.getAnimations().filter((motion) => Number.isFinite(motion.effect?.getComputedTiming().endTime)).map((motion) => motion.finished.catch(() => null))),
      new Promise((done) => setTimeout(done, 5000)),
    ]));
    await page.addScriptTag({ content: AXE });
    const result = await page.evaluate(() => window.axe.run(document, { resultTypes: ["violations"] }));
    return result.violations.filter((violation) => ["serious", "critical"].includes(violation.impact)).map((violation) => violation.id);
  }

  async function siteBuilder(browser) {
    await lake("/__reset", {});
    await lake("/__docs", { docs: contentLake() });
    check("site builder: the signed webhook clears the cache", (await webhook()).status === 200);

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    // The home page under its hero, in the Studio's order.
    await page.goto(WEB);
    const order = await page.evaluate(() => {
      const known = ["meet-bobby", "how-it-works", "section-plain", "who-its-for", "section-terms", "section-compare", "faq", "why-hirvello", "section-hidden"];
      return [...document.querySelectorAll("main section[id], #closing-title")]
        .map((element) => (element.id === "closing-title" ? "closing" : element.id))
        .filter((id) => known.includes(id) || id === "closing");
    });
    const expected = ["meet-bobby", "how-it-works", "section-plain", "section-terms", "section-compare", "faq", "closing"];
    check("home: sections in the Studio's order", JSON.stringify(order) === JSON.stringify(expected), JSON.stringify(order));
    check("home: a hidden section isn't there", !order.includes("who-its-for") && !order.includes("section-hidden"));
    check("home: an approved section left out of the layout isn't there", !order.includes("why-hirvello"));
    check("home: an approved section listed twice shows once", order.filter((id) => id === "how-it-works").length === 1);
    check("home: an unknown kind of block renders nothing", !(await page.content()).includes("<script>alert(1)</script>"));
    check("home: an added text section", await page.locator("#section-plain").getByText("Every shortlist shows the work behind it.").isVisible());
    check("home: the evidence demo, newer than this layout, comes in after How it works",
      await page.evaluate(() => document.querySelector("#how-it-works")?.compareDocumentPosition(document.querySelector("#evidence")) === Node.DOCUMENT_POSITION_FOLLOWING));

    // Design & Branding's motion, and a section's own: fixed choices only, read by the page's root.
    const motion = await page.evaluate(() => ({ ...document.querySelector(".cms-site")?.dataset }));
    check("motion: Design & Branding's choices reach the page",
      motion.motion === "on" && motion.motionIntensity === "expressive" && motion.motionSpeed === "quick" && motion.motionMobile === "off" && motion.motionDemos === "click",
      JSON.stringify(motion));
    check("motion: a choice off the list falls back to the default", motion.motionScroll === "once" && !(await page.content()).includes("spin;}"), motion.motionScroll);
    check("motion: a section fades in, all its parts together",
      await page.locator("#section-plain [data-reveal]").evaluateAll((parts) => parts.length > 0 && parts.every((part) => part.dataset.reveal === "fade" && !part.style.getPropertyValue("--reveal-index"))));
    check("motion: demonstrations wait for a click", await shows(page.locator("section[aria-labelledby=hero-title]").getByRole("button", { name: "Play the product demo" })));

    const terms = page.locator("#section-terms");
    check("definitions: each term and what it means",
      (await terms.locator("dt").allInnerTexts()).join("|") === "Evidence-first hiring|Shortlist" && (await terms.getByText("The few candidates a recruiter chooses").isVisible()));
    check("definitions: a draft definition stays private", (await page.getByText("A term still in draft").count()) === 0 && !(await page.content()).includes("Nobody outside the Studio"));
    check("definitions: their source is linked", (await terms.locator('a[href="https://example.com/evidence-guide"]').count()) === 1);
    const data = await jsonLd(page);
    const termSet = data.find((item) => item["@type"] === "DefinedTermSet");
    check("definitions: DefinedTermSet structured data with the same terms",
      termSet?.hasDefinedTerm?.map((term) => term.name).join("|") === "Evidence-first hiring|Shortlist", JSON.stringify(termSet));

    const table = page.locator("#section-compare table");
    check("comparison: a table with column and row headers",
      (await table.locator('th[scope="col"]').allInnerTexts()).join("|") === "Evidence first|Keyword filters" && (await table.locator('th[scope="row"]').count()) === 2);
    check("comparison: an empty cell shows a dash", (await table.locator("tbody tr").nth(1).locator("td").nth(1).innerText()).trim() === "—");
    check("comparison: the table is named for screen readers", (await table.locator("caption").textContent()) === "Evidence first, or keywords first");

    // Design & Branding: checked tokens only.
    const tokens = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        brand: style.getPropertyValue("--color-brand").trim(),
        radius: style.getPropertyValue("--radius-button").trim(),
        spacing: style.getPropertyValue("--section-space").trim(),
        ink: style.getPropertyValue("--color-ink").trim(),
        charcoal: style.getPropertyValue("--color-charcoal").trim(),
        css: [...document.querySelectorAll("style[data-cms-design]")].map((element) => element.textContent).join("\n"),
      };
    });
    check("design: the brand colour from Design & Branding", tokens.brand === BRAND, tokens.brand);
    check("design: button shape and section spacing", tokens.radius === "8px" && tokens.spacing === "3.5rem", `${tokens.radius} ${tokens.spacing}`);
    check("design: a value that isn't a colour is dropped, nothing injected",
      !tokens.css.includes("alert") && !tokens.css.includes("</style") && !tokens.ink.includes("#111111") && (await page.locator("script:not([src])").evaluateAll((scripts) => scripts.every((s) => !s.textContent.includes("alert(1)")))));
    check("design: a colour that would make text unreadable is dropped", tokens.charcoal !== "#d9e2e5", tokens.charcoal);
    await page.goto(`${WEB}/for-recruiters`);
    check("design: on the other marketing pages too", (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-brand").trim())) === BRAND);
    check("design: never on the product's pages", !(await html("/login")).text.includes("data-cms-design"));

    // A landing page built from sections.
    await page.goto(`${WEB}/spring-hiring`);
    check("landing: its first section's headline is the page's", (await page.locator("h1").innerText()).replace(/\s+/g, " ").trim() === "Spring hiring, with the evidence in view.");
    check("landing: its comparison", (await page.locator("main table").count()) === 1);
    // The evidence demo with the team's sample: its job and résumé, the product's statuses, no score; set to stay still.
    const proof = page.locator("#section-proof");
    check("evidence section: the team's sample", (await proof.getByText("The job · Line cook").isVisible()) && (await proof.getByText("The application · Applicant B").isVisible()));
    check("evidence section: Hirvello's reading in the product's words", await shows(proof.getByText("1 shown, 1 not shown")));
    // Still: it doesn't play by itself, it stays on Hirvello's reading and offers to play.
    await proof.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    check("evidence section: still, as its appearance says",
      (await proof.locator("xpath=..").getAttribute("data-still")) === "" && (await proof.locator("[role=tab][aria-selected=true]").innerText()) === "Hirvello evidence" &&
        (await proof.getByRole("button", { name: "Play", exact: true }).isVisible()));
    await proof.getByRole("tab", { name: "Keyword filter" }).click();
    check("evidence section: the keyword filter reads the same résumé", await shows(proof.getByText("1 of 2 words found")));
    check("landing: indexable with its own description",
      !/noindex/.test((await meta(page, "robots")) ?? "") && (await meta(page, "description")) === "Hire for spring with every match explained.");
    const landingProblems = await axe(page);
    check("landing: no serious accessibility problems", landingProblems.length === 0, landingProblems.join(", "));
    await page.screenshot({ path: path.join(SHOTS, "site-builder-landing.png"), fullPage: true });
    await page.goto(`${WEB}/pilot-terms`);
    check("landing: one hidden from search engines says so", /noindex/.test((await meta(page, "robots")) ?? ""));

    // Redirects: old addresses lead on to approved destinations only.
    const moved = await html("/spring");
    check("redirect: a moved landing page, for good (308)", moved.status === 308 && moved.location?.endsWith("/spring-hiring"), `${moved.status} ${moved.location}`);
    const forNow = await html("/blog/old-guide");
    check("redirect: a moved article, for now (307)", forNow.status === 307 && forNow.location?.endsWith("/blog/evidence-guide"), `${forNow.status} ${forNow.location}`);
    check("redirect: never to another site", (await html("/book")).status === 404);
    check("redirect: a live page wins over a redirect from its address", (await html("/spring-hiring")).status === 200);
    check("redirect: an address with nothing behind it is still not found", (await html("/nothing-here")).status === 404);

    // Search engines and AI crawlers.
    const sitemap = (await html("/sitemap.xml")).text;
    check("sitemap: the landing page", sitemap.includes(`<loc>${WEB}/spring-hiring</loc>`));
    check("sitemap: not the one hidden from search engines, nor an old address",
      !sitemap.includes("/pilot-terms") && !sitemap.includes(`<loc>${WEB}/spring</loc>`));
    const groups = robotsGroups((await html("/robots.txt")).text);
    const everyone = groups.find((group) => group.agents.includes("*"));
    check("robots: the Studio's extra path is kept out", everyone?.rules.includes("disallow: /pilot-terms"), JSON.stringify(everyone));
    check("robots: the Studio can't close the whole website", everyone && !everyone.rules.includes("disallow: /") && !everyone.rules.includes("disallow: /*"));
    check("robots: the portals stay off limits", ["/recruiter", "/candidate", "/api/"].every((p) => everyone?.rules.includes(`disallow: ${p}`)));
    const training = groups.find((group) => group.agents.includes("GPTBot"));
    check("robots: AI training crawlers kept out", training?.rules.includes("disallow: /") && training.agents.includes("CCBot"), JSON.stringify(training));
    check("robots: AI search and assistants still welcome", !groups.some((group) => group.agents.includes("OAI-SearchBot") || group.agents.includes("PerplexityBot")));

    const llms = await html("/llms.txt");
    check("llms.txt: served as plain text", llms.status === 200 && llms.type.startsWith("text/plain"), `${llms.status} ${llms.type}`);
    check("llms.txt: the site in brief", llms.text.startsWith("# Hirvello\n") && llms.text.includes("> Hirvello is a hiring platform that shows the evidence behind every match."));
    check("llms.txt: the landing page, not the hidden one", llms.text.includes(`[Spring hiring](${WEB}/spring-hiring): Hire for spring with every match explained.`) && !llms.text.includes("pilot-terms"));
    check("llms.txt: the definitions, not the draft", llms.text.includes("- **Evidence-first hiring**: Hiring where every match comes with the work that supports it.") && !llms.text.includes("A term still in draft"));
    check("llms.txt: the live article", llms.text.includes(`${WEB}/blog/evidence-guide`));

    // Keeping every AI crawler out: they're refused in robots.txt and llms.txt goes away.
    await lake("/__docs", { docs: [{ ...contentLake()[0], robots: { aiCrawlers: "block" } }] });
    await webhook();
    const blocked = robotsGroups((await html("/robots.txt")).text).find((group) => group.agents.includes("PerplexityBot"));
    check("robots: keep out all AI crawlers", blocked?.rules.includes("disallow: /") && blocked.agents.includes("GPTBot") && blocked.agents.includes("Claude-User"), JSON.stringify(blocked));
    check("llms.txt: gone when AI crawlers are kept out", (await html("/llms.txt")).status === 404);
    check("no script errors on the way", errors.length === 0, errors.join(" | "));
    await context.close();

    // A phone: the comparison scrolls inside its frame, the page doesn't.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const small = await phone.newPage();
    await small.goto(`${WEB}/spring-hiring`);
    check("phone: a landing page with a comparison fits", await noOverflow(small));
    await small.goto(WEB);
    check("phone: the home page's added sections fit", await noOverflow(small));
    await phone.close();

    // Leave the site as the journeys after this one expect it: no CMS content.
    await lake("/__reset", {});
    await webhook();
    const reset = await browser.newContext();
    const after = await reset.newPage();
    await after.goto(WEB);
    const builtIn = await after.evaluate(() => [...document.querySelectorAll("main section[id]")].map((element) => element.id));
    check("reset: the home page's approved order", builtIn.indexOf("how-it-works") < builtIn.indexOf("meet-bobby") && builtIn.includes("who-its-for"), JSON.stringify(builtIn));
    check("reset: the approved design", (await after.locator("style[data-cms-design]").count()) === 0);
    await after.goto(`${WEB}/for-recruiters`);
    check("reset: the approved design on the static pages too", (await after.locator("style[data-cms-design]").count()) === 0);
    check("reset: the landing page is gone", (await html("/spring-hiring")).status === 404);
    for (const route of ["/robots.txt", "/llms.txt", "/sitemap.xml", "/pricing", "/business"]) await html(route);
    await reset.close();
  }

  return { siteBuilder };
}
