// Access on the e2e stack (journeys.mjs runs these): the three ways in, the one sign-in page, the recruiter sign-in's
// answers (approved, never invited, waiting for approval, suspended, wrong password), invitation-only onboarding through
// Hirvello's admin portal, and the attempts that must be refused. kit is journeys.mjs's own helpers.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API = process.env.E2E_API_URL ?? "http://localhost:8300/api/v1";
const HERE = path.dirname(fileURLToPath(import.meta.url));

export function accessJourneys({ WEB, AUTH, PASSWORD, PYTHON, SHOTS, BOOKING, check, shows, sql, signIn, lastLink }) {
  const OPS = "ops@hirvello.example";
  const stamp = Date.now();
  const shot = (page, name, fullPage = true) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage });
  const platform = (...args) => execFileSync(PYTHON, ["-m", "app.db.platform", ...args], { cwd: HERE, encoding: "utf-8" });
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // verified: the person confirmed the address from Supabase's email (otherwise, as an operator made it: unverified).
  /** The link of the invitation just sent to `email`, once the box shows that one (not the one before it). */
  async function sentLink(page, email) {
    const box = page.getByTestId("invitation-link");
    await box.getByText(email).waitFor({ timeout: 15000 });
    return box.getByRole("textbox", { name: "Invitation link" }).inputValue();
  }
  const seedAccount = (email, { verified = false } = {}) => post(`${AUTH}/__seed`, { email, password: PASSWORD, verified });
  const google = (data) => post(`${AUTH}/__google`, data);
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const path_ = (page) => {
    const url = new URL(page.url());
    return url.pathname + url.search;
  };

  async function token(email, password = PASSWORD) {
    const response = await fetch(`${AUTH}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: "e2e-publishable-key" },
      body: JSON.stringify({ email, password }),
    });
    return (await response.json()).access_token;
  }

  async function api(bearer, method, where, body) {
    const response = await fetch(`${API}${where}`, {
      method,
      headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await response.json().catch(() => null);
    return { status: response.status, json, code: json?.error?.code };
  }

  let opsReady = false;
  /** Hirvello's own operator: a Supabase sign-in, made a platform admin from the command line (the only way). */
  async function ops() {
    if (opsReady) return;
    await seedAccount(OPS);
    const out = platform("grant", OPS, "--name", "Hirvello Ops");
    check("the command line makes a platform admin", out.includes("is a platform admin"), out.trim());
    opsReady = true;
  }

  /** The three ways in on /start, the Recruiters page, and the one sign-in page. */
  async function waysIn(browser) {
    const [closed] = await sql("select count(*)::int as n from companies where status <> 'active'");
    const seeded = await sql("select slug from companies where slug in ('encord', 'sams-cafe') and status = 'active' and verified_at is not null");
    check("existing workspaces keep working: every company is active, the seeded ones verified", closed.n === 0 && seeded.length === 2, `${closed.n} closed, ${seeded.length} verified`);

    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${WEB}/start`);
    check("start: How will you use Hirvello?", await page.getByRole("heading", { level: 1, name: "How will you use Hirvello?" }).isVisible());
    const cards = page.locator("[data-testid=ways-in] > li");
    check("start: exactly three cards", (await cards.count()) === 3);
    const card = (key) => page.locator(`[data-way=${key}]`);
    const expected = {
      candidate: ["I'm looking for a job", "Discover opportunities, manage applications, and track interviews in one place.", ["Get started", "/signup"], ["Sign in", "/login?as=candidate"]],
      business: ["I run a small business", "Post jobs, manage applicants, and simplify hiring with Bobby, your AI hiring assistant.", ["Get started", "/signup/business"], ["Sign in", "/login?as=business"]],
      recruiter: ["I'm on a hiring team", "Manage recruitment pipelines, evaluate candidates, and streamline interviews.", ["Sign in", "/login?as=recruiter"], ["Book a demo", BOOKING]],
    };
    for (const [key, [label, text, primary, secondary]] of Object.entries(expected)) {
      const box = card(key);
      const labelEl = box.locator("p").first();
      check(`start ${key}: label`, (await labelEl.textContent()) === label && (await labelEl.evaluate((el) => getComputedStyle(el).textTransform)) === "uppercase");
      check(`start ${key}: description`, await box.getByText(text, { exact: true }).isVisible());
      const main = box.getByRole("link", { name: primary[0], exact: true });
      check(`start ${key}: ${primary[0]}`, (await main.getAttribute("href")) === primary[1]);
      const second = box.getByRole("link", { name: new RegExp(`^${secondary[0]}`) });
      check(`start ${key}: ${secondary[0]}`, (await second.getAttribute("href")) === secondary[1]);
    }
    check("start: Book a demo opens in a new tab", (await card("recruiter").getByRole("link", { name: /^Book a demo/ }).getAttribute("target")) === "_blank");
    check("start: the recruiter card's second line", (await card("recruiter").innerText()).includes("New organization?"));
    check("start: the others' second line", (await card("candidate").innerText()).includes("Already have an account?") && (await card("business").innerText()).includes("Already have an account?"));
    check("start: no Hire someone personally", (await page.getByText(/Hire someone personally/i).count()) === 0);
    check("start: no recruiter self-registration", (await page.locator('a[href*="mode=full"], a[href="/signup/employer"]').count()) === 0);
    const boxes = await Promise.all(Object.keys(expected).map((key) => card(key).boundingBox()));
    const buttons = await Promise.all(Object.keys(expected).map(async (key) => (await card(key).getByRole("link").first().boundingBox())));
    const same = (values) => Math.max(...values) - Math.min(...values) <= 1;
    check("start: the cards are the same size", same(boxes.map((b) => b.width)) && same(boxes.map((b) => b.height)), JSON.stringify(boxes));
    check("start: the main buttons line up", same(buttons.map((b) => b.y)) && same(buttons.map((b) => b.width)), JSON.stringify(buttons));
    await shot(page, "access-start");

    // The Recruiters page: a demo and a sign-in, never a self-registration; how a team gets started.
    await page.goto(`${WEB}/for-recruiters`);
    const cta = page.getByTestId("recruiters-cta");
    const demo = cta.getByRole("link", { name: /^Book a demo/ });
    check("recruiters: Book a demo is the booking page, in a new tab", (await demo.getAttribute("href")) === BOOKING && (await demo.getAttribute("target")) === "_blank");
    check("recruiters: Existing customer? Sign in", (await cta.getByRole("link", { name: "Existing customer? Sign in" }).getAttribute("href")) === "/login?as=recruiter");
    check("recruiters: no Create a company workspace", (await page.getByText(/Create a (company )?workspace/i).count()) === 0);
    check("recruiters: verification explained", (await page.getByRole("heading", { name: "How your team gets started" }).isVisible()) && (await page.getByText("Recruiter workspaces are for verified organizations only.").isVisible()));
    check("recruiters: the features stay", await page.getByRole("heading", { name: "Your pipeline", exact: true }).isVisible());
    await page.goto(`${WEB}/pricing?for=recruiters`);
    const recruiterPlans = page.getByRole("tabpanel");
    check("pricing: every recruiting plan books a demo", (await recruiterPlans.getByRole("link", { name: /^Book a demo/ }).first().getAttribute("href")) === BOOKING);
    check("pricing: no recruiting plan is bought without approval", (await recruiterPlans.getByRole("link", { name: /^(Get|Buy|Sign up|Upgrade)/ }).count()) === 0);
    check("pricing: existing recruiting customers sign in", (await recruiterPlans.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href")) === "/login?as=recruiter");
    await page.goto(`${WEB}/pricing?for=small-businesses`);
    check("pricing: a small business starts free", (await page.getByRole("tabpanel").getByRole("link", { name: /^Start hiring free/ }).getAttribute("href")) === "/signup/business");

    // The one sign-in page.
    await page.goto(`${WEB}/login?as=recruiter`);
    check("login: Welcome back", await page.getByRole("heading", { level: 1, name: "Welcome back" }).isVisible());
    check("login: Continue with Google", await page.getByRole("button", { name: "Continue with Google" }).isVisible());
    check("login: email and password", (await page.locator("#email").isVisible()) && (await page.locator("#password").getAttribute("type")) === "password");
    await page.fill("#password", "peekaboo");
    await page.getByRole("button", { name: "Show password" }).click();
    check("login: show password", (await page.locator("#password").getAttribute("type")) === "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    check("login: the password is asked for once, with no confirmation", (await page.locator('input[type="password"]').count()) === 1 && (await page.getByTestId("password-confirmation").count()) === 0);
    check("login: Forgot password keeps who it's for", (await page.getByRole("link", { name: "Forgot password?" }).getAttribute("href")) === "/forgot-password?as=recruiter");
    check("login: Sign in", await page.getByRole("button", { name: "Sign in", exact: true }).isVisible());
    check("login (recruiter): Book a demo, no Create an account", (await page.getByRole("link", { name: /^Book a demo/ }).getAttribute("href")) === BOOKING && (await page.getByRole("link", { name: "Create an account" }).count()) === 0);
    check("login: support and the policies", (await page.getByRole("link", { name: "support@hirvello.com" }).getAttribute("href")) === "mailto:support@hirvello.com" && (await page.getByRole("link", { name: "Privacy" }).getAttribute("href")) === "/privacy" && (await page.getByRole("link", { name: "Terms" }).getAttribute("href")) === "/terms");
    const cardBox = await page.locator(".sky-card").first().boundingBox();
    const middle = await page.evaluate(() => document.documentElement.clientWidth / 2);
    check("login: the card is centered", Math.abs(cardBox.x + cardBox.width / 2 - middle) <= 2, JSON.stringify(cardBox));
    await shot(page, "access-login-recruiter");
    await page.goto(`${WEB}/login?as=business`);
    check("login (business): Create an account", (await page.getByRole("link", { name: "Create an account" }).getAttribute("href")) === "/signup/business");
    await page.goto(`${WEB}/login?next=%2Fjobs`);
    check("login (anyone): Create an account offers the ways in, keeping next", (await page.getByRole("link", { name: "Create an account" }).getAttribute("href")) === "/start?next=%2Fjobs");
    await page.goto(`${WEB}/login?as=employer`);
    check("an old employer link still opens sign-in, for anyone", (await page.getByRole("heading", { name: "Welcome back" }).isVisible()) && (await page.getByText("Sign in to your Hirvello account.").isVisible()));
    check("no page errors on the ways in", errors.length === 0, errors.join(" | "));
    await context.close();
  }

  /** The recruiter sign-in's answers for someone with no workspace, and for a wrong password. */
  async function recruiterDoor(browser) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();

    // E: wrong credentials, for an account that exists and for one that doesn't: the same words, and no redirect.
    await signIn(page, "alex.chen@encord.example", "recruiter", "Not-the-password-1");
    const alert = page.getByRole("alert");
    check("E: a wrong password gets the standard error", await shows(alert.getByText("That email and password don't match. Check them and try again.")));
    check("E: and stays on the sign-in page, offering no demo", path_(page) === "/login?as=recruiter" && (await alert.getByRole("link").count()) === 0);
    await signIn(page, `nobody.${stamp}@nowhere.example`, "recruiter", "Whatever-pass-1");
    check("E: an unknown address gets the very same words", await shows(page.getByRole("alert").getByText("That email and password don't match. Check them and try again.")));
    check("E: still no redirect", path_(page) === "/login?as=recruiter");

    // B: a real sign-in that no organization invited: nothing is made, and the page explains how teams get started.
    const stranger = `taylor.${stamp}@agency.example`;
    await seedAccount(stranger);
    await signIn(page, stranger, "recruiter");
    await page.waitForURL("**/onboarding/recruiter", { timeout: 20000 });
    check("B: Let's get your team onboarded.", await page.getByRole("heading", { level: 1, name: "Let's get your team onboarded." }).isVisible());
    check("B: the exact message", await page.getByText("Recruiter workspaces are available to verified organizations. Schedule a personalized demo with our team to get started.").isVisible());
    const book = page.getByTestId("recruiter-onboarding").getByRole("link", { name: /^Book a demo/ });
    check("B: Book a demo is the existing booking page, in a new tab", (await book.getAttribute("href")) === BOOKING && (await book.getAttribute("target")) === "_blank");
    check("B: Already invited? Sign in", (await page.getByRole("link", { name: "Sign in", exact: true }).getAttribute("href")) === "/login?as=recruiter");
    check("B: contact support", (await page.getByRole("link", { name: "support@hirvello.com" }).first().getAttribute("href")) === "mailto:support@hirvello.com");
    check("B: no account or workspace was made", (await sql("select id from users where email = $1", [stranger])).length === 0);
    await shot(page, "access-recruiter-onboarding");
    await page.goto(`${WEB}/recruiter`);
    await page.waitForURL((url) => !url.pathname.startsWith("/recruiter"), { timeout: 15000 });
    check("B: the workspace stays shut", path_(page).startsWith("/login?reason=account_not_linked"), page.url());
    await context.clearCookies();

    // Google can't get past approval either.
    const googler = `sam.lee.${stamp}@agency.example`;
    await google({ email: googler, fullName: "Sam Lee", cancel: false, enabled: true, siteUrl: null });
    await page.goto(`${WEB}/login?as=recruiter`);
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.waitForURL("**/onboarding/recruiter", { timeout: 20000 });
    check("Google on the recruiter sign-in offers a demo, not a workspace", await page.getByRole("heading", { name: "Let's get your team onboarded." }).isVisible());
    check("Google made no account", (await sql("select id from users where email = $1", [googler])).length === 0);
    await page.goto(`${WEB}/account`);
    check("My Hirvello for that sign-in: finish setting up, recruiter teams by demo", (await shows(page.getByTestId("account-not-linked"))) && (await page.getByRole("link", { name: "I'm on a recruiting team" }).getAttribute("href")) === "/onboarding/recruiter");
    await context.close();
  }

  /** Invitation-only onboarding, through Hirvello's admin portal, with each state a recruiter can be in. */
  async function invitations(browser) {
    await ops();
    const orgName = `Northwind Talent ${stamp}`;
    const jordan = `jordan.${stamp}@northwind.example`;
    const opsContext = await browser.newContext({ viewport: { width: 1360, height: 950 } });
    const admin = await opsContext.newPage();
    const errors = [];
    admin.on("pageerror", (error) => errors.push(error.message));
    await signIn(admin, OPS);
    await admin.waitForURL("**/admin", { timeout: 20000 });
    check("a platform admin lands in the admin portal", await admin.getByRole("heading", { name: "Organizations" }).isVisible());

    // After the demo: the organization, pending while Hirvello verifies it, and its first admin invited.
    await admin.getByRole("button", { name: "New organization" }).click();
    await admin.fill("#org-name", orgName);
    await admin.getByRole("button", { name: "Create organization" }).click();
    const panel = admin.getByTestId("organization-panel");
    check("the new organization is pending", await shows(panel.getByText("pending", { exact: true })));
    await panel.getByTestId("invite-form").locator("#invite-email").fill(jordan);
    await panel.getByTestId("invite-form").locator("#invite-name").fill("Jordan Park");
    await panel.getByRole("button", { name: "Send invitation" }).click();
    const linkBox = panel.getByTestId("invitation-link");
    check("the invitation is emailed, and its link shown once", await shows(linkBox.getByText(`Invitation emailed to ${jordan}`)));
    const jordanLink = await linkBox.getByRole("textbox", { name: "Invitation link" }).inputValue();
    check("the link is on this site", jordanLink.startsWith(`${WEB}/invite/`), jordanLink);
    const [stored] = await sql("select token_hash, role, accepted_at from workspace_invitations where email = $1", [jordan]);
    check("only the token's hash is kept", stored && stored.token_hash.length === 64 && !jordanLink.includes(stored.token_hash) && stored.role === "admin");
    await shot(admin, "access-admin");

    // Jordan follows the email, signs in through it, and accepts: the organization is still waiting for approval.
    const jordanContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const jordanPage = await jordanContext.newPage();
    const invite = await lastLink(jordan, "invite");
    check("Supabase sent the invitation email", Boolean(invite));
    await jordanPage.goto(invite);
    await jordanPage.waitForURL("**/invite/**", { timeout: 20000 });
    const join = jordanPage.getByRole("button", { name: `Join ${orgName}` });
    check("the invitation names the organization and the address", (await shows(join)) && (await jordanPage.getByText(jordan).first().isVisible()));
    await shot(jordanPage, "access-invitation");
    await join.click();
    await jordanPage.waitForURL("**/account", { timeout: 20000 });
    check("C: waiting for approval, with no access", await shows(jordanPage.getByTestId("workspace-pending")));
    check("C: says so, with support", (await jordanPage.getByRole("heading", { name: "Your organization is waiting for approval" }).isVisible()) && (await jordanPage.getByRole("link", { name: "support@hirvello.com" }).first().isVisible()));
    await shot(jordanPage, "access-account-pending");
    const [joined] = await sql("select u.role, k.name from users u join companies k on k.id = u.company_id where u.email = $1", [jordan]);
    check("Jordan joined as the invitation's role, in its organization", joined?.role === "admin" && joined?.name === orgName);
    await jordanPage.goto(`${WEB}/recruiter/today`);
    await jordanPage.waitForURL("**/account", { timeout: 15000 });
    check("C: the workspace itself stays shut", true);

    // The same link again, by anyone: used.
    const strangerContext = await browser.newContext();
    const strangerPage = await strangerContext.newPage();
    await strangerPage.goto(jordanLink);
    check("a used invitation can't be used again", await shows(strangerPage.getByRole("heading", { name: "This invitation was already used" })));
    await strangerPage.goto(`${WEB}/invite/not-a-real-invitation-token-at-all`);
    check("a made-up link isn't valid", await shows(strangerPage.getByRole("heading", { name: "This invitation link isn't valid" })));

    // A: Hirvello approves; Jordan's next visit opens the workspace.
    await admin.getByTestId("organization-actions").getByRole("button", { name: "Approve" }).click();
    check("approved", await shows(admin.getByTestId("organization-panel").getByText("active", { exact: true })));
    await jordanPage.goto(`${WEB}/account`);
    await jordanPage.waitForURL("**/recruiter**", { timeout: 20000 });
    check("A: an approved recruiter goes straight to the workspace", new URL(jordanPage.url()).pathname.startsWith("/recruiter"));

    // Team invitations only once Hirvello allows them, and only into this workspace.
    await jordanPage.goto(`${WEB}/recruiter/settings`);
    check("no team invitations until Hirvello allows them", (await jordanPage.getByText("Full Recruiting Workspace").first().isVisible()) && (await jordanPage.getByTestId("team-invitations").count()) === 0);
    await admin.getByTestId("organization-actions").getByRole("button", { name: "Allow team invitations" }).click();
    await shows(admin.getByTestId("organization-actions").getByRole("button", { name: "Stop team invitations" }));
    await jordanPage.reload();
    const team = jordanPage.getByTestId("team-invitations");
    check("an allowed org admin can invite the team", await shows(team));
    const casey = `casey.${stamp}@northwind.example`;
    await team.locator("#team-email").fill(casey);
    await team.getByRole("button", { name: "Invite", exact: true }).click();
    check("the team invitation is made", await shows(team.getByTestId("invitation-link")));
    const [teamInvite] = await sql("select i.role, k.name from workspace_invitations i join companies k on k.id = i.company_id where i.email = $1", [casey]);
    check("always as a recruiter, into Jordan's own organization", teamInvite?.role === "recruiter" && teamInvite?.name === orgName);

    // Someone who already has a sign-in: not emailed, so the admin passes the link on; they sign in with their password.
    const pat = `pat.${stamp}@northwind.example`;
    await seedAccount(pat, { verified: true });
    await admin.reload();
    await admin.getByTestId("organizations").getByRole("button", { name: new RegExp(orgName) }).click();
    const form = admin.getByTestId("invite-form");
    await form.locator("#invite-email").fill(pat);
    await form.locator("#invite-role").selectOption("recruiter");
    await admin.getByRole("button", { name: "Send invitation" }).click();
    const patBox = admin.getByTestId("invitation-link");
    check("an address with a sign-in isn't emailed: the admin is told to pass the link on", await shows(patBox.getByText(/pass this link to/)));
    const patLink = await patBox.getByRole("textbox", { name: "Invitation link" }).inputValue();

    // Signed in as someone else: told whose invitation it is, and nothing is accepted.
    const sophiaContext = await browser.newContext();
    const sophiaPage = await sophiaContext.newPage();
    await signIn(sophiaPage, "sophia.martinez@example.com", "candidate");
    await sophiaPage.waitForURL("**/candidate**", { timeout: 20000 });
    await sophiaPage.goto(patLink);
    check("another account is told the invitation is for someone else", (await shows(sophiaPage.getByText(/You're signed in as/))) && (await sophiaPage.getByRole("button", { name: /^Join/ }).count()) === 0);
    await sophiaContext.close();

    const patContext = await browser.newContext();
    const patPage = await patContext.newPage();
    await patPage.goto(patLink);
    await patPage.getByRole("link", { name: "Sign in", exact: true }).click();
    await patPage.waitForURL("**/login?as=recruiter&next=**");
    await patPage.fill("#email", pat);
    await patPage.fill("#password", PASSWORD);
    await patPage.click('button[type="submit"]');
    await patPage.waitForURL("**/invite/**", { timeout: 20000 });
    await patPage.getByRole("button", { name: `Join ${orgName}` }).click();
    await patPage.waitForURL("**/recruiter**", { timeout: 20000 });
    check("signing in from an invitation returns to it, and joining opens the workspace", new URL(patPage.url()).pathname.startsWith("/recruiter"));

    // A new person with no sign-in yet (Hirvello's own invitation email): they make one for that address only.
    const [org] = await sql("select id from companies where name = $1", [orgName]);
    const fresh = `riley.${stamp}@northwind.example`;
    const freshToken = randomBytes(32).toString("base64url");
    await sql(
      `insert into workspace_invitations (id, company_id, email, full_name, role, token_hash, created_at, expires_at)
       values ($1, $2, $3, '', 'recruiter', $4, now(), now() + interval '7 days')`,
      [randomUUID(), org.id, fresh, createHash("sha256").update(freshToken).digest("hex")],
    );
    const freshContext = await browser.newContext();
    const freshPage = await freshContext.newPage();
    await freshPage.goto(`${WEB}/invite/${freshToken}`);
    check("the invitation offers to make a sign-in for its address", (await shows(freshPage.getByRole("button", { name: "Create sign-in" }))) && (await freshPage.locator("#invite-email").inputValue()) === fresh);
    await freshPage.fill("#invite-name", "Riley Fox");
    await freshPage.fill("#invite-password", "Northwind-2026");
    await freshPage.fill("#confirm-invite-password", "Northwind-2025");
    await freshPage.getByRole("button", { name: "Create sign-in" }).click();
    check(
      "the invitation's sign-in asks for the password twice and won't go on until they match",
      (await shows(freshPage.getByTestId("password-confirmation").getByText("The passwords don't match."))) && (await freshPage.getByText(/We sent a link to/).count()) === 0,
    );
    await freshPage.getByRole("button", { name: "Show password confirmation" }).click();
    check("the invitation's confirmation shows on its own", (await freshPage.locator("#confirm-invite-password").getAttribute("type")) === "text" && (await freshPage.locator("#invite-password").getAttribute("type")) === "password");
    await freshPage.fill("#confirm-invite-password", "Northwind-2026");
    await freshPage.getByRole("button", { name: "Create sign-in" }).click();
    check("asks to verify the address", await shows(freshPage.getByText(/We sent a link to/)));
    await freshPage.goto(await lastLink(fresh, "signup"));
    await freshPage.waitForURL("**/invite/**", { timeout: 20000 });
    await freshPage.getByRole("button", { name: `Join ${orgName}` }).click();
    await freshPage.waitForURL("**/recruiter**", { timeout: 20000 });
    const [riley] = await sql("select role, full_name from users where email = $1", [fresh]);
    check("a new invitee joins with the name they gave", riley?.role === "recruiter" && riley?.full_name === "Riley Fox");

    // Expired and withdrawn invitations.
    const lee = `lee.${stamp}@northwind.example`;
    await form.locator("#invite-email").fill(lee);
    await admin.getByRole("button", { name: "Send invitation" }).click();
    const leeLink = await sentLink(admin, lee);
    await sql("update workspace_invitations set created_at = now() - interval '9 days', expires_at = now() - interval '2 days' where email = $1", [lee]);
    await strangerPage.goto(leeLink);
    check("an expired invitation is refused", await shows(strangerPage.getByRole("heading", { name: "This invitation has expired" })));
    const morgan = `morgan.${stamp}@northwind.example`;
    await form.locator("#invite-email").fill(morgan);
    await admin.getByRole("button", { name: "Send invitation" }).click();
    const morganLink = await sentLink(admin, morgan);
    await admin.reload();
    await admin.getByTestId("organizations").getByRole("button", { name: new RegExp(orgName) }).click();
    await admin.getByTestId("invitations").getByRole("listitem").filter({ hasText: morgan }).getByRole("button", { name: "Revoke" }).click();
    await shows(admin.getByTestId("invitations").getByRole("listitem").filter({ hasText: morgan }).getByText("revoked"));
    await strangerPage.goto(morganLink);
    check("a withdrawn invitation is refused", await shows(strangerPage.getByRole("heading", { name: "This invitation was withdrawn" })));

    // D: suspended. The workspace closes for everyone in it, at once.
    await admin.getByTestId("organization-actions").getByRole("button", { name: "Suspend" }).click();
    await shows(admin.getByTestId("organization-panel").getByText("suspended", { exact: true }));
    await jordanPage.goto(`${WEB}/recruiter/today`);
    await jordanPage.waitForURL("**/account", { timeout: 15000 });
    check("D: suspended: access denied, with support", (await shows(jordanPage.getByTestId("workspace-suspended"))) && (await jordanPage.getByRole("link", { name: "support@hirvello.com" }).first().isVisible()));
    await shot(jordanPage, "access-account-suspended");
    const patToken = await token(pat);
    const closed = await api(patToken, "GET", "/candidates");
    check("D: the API refuses the suspended workspace too", closed.status === 403 && closed.code === "workspace_suspended", `${closed.status} ${closed.code}`);
    // An open, unused invitation (Pat's link was used already, so it can't show this): the workspace's status refuses it.
    const quinnToken = randomBytes(32).toString("base64url");
    await sql(
      `insert into workspace_invitations (id, company_id, email, full_name, role, token_hash, created_at, expires_at)
       values ($1, $2, $3, '', 'recruiter', $4, now(), now() + interval '7 days')`,
      [randomUUID(), org.id, `quinn.${stamp}@northwind.example`, createHash("sha256").update(quinnToken).digest("hex")],
    );
    await strangerPage.goto(`${WEB}/invite/${quinnToken}`);
    check("an open invitation to a suspended workspace is refused", await shows(strangerPage.getByRole("heading", { name: "This workspace isn't available" })));

    // Reactivated; then one person's access suspended.
    await admin.getByTestId("organization-actions").getByRole("button", { name: "Reactivate" }).click();
    await shows(admin.getByTestId("organization-panel").getByText("active", { exact: true }));
    await admin.getByTestId("people").getByRole("listitem").filter({ hasText: pat }).getByRole("button", { name: "Suspend access" }).click();
    await shows(admin.getByTestId("people").getByRole("listitem").filter({ hasText: pat }).getByText("suspended"));
    await patContext.clearCookies();
    await signIn(patPage, pat, "recruiter");
    check("D: a suspended person can't sign in, and is told who to contact", await shows(patPage.getByRole("alert").getByText(/This account has been disabled. If you think this is a mistake, contact support@hirvello.com./)));

    // Rejected: an organization Hirvello turned down never opens, and its invitations stop working.
    const rejectedName = `Shady Staffing ${stamp}`;
    await admin.getByRole("button", { name: "New organization" }).click();
    await admin.fill("#org-name", rejectedName);
    await admin.getByRole("button", { name: "Create organization" }).click();
    await shows(admin.getByTestId("organization-panel").getByText("pending", { exact: true }));
    await admin.getByTestId("invite-form").locator("#invite-email").fill(`ray.${stamp}@shady.example`);
    await admin.getByRole("button", { name: "Send invitation" }).click();
    const rayLink = await sentLink(admin, `ray.${stamp}@shady.example`);
    await admin.getByTestId("organization-actions").getByRole("button", { name: "Reject" }).click();
    await shows(admin.getByTestId("organization-panel").getByText("rejected", { exact: true }));
    await strangerPage.goto(rayLink);
    check("an invitation to a rejected organization is refused", await shows(strangerPage.getByRole("heading", { name: "This workspace isn't available" })));

    // Every change is in the audit trail.
    await admin.reload();
    const trail = await admin.getByTestId("audit-trail").innerText();
    for (const action of ["organization.created", "invitation.created", "invitation.accepted", "invitation.revoked", "organization.status_changed", "organization.team_invites_allowed", "member.suspended", "platform.admin_granted"]) {
      check(`audit trail: ${action}`, trail.includes(action));
    }
    check("no page errors in the admin portal", errors.length === 0, errors.join(" | "));
    await Promise.all([opsContext, jordanContext, strangerContext, patContext, freshContext].map((c) => c.close()));
  }

  /** What must be refused, tried over the API with real tokens. */
  async function escalation() {
    await ops();
    const [alex, sam, sophia, opsToken] = await Promise.all(["alex.chen@encord.example", "sam@samscafe.example", "sophia.martinez@example.com", OPS].map((email) => token(email)));
    const fresh = `fresh.${stamp}@inbox.example`;
    await seedAccount(fresh, { verified: true });
    const newcomer = await token(fresh);
    const [encord] = await sql("select id from companies where slug = 'encord'");
    const [cafe] = await sql("select id from companies where slug = 'sams-cafe'");
    const someoneElse = await api(opsToken, "POST", `/admin/organizations/${encord.id}/invitations`, { email: `x.${stamp}@encord.example`, role: "recruiter" });
    check("a platform admin can invite to an organization", someoneElse.status === 201, `${someoneElse.status}`);

    const tries = [
      ["a new account making a recruiting workspace", newcomer, "POST", "/accounts/workspace", { full_name: "Fresh Person", company_name: "Fresh Co", location: "Austin, TX", mode: "full", accepted_terms: true }, 403, "recruiters_by_invitation"],
      ["a small business without agreeing to the terms", newcomer, "POST", "/accounts/workspace", { full_name: "Fresh Person", company_name: "Fresh Co", location: "Austin, TX", mode: "simple" }, 422, "terms_required"],
      ["a small business turning itself into a recruiting team", sam, "PATCH", "/workspace", { mode: "full" }, 403, "mode_change_not_allowed"],
      ["a small business owner making a recruiting workspace", sam, "POST", "/accounts/workspace", { full_name: "Sam", company_name: "Sam Recruiting", location: "Austin, TX", mode: "full", accepted_terms: true }, 403, "recruiters_by_invitation"],
      ["a small business inviting recruiters", sam, "POST", "/workspace/invitations", { email: `r.${stamp}@example.com` }, 403, "invites_not_allowed"],
      ["a recruiter inviting without permission", alex, "POST", "/workspace/invitations", { email: `r.${stamp}@example.com` }, 403, null],
      ["a workspace admin opening the admin portal", sam, "GET", "/admin/organizations", undefined, 403, null],
      ["a recruiter approving their own organization", alex, "PATCH", `/admin/organizations/${encord.id}`, { status: "active", members_can_invite: true }, 403, null],
      ["a recruiter inviting into another organization", alex, "POST", `/admin/organizations/${cafe.id}/invitations`, { email: `r.${stamp}@example.com`, role: "admin" }, 403, null],
      ["a candidate opening the admin portal", sophia, "GET", "/admin/audit", undefined, 403, null],
      ["anyone signed out opening the admin portal", null, "GET", "/admin/organizations", undefined, 401, null],
      ["someone else's invitation", sam, "POST", "/invitations/accept", { token: "x".repeat(43) }, 404, "invitation_not_found"],
      ["a platform admin inviting a candidate's address", opsToken, "POST", `/admin/organizations/${encord.id}/invitations`, { email: "sophia.martinez@example.com", role: "recruiter" }, 409, "candidate_email"],
      ["a platform admin inviting someone as a candidate", opsToken, "POST", `/admin/organizations/${encord.id}/invitations`, { email: `c.${stamp}@encord.example`, role: "candidate" }, 422, null],
      ["a platform admin suspending their own access", opsToken, "PATCH", `/admin/members/${(await sql("select id from users where email = $1", [OPS]))[0].id}`, { disabled: true }, 403, "own_account"],
    ];
    for (const [what, bearer, method, where, body, status, code] of tries) {
      const result = await api(bearer, method, where, body);
      check(`refused: ${what}`, result.status === status && (!code || result.code === code), `${result.status} ${result.code ?? ""}`);
    }
    // An invitation's own token, but the wrong person: refused, and still open for the right one.
    const wrong = await api(sam, "POST", "/invitations/accept", { token: someoneElse.json.token });
    check("refused: accepting an invitation sent to another address", wrong.status === 403 && wrong.code === "invitation_wrong_email", `${wrong.status} ${wrong.code}`);
    const [still] = await sql("select accepted_at from workspace_invitations where email = $1", [`x.${stamp}@encord.example`]);
    check("and the invitation is still unused", still.accepted_at === null);
    // Fields the API doesn't take are never applied.
    await api(sam, "PATCH", "/workspace", { name: "Sam's Cafe", is_platform_admin: true, status: "active", verified: true, members_can_invite: true });
    const [samRow] = await sql("select u.is_platform_admin, u.role, k.workspace_mode, k.verified_at is not null as verified, k.members_can_invite from users u join companies k on k.id = u.company_id where u.email = 'sam@samscafe.example'");
    check("nothing about Sam's access changed", !samRow.is_platform_admin && samRow.role === "admin" && samRow.workspace_mode === "simple" && !samRow.members_can_invite, JSON.stringify(samRow));
    check("no workspace was made for the newcomer", (await sql("select id from users where email = $1", [fresh])).length === 0);
    const me = await api(sam, "GET", "/me");
    check("/me says Sam isn't a platform admin", me.json?.is_platform_admin === false && me.json?.workspace?.status === "active");
  }

  /** Typing an address directly: everyone ends up where their record says, and nowhere else. */
  async function directAccess(browser) {
    await ops();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    for (const where of ["/recruiter/today", "/hire/applicants", "/candidate", "/admin", "/account"]) {
      await page.goto(`${WEB}${where}`);
      await page.waitForURL("**/login**", { timeout: 15000 });
      check(`signed out: ${where} asks to sign in and remembers it`, new URL(page.url()).searchParams.get("next") === where, page.url());
    }
    const visits = [
      ["sophia.martinez@example.com", "candidate", [["/admin", "/candidate"], ["/recruiter", "/candidate"], ["/hire", "/candidate"]]],
      ["sam@samscafe.example", "business", [["/recruiter/today", "/hire"], ["/admin", "/hire"], ["/candidate", "/hire"]]],
      ["alex.chen@encord.example", "recruiter", [["/admin", "/recruiter"], ["/hire", "/recruiter"], ["/candidate", "/recruiter"]]],
      [OPS, null, [["/recruiter", "/admin"], ["/hire", "/admin"], ["/account", "/admin"]]],
    ];
    for (const [email, as, paths] of visits) {
      await context.clearCookies();
      await signIn(page, email, as);
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
      for (const [where, lands] of paths) {
        await page.goto(`${WEB}${where}`);
        await page.waitForURL((url) => url.pathname.startsWith(lands), { timeout: 15000 }).catch(() => {});
        check(`${email.split("@")[0]}: ${where} lands in ${lands}`, new URL(page.url()).pathname.startsWith(lands), page.url());
      }
    }
    await context.close();
  }

  /** Signing out, a session that's gone, and coming back to the page you were on. */
  async function sessions(browser) {
    await ops();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await signIn(page, OPS);
    await page.waitForURL("**/admin", { timeout: 20000 });
    await page.getByRole("banner").getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("**/login?reason=signed_out", { timeout: 15000 });
    check("signing out says so", await shows(page.getByText("You've signed out.")));
    check("and leaves no session behind", (await context.cookies()).every((cookie) => !/-auth-token/.test(cookie.name)));
    await page.goto(`${WEB}/admin`);
    await page.waitForURL("**/login?next=%2Fadmin", { timeout: 15000 });
    check("after signing out the admin portal asks to sign in again", true);
    // The intended page survives the sign-in, for each kind of account.
    for (const [email, as, where] of [["alex.chen@encord.example", "recruiter", "/recruiter/interviews"], ["sam@samscafe.example", "business", "/hire/applicants"], [OPS, null, "/admin"]]) {
      await context.clearCookies();
      await page.goto(`${WEB}${where}`);
      await page.waitForURL("**/login?next=**", { timeout: 15000 });
      if (as) await page.goto(`${page.url()}&as=${as}`);
      await page.fill("#email", email);
      await page.fill("#password", PASSWORD);
      await page.click('button[type="submit"]');
      await page.waitForURL((url) => url.pathname === where, { timeout: 20000 }).catch(() => {});
      check(`${email.split("@")[0]} comes back to ${where}`, new URL(page.url()).pathname === where, page.url());
    }
    // A session that has ended (its cookie gone) sends the next page to sign in, with the page kept. Off the portal
    // first: an open page notices the ended session itself and goes to sign in, racing the next page.
    await page.goto("about:blank");
    await context.clearCookies();
    await page.goto(`${WEB}/hire/jobs`);
    await page.waitForURL("**/login?next=%2Fhire%2Fjobs", { timeout: 15000 });
    check("an ended session asks to sign in again, keeping the page", true);
    await context.close();
  }

  /** The new pages at phone width, and every link the navigation, footer and ways in offer. */
  async function accessLayout(browser) {
    await ops();
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await phone.newPage();
    for (const where of ["/start", "/login?as=recruiter", "/login?as=business", "/onboarding/recruiter", "/signup/business", "/for-recruiters"]) {
      await page.goto(`${WEB}${where}`);
      await page.waitForLoadState("networkidle").catch(() => {});
      const extra = await overflow(page);
      check(`phone: ${where} fits the screen`, extra <= 1, `overflow ${extra}px`);
    }
    await page.goto(`${WEB}/start`);
    await shot(page, "access-start-phone");
    await page.goto(`${WEB}/login?as=recruiter`);
    await shot(page, "access-login-phone", false);
    await signIn(page, OPS);
    await page.waitForURL("**/admin", { timeout: 20000 });
    await page.getByTestId("organizations").waitFor();
    const extra = await overflow(page);
    check("phone: /admin fits the screen", extra <= 1, `overflow ${extra}px`);
    await phone.close();

    // Every link: header, phone menu, footer, the ways in and the recruiter pages. Local ones must answer.
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const site = await desktop.newPage();
    const links = new Set();
    const collect = async (where, scope = "a[href]") => {
      await site.goto(`${WEB}${where}`);
      for (const href of await site.locator(scope).evaluateAll((els) => els.map((el) => el.getAttribute("href")))) links.add(href);
    };
    await collect("/", "header a[href], footer a[href]");
    await collect("/start", "main a[href]");
    await collect("/login?as=recruiter");
    await collect("/onboarding/recruiter");
    await collect("/for-recruiters", "main a[href]");
    await collect("/pricing", "main a[href]");
    const local = [...links].filter((href) => href.startsWith("/") && !href.startsWith("//"));
    const external = [...links].filter((href) => /^https?:/.test(href));
    for (const href of local) {
      const response = await fetch(`${WEB}${href}`, { redirect: "follow" });
      check(`link answers: ${href}`, response.status < 400, `${response.status}`);
    }
    check("the only booking link is the existing one", external.filter((href) => /calendar|book/i.test(href)).every((href) => href === BOOKING), external.join(" "));
    for (const [old, lands] of [["/signin", "/login"], ["/signup/employer", "/signup/business"], ["/signup/employer?mode=full", "/onboarding/recruiter"]]) {
      const response = await fetch(`${WEB}${old}`, { redirect: "manual" });
      check(`old link ${old} goes to ${lands}`, [303, 307, 308].includes(response.status) && new URL(response.headers.get("location"), WEB).pathname === lands, `${response.status} ${response.headers.get("location")}`);
    }
    await desktop.close();
  }

  /**
   * The header's Recruiters, Small Business and Candidates once signed in: each side's sign-in page, which opens the
   * account's own side straight away and asks for the right account on the others (not the sales page, as if signed
   * out). Reported: a candidate on the job board followed Recruiters and got the recruiters' page.
   */
  async function headerDoors(browser) {
    const nav = (page) => page.locator("header").getByRole("navigation", { name: "Website" }).first();
    // The header learns it's signed in once the page has loaded in the browser, then its links change.
    async function leadsTo(page, name, href) {
      try {
        await page.waitForFunction(
          ([label, target]) =>
            [...document.querySelectorAll('header nav[aria-label="Website"] a')].some(
              (a) => a.textContent.trim() === label && a.getAttribute("href") === target,
            ),
          [name, href],
          { timeout: 10000 },
        );
        return true;
      } catch {
        return false;
      }
    }
    async function follow(page, name, href) {
      await page.goto(`${WEB}/jobs`);
      await leadsTo(page, name, href);
      await nav(page).getByRole("link", { name, exact: true }).click();
    }
    const notice = (page) => page.getByTestId("signed-in-elsewhere");

    // A candidate, as reported.
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await signIn(page, "sophia.martinez@example.com", "candidate");
    await page.waitForURL("**/candidate**", { timeout: 20000 });
    await page.goto(`${WEB}/jobs`);
    check("signed-in candidate on /jobs: Recruiters leads to the recruiter sign-in", await leadsTo(page, "Recruiters", "/login?as=recruiter"));
    check("signed-in candidate on /jobs: Small Business leads to the small business sign-in", await leadsTo(page, "Small Business", "/login?as=business"));
    await follow(page, "Recruiters", "/login?as=recruiter");
    await page.waitForURL("**/login?as=recruiter", { timeout: 20000 });
    check("candidate following Recruiters gets the sign-in page, not the recruiters' page", await shows(page.getByRole("heading", { level: 1, name: "Welcome back" })));
    check("it names who's signed in and asks for a recruiter account", (await shows(notice(page).getByText("sophia.martinez@example.com"))) && (await notice(page).getByText(/recruiter account/).isVisible()));
    check("with the way back to their own portal", (await notice(page).getByRole("link", { name: "go back to your Candidate portal" }).getAttribute("href")) === "/candidate");
    await shot(page, "header-door-candidate-recruiters");
    await follow(page, "Small Business", "/login?as=business");
    await page.waitForURL("**/login?as=business", { timeout: 20000 });
    check("candidate following Small Business gets that sign-in, asking for a small business account", await shows(notice(page).getByText(/small business account/)));
    await follow(page, "Candidates", "/login?as=candidate");
    await page.waitForURL("**/candidate**", { timeout: 20000 });
    check("candidate following Candidates goes straight to their portal", new URL(page.url()).pathname.startsWith("/candidate"));
    // Signing in there with the right account switches to it.
    await signIn(page, "alex.chen@encord.example", "recruiter");
    await page.waitForURL("**/recruiter**", { timeout: 20000 });
    check("signing in there with a recruiter account opens the recruiter workspace", new URL(page.url()).pathname.startsWith("/recruiter"));
    await context.close();

    // A small business owner and a recruiter: their own side opens, the other asks.
    for (const [email, as, own, ownPath, other] of [
      ["sam@samscafe.example", "business", "Small Business", "/hire", "Recruiters"],
      ["alex.chen@encord.example", "recruiter", "Recruiters", "/recruiter", "Small Business"],
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const p = await ctx.newPage();
      await signIn(p, email, as);
      await p.waitForURL(`**${ownPath}**`, { timeout: 20000 });
      await follow(p, own, `/login?as=${as}`);
      await p.waitForURL(`**${ownPath}**`, { timeout: 20000 });
      check(`${email}: ${own} opens their own workspace`, new URL(p.url()).pathname.startsWith(ownPath));
      await follow(p, other, `/login?as=${other === "Recruiters" ? "recruiter" : "business"}`);
      check(`${email}: ${other} asks for that side's account`, (await shows(notice(p))) && (await notice(p).getByText(email).isVisible()));
      await follow(p, "Candidates", "/login?as=candidate");
      check(`${email}: Candidates asks for a candidate account`, await shows(notice(p).getByText(/candidate account/)));
      await ctx.close();
    }

    // Signed out, nothing changes: the audience pages.
    const out = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await out.goto(`${WEB}/jobs`);
    check("signed out, Recruiters is still the recruiters' page", (await nav(out).getByRole("link", { name: "Recruiters", exact: true }).getAttribute("href")) === "/for-recruiters");
    await out.goto(`${WEB}/login?as=recruiter`);
    check("signed out, the recruiter sign-in shows no signed-in notice", (await out.getByTestId("signed-in-elsewhere").count()) === 0);
    await out.context().close();
  }

  return { waysIn, recruiterDoor, invitations, escalation, directAccess, sessions, accessLayout, headerDoors };
}
