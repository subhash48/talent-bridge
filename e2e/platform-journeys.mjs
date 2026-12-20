// The four products' journeys on the e2e stack (journeys.mjs runs them): the Career Copilot, evidence-first
// screening, Gigs, Simple Hire's steps, and the attempts that must be refused. kit is journeys.mjs's own helpers.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf-8");
const API = process.env.E2E_API_URL ?? "http://localhost:8300/api/v1";

const RESUME = `Casey Morgan
casey.morgan@inbox.example | +1 415 555 8812 | 12 Elm Street, Springfield

Summary
Backend engineer.

Experience
Backend Engineer, Northwind
Jan 2021 - Present
- Built REST APIs in Python with FastAPI
- Maintained PostgreSQL databases in production

Skills
Python, Terraform
`;
const DESCRIPTION = `We build payment tools.

Requirements: Python, FastAPI, Kubernetes, 3+ years of PostgreSQL

Nice to have: Terraform`;

export function platformJourneys({ WEB, AUTH, PASSWORD, PYTHON, SHOTS, check, shows, sql, signIn, lastLink }) {
  const resume = path.join(tmpdir(), "hirvello-e2e-resume.docx");
  execFileSync(PYTHON, [path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1")), "make_resume.py"), resume], { input: RESUME });
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
  const main = (page) => page.locator("main").first();

  async function token(email, password = PASSWORD) {
    const response = await fetch(`${AUTH}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: "e2e-publishable-key" },
      body: JSON.stringify({ email, password }),
    });
    return (await response.json()).access_token;
  }

  /** The API as someone: their status and JSON. */
  async function api(bearer, method, where, body) {
    const response = await fetch(`${API}${where}`, {
      method,
      headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  }

  let posted = null; // the job journeys A and B share
  async function job() {
    if (posted) return posted;
    const alex = await token("alex.chen@encord.example");
    const { json } = await api(alex, "POST", "/jobs", { title: "Payments Engineer", status: "open", location: "Remote", description: DESCRIPTION });
    return (posted = json);
  }

  let casey = null; // a brand new candidate, signed up the way anyone does
  async function newCandidate(page, next) {
    const email = `casey.morgan.${Date.now()}@inbox.example`;
    await page.goto(`${WEB}/signup?next=${encodeURIComponent(next)}`);
    await page.fill("#full-name", "Casey Morgan");
    await page.fill("#email", email);
    await page.fill("#password", "river-lamp-42");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByText("Check your email to verify your account.").waitFor({ timeout: 10000 });
    await page.goto(await lastLink(email, "signup"));
    await page.waitForURL(`${WEB}${next}`, { timeout: 20000 });
    return (casey = { email, password: "river-lamp-42" });
  }

  /** Journey A: sign up, find a job, Career Copilot, save, apply, track. */
  async function careerCopilot(browser) {
    const role = await job();
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${WEB}/jobs/${role.id}`);
    check("A: signed out, the Copilot asks to sign in", await shows(page.getByRole("link", { name: "Sign in to use your Career Copilot" })));
    await newCandidate(page, `/jobs/${role.id}`);
    check("A: a new candidate is back at the job", await shows(page.getByRole("heading", { name: "Payments Engineer" })));
    check("A: signed in, the site header leads to their portal", await shows(page.getByRole("banner").getByRole("link", { name: "My Hirvello" })));
    check("A: the Copilot asks for a résumé", await shows(page.getByText("Your Career Copilot needs a résumé")));
    await page.locator('input[type="file"]').first().setInputFiles(resume);
    await page.getByText("Required, shown in your résumé").waitFor({ timeout: 20000 });
    const analysis = await main(page).innerText();
    check("A: the analysis counts what's shown", analysis.includes("3 of 4"), analysis.match(/\d of \d/)?.[0]);
    check("A: it quotes the résumé", analysis.includes("Built REST APIs in Python with FastAPI"));
    check("A: Kubernetes is not shown, never a rejection", analysis.includes("Not shown") && !/reject|score|unqualified/i.test(analysis));
    await shot(page, "copilot-analysis");
    await page.getByRole("button", { name: "Save job" }).click();
    check("A: the job is saved", await shows(page.getByRole("button", { name: "Saved" })));
    await page.getByRole("tab", { name: "Skills to build" }).click();
    check("A: the gap names Kubernetes with an official link", await shows(page.getByRole("link", { name: /Kubernetes Basics/ })));
    await page.getByRole("tab", { name: "Contacts" }).click();
    check("A: no guessed contact", await shows(page.getByText(/doesn't name a recruiter/)));
    await page.getByRole("tab", { name: "Messages" }).click();
    await page.getByRole("button", { name: "Write a draft" }).click();
    await page.getByRole("button", { name: "Save to my drafts" }).click({ timeout: 15000 });
    check("A: the draft is saved", await shows(page.getByText("Saved to your drafts")));
    await page.getByRole("tab", { name: "Projects" }).click();
    await page.getByRole("button", { name: "Save project" }).first().click({ timeout: 15000 });
    check("A: a project plan is saved", await shows(page.getByText("Project saved")));
    await page.getByRole("tab", { name: "Interview" }).click();
    check("A: prep says it doesn't know the process", await shows(page.getByText(/doesn't know Encord's interview process/)));
    await shot(page, "copilot-interview");

    await page.goto(`${WEB}/jobs/${role.id}/apply`);
    await page.waitForLoadState("networkidle");
    await page.fill("#candidate-apply-phone", "+1 415 555 8812");
    check("A: sharing the number is asked, unticked", !(await page.locator("#candidate-apply-phone-consent").isChecked()));
    await page.setInputFiles("#candidate-apply-resume", resume);
    await page.getByRole("button", { name: /Submit|Apply/ }).last().click();
    await page.getByText(/application (has been |was )?(sent|submitted)/i).first().waitFor({ timeout: 20000 });
    const [application] = await sql("select a.id, a.phone from applications a join candidates c on c.id = a.candidate_id where c.email = $1", [casey.email]);
    check("A: applied, and the number wasn't passed on", Boolean(application) && application.phone === null);

    await page.goto(`${WEB}/candidate/tracker`);
    check("A: the tracker has the application, from the employer", await shows(page.getByText("· from the employer")));
    await page.getByRole("button", { name: "Record an application" }).click();
    await page.getByLabel("Company").fill("Elsewhere Ltd");
    await page.getByLabel("Role").fill("Data Engineer");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    check("A: an application elsewhere is the candidate's own note", await shows(page.getByText("· your note")));
    await shot(page, "tracker");
    for (const [where, text] of [["saved", "Payments Engineer"], ["projects", "steps done"], ["drafts", "Outreach"], ["resumes", "hirvello-e2e-resume.docx"], ["privacy", "Only you see"]]) {
      await page.goto(`${WEB}/candidate/${where}`);
      check(`A: ${where} page`, await shows(page.getByText(text).first()));
      await shot(page, `candidate-${where}`);
    }
    check("A: no page errors", errors.length === 0, errors.join(" | "));
    await context.close();
  }

  /** Journey B: approve criteria, screen, read the evidence, ask, decide; the candidate answers. */
  async function screening(browser) {
    const role = await job();
    if (!casey) await careerCopilot(browser);
    const context = await browser.newContext({ viewport: { width: 1500, height: 950 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await signIn(page, "alex.chen@encord.example");
    await page.waitForURL("**/recruiter**", { timeout: 20000 });
    await page.goto(`${WEB}/recruiter/screening?job=${role.id}`);
    await page.getByRole("button", { name: "Review the draft" }).click();
    check("B: the draft comes from the job", (await page.getByLabel("Criterion").first().inputValue()) === "Python");
    await page.getByRole("button", { name: "Approve criteria" }).click();
    check("B: version 1 is approved", await shows(page.getByText(/Criteria version 1, approved by Alex Chen/)));
    await page.getByRole("button", { name: "Screen all" }).click();
    await page.getByText(/Screened 1 application/).waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: /Casey Morgan/ }).click();
    await page.getByRole("region", { name: "Criteria and actions" }).waitFor({ timeout: 15000 });
    const panel = page.getByRole("region", { name: "Criteria and actions" });
    check("B: evidence is quoted", await shows(panel.getByText(/Built REST APIs in Python with FastAPI/)));
    check("B: the passages are marked in the résumé", (await page.locator("mark").count()) > 0);
    await shot(page, "screening");
    await panel.getByLabel("Question").fill("Have you run Kubernetes in production?");
    await panel.getByRole("button", { name: "Send question" }).click();
    check("B: the question waits for an answer", await shows(panel.getByText("Waiting for an answer")));
    const [before] = await sql("select stage from applications where job_id = $1", [role.id]);
    await panel.getByRole("button", { name: "Hold" }).click();
    await panel.getByLabel(/Why/).fill("Waiting for the Kubernetes answer.");
    await panel.getByRole("button", { name: "Record decision" }).click();
    check("B: the decision is recorded with a name", await shows(panel.getByText(/Latest:.*Hold.*Alex Chen/)));
    const [after] = await sql("select stage from applications where job_id = $1", [role.id]);
    check("B: deciding moves nobody", before.stage === after.stage);

    await page.getByRole("button", { name: /Blind review off/ }).click();
    check("B: blind review hides the name", await shows(page.getByRole("button", { name: /Applicant [0-9A-F]{4}/ })));
    await page.waitForTimeout(800);
    const hidden = await main(page).innerText();
    check("B: no name, email, phone or address anywhere on screen", !/Casey|Morgan|inbox\.example|555 8812|12 Elm/.test(hidden), hidden.match(/Casey|Morgan|inbox\.example|555 8812|12 Elm/)?.[0]);
    await shot(page, "screening-blind");
    await page.getByRole("button", { name: "Reveal identity" }).click();
    check("B: revealing shows who it is", await shows(page.getByRole("heading", { name: "Casey Morgan" })));
    const [reveals] = await sql("select count(*)::int as n from audit_events where action = 'screening.identity_revealed' and job_id = $1", [role.id]);
    check("B: the reveal is in the audit trail", reveals.n === 1);
    await page.getByRole("button", { name: /Blind review on/ }).click();
    check("B: no page errors", errors.length === 0, errors.join(" | "));
    await context.close();

    const other = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    const mine = await other.newPage();
    await signIn(mine, casey.email, "candidate", casey.password);
    await mine.waitForURL("**/candidate**", { timeout: 20000 });
    const [application] = await sql("select id from applications where job_id = $1", [role.id]);
    await mine.getByRole("button", { name: "Notifications" }).click();
    const asked = mine.getByRole("menuitem", { name: /has a question about your application/ });
    check("B: the candidate's bell says there's a question", await shows(asked));
    await asked.click();
    await mine.waitForURL(`**/candidate/application/${application.id}`, { timeout: 20000 });
    check("B: the candidate sees the question", await shows(mine.getByText("Have you run Kubernetes in production?")));
    const seen = await main(mine).innerText();
    check("B: and no decision or reviewer's note", !/Hold|Waiting for the Kubernetes answer|Alex Chen: /.test(seen));
    await mine.getByLabel("Your answer").fill("Yes, two clusters at Northwind.");
    await mine.getByRole("button", { name: "Send answer" }).click();
    check("B: the answer is sent", await shows(mine.getByText("Your answer: Yes, two clusters at Northwind.")));
    await shot(mine, "candidate-material");
    await other.close();
  }

  /** Journey C: post a request, someone responds, talk, choose, close. */
  async function gigs(browser) {
    const a = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    const sophia = await a.newPage();
    const errors = [];
    sophia.on("pageerror", (error) => errors.push(error.message));
    await signIn(sophia, "sophia.martinez@example.com", "candidate");
    await sophia.waitForURL("**/candidate**", { timeout: 20000 });
    await sophia.goto(`${WEB}/candidate/gigs/new`);
    await sophia.getByLabel("Describe what you need").fill("I need a Python tutor twice a week, online, and my budget is $20 per hour.");
    await sophia.getByRole("button", { name: "Draft it for me" }).click();
    await sophia.getByText(/Check every field below/).waitFor({ timeout: 15000 });
    check("C: the draft has the budget said", (await sophia.getByLabel("Budget up to").inputValue()) === "20");
    const [none] = await sql("select count(*)::int as n from gigs");
    check("C: drafting posts nothing", none.n === 0);
    await shot(sophia, "gig-form");
    await sophia.getByRole("button", { name: "Publish request" }).click();
    await sophia.waitForURL(/\/candidate\/gigs\/[0-9a-f-]{36}$/, { timeout: 20000 });
    check("C: the request is listed", await shows(sophia.getByText("Listed", { exact: true })));
    const id = sophia.url().split("/").at(-1);

    const b = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    const rosa = await b.newPage();
    await rosa.goto(`${WEB}/gigs`);
    await rosa.getByText("Sophia M.").first().waitFor({ timeout: 15000 });
    const board = await main(rosa).innerText();
    check("C: the public board shows first name and initial only", board.includes("Sophia M.") && !board.includes("Martinez"));
    await shot(rosa, "gigs-board");
    await rosa.goto(`${WEB}/gigs/${id}`);
    await rosa.getByRole("link", { name: "Sign in to respond" }).click();
    await rosa.fill("#email", "rosa.navarro@example.com");
    await rosa.fill("#password", PASSWORD);
    await rosa.click('button[type="submit"]');
    await rosa.waitForURL(`**/gigs/${id}`, { timeout: 20000 });
    check("C: signing in comes back to the request", true);
    await rosa.getByLabel("Your message").fill("I teach Python to adults on weekday evenings.");
    await rosa.getByRole("button", { name: "Respond", exact: true }).click();
    await rosa.getByRole("link", { name: "Open the conversation" }).click({ timeout: 15000 });
    await rosa.waitForURL("**/candidate/gig-responses**");

    await sophia.reload();
    check("C: Sophia sees Rosa's response", await shows(sophia.getByText("Rosa N.")));
    check("C: with no email or phone", !(await main(sophia).innerText()).includes("@"));
    await sophia.getByRole("button", { name: "Open conversation" }).click();
    await sophia.getByLabel("Message Rosa N.").fill("Could you start next Tuesday?");
    await sophia.getByRole("button", { name: "Send", exact: true }).click();
    check("C: Rosa gets the message", await shows(rosa.getByText("Could you start next Tuesday?")) || (await rosa.reload(), await shows(rosa.getByText("Could you start next Tuesday?"))));
    await shot(sophia, "gig-manage");
    await sophia.getByRole("button", { name: "Choose" }).click();
    check("C: Rosa is chosen", await shows(sophia.getByText(/Chosen ·/)));
    await sophia.getByRole("button", { name: "Close request" }).click();
    await sophia.getByRole("button", { name: "I found someone" }).click();
    check("C: the request is closed", await shows(sophia.getByText("Closed", { exact: true })));
    const gone = await rosa.goto(`${WEB}/gigs/${id}`);
    check("C: and off the board", gone.status() === 404);
    await sophia.goto(`${WEB}/candidate/gigs/new`);
    await sophia.getByLabel("Title").fill("Maths tutor");
    await sophia.getByRole("textbox", { name: "What you need", exact: true }).fill("Looking for a maths tutor for my 10-year-old son on weekday evenings.");
    await sophia.getByRole("button", { name: "Publish request" }).click();
    check("C: a request involving a child is refused, with why", await shows(sophia.getByText(/safeguarding/)));
    check("C: no page errors", errors.length === 0, errors.join(" | "));
    await a.close();
    await b.close();
  }

  /** Journey D (with `sam`): the owner keeps a note, moves an applicant along, and only sees shared numbers. */
  async function simpleHireSteps(browser) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await signIn(page, "sam@samscafe.example");
    await page.waitForURL("**/hire", { timeout: 20000 });
    await page.goto(`${WEB}/hire/applicants`);
    const row = page.getByRole("listitem").filter({ hasText: "Maria Lopez" }).first();
    await row.getByRole("button", { name: "Notes" }).click();
    await row.getByLabel("Note about Maria Lopez").fill("Can start on Monday.");
    await row.getByRole("button", { name: "Save note" }).click();
    check("D: the note is kept", await shows(row.getByText("Can start on Monday.", { exact: true })));
    await row.getByLabel("Where things are").selectOption("interview");
    await page.waitForTimeout(1500);
    const [moved] = await sql("select a.stage from applications a join candidates c on c.id = a.candidate_id where c.first_name = 'Maria' and c.last_name = 'Lopez'");
    check("D: the applicant is moved along", moved.stage === "interview", moved.stage);
    check("D: no recruiting jargon", !/stage|pipeline|screening|SLA/i.test(await main(page).innerText()));
    await shot(page, "hire-applicant-steps");
    await context.close();
  }

  /** Journey E: what must be refused, tried over the API with real tokens. */
  async function accessControl() {
    const role = await job();
    const [alex, sam, sophia, rosa] = await Promise.all(["alex.chen@encord.example", "sam@samscafe.example", "sophia.martinez@example.com", "rosa.navarro@example.com"].map((email) => token(email)));
    const [own] = await sql("select a.id, a.candidate_id from applications a join candidates c on c.id = a.candidate_id join jobs j on j.id = a.job_id join companies k on k.id = j.company_id where c.email = 'sophia.martinez@example.com' and k.slug = 'encord' limit 1");
    // Someone who has only ever applied to Encord: Sophia may have applied to Sam's Cafe too, in which case Sam may see her.
    const [stranger] = await sql("select a.candidate_id from applications a join jobs j on j.id = a.job_id join companies k on k.id = j.company_id group by 1 having bool_and(k.slug = 'encord') limit 1");
    const docx = readFileSync(resume).toString("base64");
    const library = await api(sophia, "POST", "/candidate/resumes", { resume: { file_name: "mine.docx", content_type: "", data: docx } });
    const id = library.json.id;
    const tries = [
      ["no token", null, "GET", "/candidate/resumes", undefined, 401],
      ["a forged token", "abc.def.ghi", "GET", "/candidate/resumes", undefined, 401],
      ["another candidate's résumé", rosa, "GET", `/candidate/resumes/${id}/file`, undefined, 404],
      ["a recruiter opening a private résumé", alex, "GET", `/resumes/${id}`, undefined, 404],
      ["another candidate's résumé in the Copilot", rosa, "POST", "/candidate/copilot/analysis", { job_id: role.id, resume_id: id }, 404],
      ["another candidate's screening", rosa, "GET", `/candidate/applications/${own.id}/screening`, undefined, 404],
      ["another company's applicant", sam, "GET", `/applications/${own.id}/screening`, undefined, 404],
      ["another company's candidate", sam, "GET", `/candidates/${stranger.candidate_id}`, undefined, 404],
      ["another company's screening queue", sam, "GET", `/jobs/${role.id}/screening`, undefined, 404],
      ["running another company's screening", sam, "POST", `/applications/${own.id}/screening/run`, {}, 404],
      ["revealing another company's applicant", sam, "POST", `/applications/${own.id}/screening/reveal`, {}, 404],
      ["a candidate using the recruiter API", sophia, "GET", "/candidates", undefined, 403],
      ["a recruiter using the candidate API", alex, "GET", "/candidate/gigs", undefined, 403],
      ["a candidate making a workspace", sophia, "POST", "/accounts/workspace", { company_name: "Sneaky Co", location: "X", mode: "full", role: "admin" }, [403, 409, 422]],
      ["a screening criterion about a person", alex, "POST", `/jobs/${role.id}/screening/criteria`, { criteria: [{ label: "Native English speaker" }], reason: "x" }, 422],
    ];
    for (const [what, bearer, method, where, body, expected] of tries) {
      const { status } = await api(bearer, method, where, body);
      check(`E: ${what} is refused`, [expected].flat().includes(status), `got ${status}`);
    }
    const seen = await api(sam, "GET", `/candidates/${own.candidate_id}`);
    check("E: one employer's applicant never shows another's application", !JSON.stringify(seen.json).includes(own.id));
    const [roleRow] = await sql("select role from users where email = 'sophia.martinez@example.com'");
    check("E: nobody's role changed", roleRow.role === "candidate");
    await api(sophia, "DELETE", `/candidate/resumes/${id}`);
  }

  /** Every new page at phone and desktop width, checked by axe for serious accessibility problems. */
  async function accessibility(browser) {
    const role = await job();
    const pages = [
      [null, ["/jobs", `/jobs/${role.id}`, "/gigs", "/start", "/login?as=recruiter", "/onboarding/recruiter", "/signup/business"]],
      ["sophia.martinez@example.com", [`/jobs/${role.id}`, "/candidate/resumes", "/candidate/saved", "/candidate/tracker", "/candidate/projects", "/candidate/drafts", "/candidate/privacy", "/candidate/gigs", "/candidate/gigs/new", "/candidate/gig-responses"]],
      ["alex.chen@encord.example", [`/recruiter/screening?job=${role.id}`]],
      ["sam@samscafe.example", ["/hire/applicants"]],
    ];
    for (const [email, paths] of pages) {
      const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
      const page = await context.newPage();
      if (email) {
        await signIn(page, email, email.startsWith("sophia") ? "candidate" : null);
        await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 });
      }
      for (const where of paths) {
        await page.setViewportSize({ width: 1360, height: 900 });
        await page.goto(`${WEB}${where}`);
        await page.waitForLoadState("networkidle").catch(() => {});
        await page.waitForTimeout(700);
        await page.evaluate(AXE);
        const found = await page.evaluate(async () => {
          const result = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] });
          return result.violations.filter((item) => ["serious", "critical"].includes(item.impact)).map((item) => `${item.id}: ${item.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(" ; ")}`);
        });
        check(`a11y: ${email ? email.split("@")[0] : "public"} ${where.split("?")[0].replace(role.id, "{job}")}`, found.length === 0, found.join(" | "));
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(250);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        check(`phone: ${where.split("?")[0].replace(role.id, "{job}")} fits`, overflow <= 1, `overflow ${overflow}px`);
      }
      await context.close();
    }
  }

  return { careerCopilot, screening, gigs, simpleHireSteps, accessControl, accessibility };
}
