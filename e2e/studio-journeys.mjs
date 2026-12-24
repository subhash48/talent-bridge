// The Marketing Studio itself, in a real browser (journeys.mjs runs it as "studio"): the built Studio (studio/, with
// SANITY_STUDIO_API_HOST pointing at fake-sanity.mjs) signed in as each Sanity role in turn, against the e2e website.
// One change goes the whole way: the missing documents created from the live copy, an edit, a private preview, a
// review asked for by a Contributor, approved and published by an Editor, the signed webhook, the change live on the
// site, and a restore from the document's history. Also: a design change approved with its affected pages, the SEO
// and AEO Managers, a phone's width, and what each role is refused, by the Studio and by the API behind it.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { studioUser } from "./studio-users.mjs";

const require = createRequire(import.meta.url);
const { encodeSignatureHeader } = require("@sanity/webhook");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SANITY = process.env.E2E_SANITY_URL ?? "http://localhost:8400";
const STUDIO = process.env.E2E_STUDIO_URL ?? "";
const SECRET = process.env.E2E_REVALIDATE_SECRET ?? "e2e-revalidate-secret";
const TOKEN = process.env.E2E_SANITY_TOKEN ?? "e2e-sanity-read-token";

// The approved home page headline (studio/configuration/initial-content.ts), and the one the journey publishes.
const LIVE_TITLE = "The hiring agent that finds the real ones.";
const EDITED_TITLE = "The hiring agent that shows the real ones.";
const MISTAKE_TITLE = "A headline published by mistake.";
const EDITED_BRAND = "#0a5d66";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function studioJourneys({ WEB, SHOTS, check }) {
  const lake = async (route, body) => {
    const response = await fetch(`${SANITY}${route}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return response.json();
  };
  const doc = async (id) => (await lake("/__docs")).find((candidate) => candidate._id === id) ?? null;
  /** Polls until `test` holds (the Studio saves and publishes in the background). */
  async function until(test, timeout = 15000) {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await test();
      if (value || Date.now() > end) return value;
      await sleep(400);
    }
  }
  /** A request to the content lake as one of the Studio's people (or nobody), the way the Studio's client sends it. */
  async function api(role, route, body) {
    const headers = { "content-type": "application/json", ...(role ? { authorization: `Bearer ${studioUser(role).token}` } : {}) };
    const response = await fetch(`${SANITY}/v2025-02-19${route}`, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json().catch(() => null) };
  }
  async function webhook() {
    const body = JSON.stringify({ _type: "homePage", _id: "homePage" });
    return fetch(`${WEB}/api/revalidate`, { method: "POST", headers: { "content-type": "application/json", "sanity-webhook-signature": await encodeSignatureHeader(body, Date.now(), SECRET) }, body });
  }
  const headline = async (page) => (await page.locator("h1").first().innerText()).replace(/\s+/g, " ").trim();
  /** What a visitor with no cookies sees as the home page's headline. */
  async function publicHeadline(browser) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(WEB);
    const value = await headline(page);
    await context.close();
    return value;
  }

  /** The Studio, signed in as `role`, at `route`; resolves once its top bar is there. */
  async function studio(browser, role, route = "/", viewport = { width: 1440, height: 900 }) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${STUDIO}${route}#token=${studioUser(role).token}`);
    await page.getByText("Hirvello Marketing Studio").first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(2500);
    return { context, page, errors };
  }
  const editPath = (id, type) => `/intent/edit/id=${id};type=${type}`;
  /** A document action from the ⋯ menu beside Publish. */
  async function menuAction(page, name) {
    await page.locator('[data-testid="action-menu-button"]').last().click();
    const item = page.getByRole("menuitem", { name });
    await item.waitFor({ timeout: 10000 });
    const disabled = (await item.getAttribute("data-disabled")) === "true" || (await item.isDisabled());
    if (!disabled) await item.click();
    else await page.keyboard.press("Escape");
    return !disabled;
  }
  async function menuHas(page, name) {
    await page.locator('[data-testid="action-menu-button"]').last().click();
    await page.waitForTimeout(600);
    const count = await page.getByRole("menuitem", { name }).count();
    await page.keyboard.press("Escape");
    return count > 0;
  }
  async function publish(page) {
    const button = page.getByRole("button", { name: "Publish", exact: true });
    await button.waitFor({ timeout: 10000 });
    await until(async () => !(await button.isDisabled()), 10000);
    await button.click();
  }
  /** Clears and types into a form field (Sanity saves the draft as you type). */
  async function type(page, id, value) {
    const field = page.locator(`[id="${id}"]`);
    await field.waitFor({ timeout: 15000 });
    await field.fill(value);
    await field.blur();
  }

  async function studioJourney(browser) {
    check("studio: the Studio is served for this run", Boolean(STUDIO), "E2E_STUDIO_URL is empty: run.sh builds and serves it");
    if (!STUDIO) return;
    await lake("/__reset", {});
    await webhook();

    // 1. Administration creates the website's documents from the live copy; only an Administrator can.
    const contributorAdmin = await studio(browser, "contributor", "/administration");
    const createAsContributor = contributorAdmin.page.getByRole("button", { name: /Create \d+ missing documents?/ });
    await createAsContributor.waitFor({ timeout: 20000 }).catch(() => {});
    check("administration: a Contributor can't create documents", (await createAsContributor.count()) > 0 && (await createAsContributor.isDisabled()));
    check("administration: no query playground for a Contributor", (await contributorAdmin.page.getByRole("link", { name: "Queries" }).count()) === 0);
    await contributorAdmin.context.close();

    const admin = await studio(browser, "administrator", "/administration");
    const create = admin.page.getByRole("button", { name: /Create \d+ missing documents?/ });
    await create.waitFor({ timeout: 15000 });
    await create.click();
    const created = await until(async () => (await doc("homePage"))?.hero?.title?.replace(/\s+/g, " ") === LIVE_TITLE && (await doc("navigation")) && (await doc("designSettings")));
    check("administration: the missing documents are created from the live copy", Boolean(created));
    check("administration: an Administrator has the query playground", (await admin.page.getByRole("link", { name: "Queries" }).count()) > 0);
    await admin.page.screenshot({ path: path.join(SHOTS, "studio-administration.png") });
    await admin.context.close();
    await webhook();
    check("website: the created documents show the same headline", (await publicHeadline(browser)) === LIVE_TITLE);

    // 2. A Contributor edits the home page headline: a draft, private until published.
    const writer = await studio(browser, "contributor", editPath("homePage", "homePage"));
    await type(writer.page, "hero.title", EDITED_TITLE.replace("the real ones.", "the\nreal ones."));
    const drafted = await until(async () => (await doc("drafts.homePage"))?.hero?.title?.replace(/\s+/g, " ") === EDITED_TITLE);
    check("edit: the change is saved as a draft", Boolean(drafted));
    check("edit: the website doesn't show a draft", (await publicHeadline(browser)) === LIVE_TITLE);

    // 3. Private preview: the Studio's Devices view makes a one-hour secret; only its link shows the draft.
    await writer.page.goto(`${STUDIO}${editPath("homePage", "homePage")};view=devices`);
    const frame = writer.page.locator("iframe").first();
    await frame.waitFor({ timeout: 20000 });
    const previewUrl = await frame.getAttribute("src");
    check("preview: the Devices view shows desktop, tablet and phone", (await writer.page.locator("iframe").count()) === 3);
    const viewer = await browser.newContext();
    const previewPage = await viewer.newPage();
    await previewPage.goto(previewUrl);
    check("preview: the Studio's private link shows the draft", (await headline(previewPage)) === EDITED_TITLE, await headline(previewPage));
    await viewer.close();
    check("preview: everyone else still sees the published page", (await publicHeadline(browser)) === LIVE_TITLE);
    const guessed = await fetch(`${WEB}/api/draft-mode/enable?sanity-preview-secret=guessed&sanity-preview-pathname=/`, { redirect: "manual" });
    check("preview: a guessed link is refused", guessed.status === 401);

    // 4. The Contributor asks for a review; Sanity refuses their publish, whatever the Studio shows.
    await writer.page.goto(`${STUDIO}${editPath("homePage", "homePage")}`);
    await writer.page.waitForTimeout(3000);
    check("review: a Contributor can ask for a review", await menuAction(writer.page, /Ask for review/));
    const inReview = await until(async () => (await doc("drafts.homePage"))?.review?.status === "inReview");
    check("review: the draft is waiting for review", Boolean(inReview));
    check("review: a Contributor's Publish is disabled", await writer.page.getByRole("button", { name: "Publish", exact: true }).isDisabled());
    const contributorPublish = await api("contributor", "/data/actions/production", { actions: [{ actionType: "sanity.action.document.publish", draftId: "drafts.homePage", publishedId: "homePage" }] });
    check("permissions: Sanity refuses a Contributor's publish", contributorPublish.status === 403, JSON.stringify(contributorPublish));
    const contributorLive = await api("contributor", "/data/mutate/production", { mutations: [{ patch: { id: "homePage", set: { "hero.title": "Contributor was here." } } }] });
    check("permissions: Sanity refuses a Contributor's change to a published page", contributorLive.status === 403);
    await writer.context.close();

    // 5. A Viewer reads and previews only.
    const reader = await studio(browser, "viewer", editPath("homePage", "homePage"));
    check("permissions: a Viewer can't edit the form", await reader.page.locator('[id="hero.title"]').evaluate((element) => element.readOnly || element.disabled || element.getAttribute("aria-readonly") === "true"));
    check("permissions: a Viewer can't approve", !(await menuHas(reader.page, /^Approve/)));
    await reader.context.close();
    const viewerWrite = await api("viewer", "/data/mutate/production", { mutations: [{ patch: { id: "drafts.homePage", set: { "hero.title": "Viewer was here." } } }] });
    check("permissions: Sanity refuses a Viewer's change", viewerWrite.status === 403);
    const anonymous = await api(null, `/data/query/production?query=${encodeURIComponent('*[_id in path("drafts.**")]._id')}&perspective=raw`);
    check("permissions: without a token, no draft can be read", Array.isArray(anonymous.body?.result) && anonymous.body.result.length === 0, JSON.stringify(anonymous.body));

    // 6. An Editor approves and publishes; Sanity's webhook brings it to the website without a deploy.
    const before = (await lake("/__webhooks")).length;
    const editor = await studio(browser, "editor", editPath("homePage", "homePage"));
    check("approve: the Editor approves", await menuAction(editor.page, /^Approve/));
    check("approve: recorded with who approved", Boolean(await until(async () => (await doc("drafts.homePage"))?.review?.status === "approved")));
    await publish(editor.page);
    const published = await until(async () => (await doc("homePage"))?.hero?.title?.replace(/\s+/g, " ") === EDITED_TITLE && !(await doc("drafts.homePage")));
    check("publish: the Editor publishes the approved version", Boolean(published));
    const delivered = await until(async () => (await lake("/__webhooks")).slice(before).find((delivery) => delivery.documentId === "homePage" && delivery.status === 200));
    check("webhook: Sanity's signed webhook reached the website", Boolean(delivered), JSON.stringify((await lake("/__webhooks")).slice(before)));
    check("live: the website shows the change, no deploy", Boolean(await until(async () => (await publicHeadline(browser)) === EDITED_TITLE, 10000)));

    // 7. SEO and AEO Managers: checklists, never a ranking.
    await editor.page.goto(`${STUDIO}/seo`);
    await editor.page.getByText(/\d+ pages checked/).first().waitFor({ timeout: 20000 });
    check("seo manager: lists the pages with search previews", (await editor.page.getByText(/\d+ pages checked/).first().isVisible()) && (await editor.page.getByTestId("search-preview-desktop").count()) === 1);
    check("seo manager: says it isn't a ranking", await editor.page.getByText(/not a ranking/).first().isVisible());
    await editor.page.getByRole("button", { name: "Phone" }).click();
    check("seo manager: the phone preview", (await editor.page.getByTestId("search-preview-mobile").count()) === 1);
    await editor.page.goto(`${STUDIO}/aeo`);
    await editor.page.getByRole("heading", { name: "AEO Manager" }).waitFor({ timeout: 15000 });
    check("aeo manager: lists the structured data the site publishes", await editor.page.getByText("Structured data the website publishes").isVisible());

    // 8. Restore: a headline published by mistake, replaced by the earlier version from the page's history, live again
    // after review. (The mistake is published through the same Actions API the Studio's Publish uses.)
    await editor.context.close();
    const { _rev, _createdAt, _updatedAt, ...current } = await doc("homePage");
    await api("editor", "/data/mutate/production", { mutations: [{ createOrReplace: { ...current, _id: "drafts.homePage", hero: { ...current.hero, title: MISTAKE_TITLE } } }] });
    await api("editor", "/data/actions/production", { actions: [{ actionType: "sanity.action.document.publish", draftId: "drafts.homePage", publishedId: "homePage" }] });
    check("restore: (a mistake goes live)", Boolean(await until(async () => (await publicHeadline(browser)) === MISTAKE_TITLE, 10000)));
    const restorer = await studio(browser, "editor", editPath("homePage", "homePage"));
    await restorer.page.locator('[data-testid="pane-context-menu-button"]').last().click();
    await restorer.page.getByRole("menuitem", { name: "History" }).click();
    const publishes = restorer.page.locator('[data-testid="timeline-item-button"]').filter({ hasText: "Published" });
    await publishes.nth(1).waitFor({ timeout: 15000 });
    await publishes.nth(1).click(); // the publish before the mistake
    await restorer.page.getByRole("button", { name: "Revert to revision" }).click();
    await restorer.page.getByRole("button", { name: "Confirm" }).click();
    const restored = await until(async () => (await doc("drafts.homePage"))?.hero?.title?.replace(/\s+/g, " ") === EDITED_TITLE);
    check("restore: the earlier version comes back as a draft", Boolean(restored));
    check("restore: the website keeps the published version until it's approved", (await publicHeadline(browser)) === MISTAKE_TITLE);
    await restorer.page.reload();
    await restorer.page.waitForTimeout(3000);
    await menuAction(restorer.page, /Ask for review/);
    await until(async () => (await doc("drafts.homePage"))?.review?.status === "inReview");
    await restorer.context.close();
    const approver = await studio(browser, "administrator", editPath("homePage", "homePage"));
    check("restore: someone else approves it", await menuAction(approver.page, /^Approve/));
    await until(async () => (await doc("drafts.homePage"))?.review?.status === "approved");
    await publish(approver.page);
    check("restore: live again after publishing", Boolean(await until(async () => (await publicHeadline(browser)) === EDITED_TITLE, 15000)));

    // 9. Design & Branding: an Administrator's change, approved only after its affected pages are listed.
    await approver.page.goto(`${STUDIO}${editPath("designSettings", "designSettings")}`);
    await type(approver.page, "brandColor", EDITED_BRAND);
    check("design: the colour is saved as a draft", Boolean(await until(async () => (await doc("drafts.designSettings"))?.brandColor === EDITED_BRAND)));
    await approver.page.waitForTimeout(1000);
    await menuAction(approver.page, /Ask for review/);
    await until(async () => (await doc("drafts.designSettings"))?.review?.status === "inReview");
    const designEditor = await studio(browser, "editor", editPath("designSettings", "designSettings"));
    check("design: an Editor can't change Design & Branding", await designEditor.page.locator('[id="brandColor"]').evaluate((element) => element.readOnly || element.disabled));
    await menuAction(designEditor.page, /^Approve/);
    const dialog = designEditor.page.getByRole("dialog");
    await dialog.waitFor({ timeout: 10000 });
    await dialog.getByText("/for-recruiters").waitFor({ timeout: 10000 });
    check("design: approving lists the pages it affects, each with a preview", (await dialog.getByRole("link", { name: "Preview" }).count()) >= 10);
    const confirm = dialog.getByRole("button", { name: "Approve" });
    check("design: Approve waits until they were looked at", await confirm.isDisabled());
    await dialog.getByRole("checkbox").check();
    await confirm.click();
    check("design: approved", Boolean(await until(async () => (await doc("drafts.designSettings"))?.review?.status === "approved")));
    await designEditor.context.close();
    await approver.page.reload();
    await approver.page.waitForTimeout(3000);
    await publish(approver.page);
    const styled = await until(async () => {
      const page = await fetch(`${WEB}/for-recruiters`).then((response) => response.text());
      return page.includes(EDITED_BRAND);
    }, 15000);
    check("design: the website wears the new colour after publishing", Boolean(styled));
    await approver.context.close();

    // 10. A phone's width, and no secret in the Studio's own files.
    const phone = await studio(browser, "editor", "/structure", { width: 390, height: 844 });
    check("phone: the Studio opens at a phone's width", await phone.page.getByText("Website pages").first().isVisible());
    check("phone: no script errors", phone.errors.length === 0, phone.errors.join(" | "));
    await phone.page.screenshot({ path: path.join(SHOTS, "studio-phone.png") });
    await phone.context.close();
    const dist = path.join(HERE, "..", "studio", "dist");
    const files = (function walk(dir) {
      try {
        return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : /\.(js|html|json)$/.test(entry.name) ? [path.join(dir, entry.name)] : []));
      } catch {
        return [];
      }
    })(dist);
    check("secrets: none in the Studio's files", files.length > 0 && files.every((file) => { const text = readFileSync(file, "utf-8"); return !text.includes(TOKEN) && !text.includes(SECRET); }));

    // Leave the website as the other journeys expect it: no CMS content, the built-in copy on every static page.
    await lake("/__reset", {});
    await webhook();
    for (const route of ["/", "/for-recruiters", "/for-candidates", "/for-small-businesses", "/pricing", "/business", "/blog", "/sitemap.xml"]) await fetch(`${WEB}${route}`);
    check("reset: back to the built-in copy", (await publicHeadline(browser)) === LIVE_TITLE);
  }

  return { studio: studioJourney };
}
