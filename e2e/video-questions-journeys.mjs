// Small Business video applications to the employer's own questions, end to end on the e2e stack (journeys.mjs runs
// these). Two passes:
//
//   videoQuestionsDesktop  1280 px. Sam posts a job from Simple Hire with application questions: one from the
//                          library, one of his own, one the safeguards refuse until he takes it out; he reorders,
//                          makes one optional and previews what applicants see. A guest applies without an account,
//                          all on one page: first and last name, email and phone; each question recorded live with
//                          Chrome's test camera and shown back in place (what they said, what was read, a detail the
//                          stand-in made up dropped), one recorded again, their own clarification labelled as theirs;
//                          the optional self-identification; the terms; Submit. Sam reads the answers without
//                          watching anything, and never sees the self-identification.
//   videoQuestionsPhone    390 px, by touch, signed in. Sophia applies on the same single page, records one answer on
//                          camera, asks for an adjustment (voice only) and records the next by voice, and submits.
//                          Sam shortlists and asks; she agrees; Sam then plays an answer from the passage's moment.
//                          Another company and a missing guest token are refused. Accessibility and overflow are
//                          checked on the way.
//
// Every AI answer comes from the stand-in (fake-ai.mjs), so every check's name says "stand-in AI". The camera and
// microphone are Chrome's test devices: nobody is recorded, and every person and company is made up.
import { createRequire } from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf-8");
const API = process.env.E2E_API_URL ?? "http://localhost:8300/api/v1";
const AI = process.env.E2E_AI_URL ?? "http://127.0.0.1:8500";

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const SAM = "sam@samscafe.example";
const SOPHIA = "sophia.martinez@example.com";
const ALEX = "alex.chen@encord.example"; // another company

const Q_LIBRARY = "What experience do you have that would help you in this job?";
const Q_OWN = "Which days and times can you work at the grill?";
const Q_OPTIONAL = "Tell us about a time you handled a busy shift.";
const SAID_1 = "I worked at Rosie's Diner for two years as a line cook. I handled the grill on busy weekend shifts.";
const SAID_2 = "I can work weekends and most evenings after five.";
const READ_1 = {
  addresses: "yes",
  answer: "Two years as a line cook at Rosie's Diner",
  quote: "I worked at Rosie's Diner for two years as a line cook",
  missing: [],
  facts: [
    { kind: "experience", value: "Two years as a line cook", quote: "I worked at Rosie's Diner for two years as a line cook" },
    // Never said: the stand-in makes it up, and it must be dropped.
    { kind: "qualification", value: "Food hygiene certificate", quote: "I have a food hygiene certificate" },
  ],
};
const READ_2 = {
  addresses: "partly",
  answer: "Weekends and most evenings after five",
  quote: "I can work weekends and most evenings after five",
  missing: ["Doesn't say which weekday evenings"],
  facts: [{ kind: "availability", value: "Weekends", quote: "I can work weekends" }],
};
const CLARIFIED = "Weekends, and I have cash handling experience from the diner.";

// Plain text: the stand-in times each word (fake-ai.mjs). Recordings are read in the order they're made: `firsts`
// recordings of question 1 (the guest records it twice), then question 2.
const rulesFor = (firsts) => [
  { kind: "transcription", times: firsts, transcript: SAID_1 },
  { kind: "transcription", transcript: SAID_2 },
  { kind: "text", match: Q_LIBRARY, json: READ_1 },
  { kind: "text", match: Q_OWN, json: READ_2 },
];

export function videoQuestionJourneys({ WEB, AUTH, PASSWORD, SHOTS, check, shows, sql, signIn }) {
  const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  async function rules(list) {
    await fetch(`${AI}/__reset`, { method: "POST" });
    const answer = await post(`${AI}/__rules`, { rules: list });
    if (!answer.ok) throw new Error(`The stand-in refused the rules: ${await answer.text()}`);
  }
  async function token(email) {
    const response = await fetch(`${AUTH}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: "e2e-publishable-key" },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    return (await response.json()).access_token;
  }
  async function api(bearer, method, where, body, headers = {}) {
    const response = await fetch(`${API}${where}`, {
      method,
      headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  }
  const launch = () =>
    chromium.launch({
      channel: process.env.E2E_BROWSER ?? "chrome",
      headless: true,
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--disable-gpu"],
    });
  async function withBrowser(name, run) {
    const browser = await launch();
    try {
      return await run(browser);
    } catch (error) {
      let number = 0;
      for (const context of browser.contexts()) {
        for (const page of context.pages()) {
          console.error(`Page at failure: ${page.url()}`);
          await page.screenshot({ path: path.join(SHOTS, `${name}-failure-${++number}.png`), fullPage: true }).catch(() => {});
        }
      }
      throw error;
    } finally {
      await browser.close();
    }
  }
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  async function axe(page) {
    await page.evaluate(AXE);
    return page.evaluate(async () => {
      const result = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] });
      return result.violations.filter((item) => ["serious", "critical"].includes(item.impact)).map((item) => `${item.id}: ${item.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(" ; ")}`);
    });
  }

  /** One question's card on the application page. */
  const cardOf = (page, prompt) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: prompt, exact: true }) });

  /**
   * Record one answer in its card with the test camera (or microphone): the recorder opens itself when the applicant
   * chooses to record, then about three seconds, then use it.
   */
  async function record(card) {
    await card.getByRole("button", { name: "Start recording" }).click({ timeout: 20000 });
    await card.getByRole("button", { name: "Stop" }).waitFor({ timeout: 15000 }); // after the 3-2-1
    await card.page().waitForTimeout(2800);
    await card.getByRole("button", { name: "Stop" }).click();
    await card.getByRole("button", { name: "Use this answer" }).click();
  }

  async function answersOf(jobId) {
    return sql(
      "select d.method, d.details, d.status, c.email from application_drafts d join candidates c on c.id = d.candidate_id where d.job_id = $1",
      [jobId],
    );
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Pass 1: Sam posts with questions; a guest applies; Sam reads
  // ------------------------------------------------------------------------------------------------------------------

  async function videoQuestionsDesktop() {
    const say = (name, ok, detail = "") => check(`video questions, desktop (stand-in AI): ${name}`, ok, detail);
    const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `video-questions-desktop-${name}.png`), fullPage: true });
    await rules(rulesFor(2));
    const title = `Line Cook ${Date.now().toString(36).slice(-4)}`;
    await withBrowser("video-questions-desktop", async (browser) => {
      // Sam: a job described in words, with its questions.
      const owner = await browser.newContext({ viewport: DESKTOP });
      const hire = await owner.newPage();
      const errors = [];
      hire.on("pageerror", (error) => errors.push(error.message));
      await signIn(hire, SAM, "business");
      await hire.waitForURL("**/hire", { timeout: 30000 });
      await hire.fill("#hire-start", `Post a ${title.toLowerCase()} job paying $18 an hour for weekend shifts.`);
      await hire.keyboard.press("Enter");
      await hire.getByText("Ready to post", { exact: true }).first().waitFor({ timeout: 30000 });
      const card = hire.locator("main");
      say("the job draft has an Application questions section", await shows(hire.getByRole("heading", { name: "Application questions" })));
      say("it recommends three to five", await shows(hire.getByText(/Add 3 to 5 questions/)));
      await hire.getByRole("button", { name: "Edit" }).first().click();
      await hire.locator('input[id$="-title"]').first().fill(title);
      await hire.locator('input[id$="-needs"]').first().fill("Grill, Cash handling");

      await hire.getByLabel("From the library").selectOption({ label: Q_LIBRARY });
      say("a library question is added", (await hire.getByLabel("Question 1", { exact: true }).inputValue()) === Q_LIBRARY);
      await hire.getByLabel("Your own question").fill("How old are you?");
      await hire.getByRole("button", { name: "Add", exact: true }).click();
      say("a question the safeguards refuse is flagged as it is added", await shows(hire.getByText(/Questions about age aren't allowed/)));
      await hire.getByRole("button", { name: "Post Job" }).first().click();
      say("and posting with it is refused, with nothing posted", (await shows(hire.getByRole("alert").filter({ hasText: /age/ }))) && (await sql("select id from jobs where title = $1", [title])).length === 0);
      await hire.getByRole("button", { name: "Remove question 2" }).click();
      await hire.getByLabel("Your own question").fill(Q_OPTIONAL);
      await hire.getByRole("button", { name: "Add", exact: true }).click();
      await hire.getByLabel("Your own question").fill(Q_OWN);
      await hire.getByRole("button", { name: "Add", exact: true }).click();
      await hire.getByRole("button", { name: "Move question 3 up" }).click();
      say("questions can be reordered", (await hire.getByLabel("Question 2", { exact: true }).inputValue()) === Q_OWN);
      await hire.getByRole("checkbox", { name: "Required" }).nth(2).uncheck();
      await hire.getByRole("button", { name: "Ask Bobby to suggest questions" }).click();
      say("Bobby suggests questions that passed the safeguards", await shows(hire.getByRole("list", { name: "Bobby's suggestions" })));
      await hire.getByRole("button", { name: "Preview what applicants see" }).click();
      const preview = hire.getByRole("dialog", { name: "What applicants see" });
      say("the preview shows each question as applicants will", (await shows(preview.getByText("Question 3 of 3 · optional"))) && (await shows(preview.getByText(Q_OWN))));
      await preview.getByRole("button", { name: "Close", exact: true }).last().click();
      await shot(hire, "00-draft-with-questions");
      await hire.getByRole("button", { name: "Post Job" }).first().click();
      await hire.getByRole("button", { name: "Posting…" }).first().waitFor({ state: "detached", timeout: 30000 });
      const [job] = await sql("select id from jobs where title = $1", [title]);
      const [saved] = job ? await sql("select version, questions, requirements from job_application_question_sets where job_id = $1", [job.id]) : [];
      say("the job is posted with version 1 of its questions", saved?.version === 1 && saved.questions.length === 3, JSON.stringify(saved));
      say("in the order Sam chose, the last optional", saved?.questions.map((item) => item.prompt).join("|") === [Q_LIBRARY, Q_OWN, Q_OPTIONAL].join("|") && saved.questions[2].required === false);
      say("with the job's requirements", JSON.stringify(saved?.requirements) === JSON.stringify(["Grill", "Cash handling"]));
      if (!job) throw new Error("The job wasn't posted.");

      // A guest, from the job board.
      const visitor = await browser.newContext({ viewport: DESKTOP });
      const page = await visitor.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${WEB}/jobs/${job.id}/apply`);
      const form = page.locator("main");
      const card1 = cardOf(page, Q_LIBRARY);
      const card2 = cardOf(page, Q_OWN);
      await card1.waitFor({ timeout: 30000 });
      say("the guest sees the questions before anything is recorded", (await shows(page.getByText(`Sam's Cafe asks 3 questions`))) && (await shows(card2)));
      say(
        "name, email, phone, the video answers, self-identification and the terms are all on one page",
        (await shows(page.getByLabel("First name"))) && (await shows(page.getByLabel("Last name"))) && (await shows(page.getByLabel("Email"))) &&
          (await shows(page.getByLabel("Phone number"))) && (await shows(page.getByRole("heading", { name: "Your video answers" }))) &&
          (await shows(page.getByLabel("Gender"))) && (await shows(page.getByLabel("Veteran status"))) && (await shows(page.getByLabel("Race or ethnicity"))) &&
          (await shows(page.getByRole("heading", { name: "Terms and conditions" }))) && (await shows(page.getByRole("button", { name: "Submit application" }))),
      );
      say("and no résumé, LinkedIn or written-experience box", (await form.count()) === 1 && (await form.locator('input[type="file"], textarea').count()) === 0 && (await form.getByText(/LinkedIn|résumé|resume/i).count()) === 0);
      await page.getByRole("button", { name: "Submit application" }).click();
      say(
        "submitting an empty page says what's missing, field by field",
        (await shows(page.getByText("Enter your first name."))) && (await shows(page.getByText("Enter your last name."))) && (await shows(page.getByText("Enter your phone number."))) &&
          (await shows(page.getByText("Record your answers to the questions."))) && (await shows(page.getByText("Tick this box to submit your application."))),
      );
      await card1.getByRole("button", { name: "Record your answer" }).click();
      say("recording needs the details and both agreements first", (await shows(card1.getByText("Fill in your details and tick the boxes above first."))) && (await shows(page.getByText("Tick this box to record your answers."))));
      await page.getByLabel("First name").fill("Jordan");
      await page.getByLabel("Last name").fill("Rivera");
      await page.getByLabel("Email").fill(`jordan.${Date.now().toString(36)}@example.net`);
      await page.getByLabel("Phone number").fill("+1 512 555 0142");
      await page.getByLabel(/I agree that Hirvello turns my answers into text/).check();
      await page.getByLabel(/I agree to be recorded/).check();
      const address = page.url();
      await card1.getByRole("button", { name: "Record your answer" }).click();
      say("each question has its limit", await shows(card1.getByText("Up to 60 seconds")));
      await record(card1);
      await card1.getByText("Two years as a line cook at Rosie's Diner").waitFor({ timeout: 30000 });
      say("right after recording, the answer is shown back in its own card", (await shows(card1.getByText(SAID_1, { exact: true }))) && (await shows(card1.getByRole("button", { name: /Watch your answer/ }))));
      say("with what was read from it, to correct, record again or delete", (await shows(card1.getByRole("button", { name: "Correct or add to how it reads" }))) && (await shows(card1.getByRole("button", { name: "Record it again" }))) && (await shows(card1.getByRole("button", { name: "Delete this answer" }))));
      say("a detail the stand-in made up is dropped", (await page.getByText("Food hygiene certificate").count()) === 0);
      say("everything stays on the same page", page.url() === address && !page.url().includes("token"));
      say("the guest's name and email are saved as given", (await page.getByLabel("Email").isDisabled()) && (await page.getByLabel("First name").inputValue()) === "Jordan");

      // Record it again: as often as they like, and "keep my earlier answer" changes nothing.
      const firstTake = (await answersOf(job.id)).find((row) => row.email.startsWith("jordan."))?.details.answers.q1.media.video;
      await card1.getByRole("button", { name: "Record it again" }).click();
      await card1.getByRole("button", { name: "Keep my earlier answer" }).click({ timeout: 20000 });
      say("keeping the earlier answer shows it back unchanged", await shows(card1.getByText(SAID_1, { exact: true })));
      await card1.getByRole("button", { name: "Record it again" }).click();
      await record(card1);
      await card1.getByText("Two years as a line cook at Rosie's Diner").waitFor({ timeout: 30000 });
      const secondTake = (await answersOf(job.id)).find((row) => row.email.startsWith("jordan."))?.details.answers.q1.media.video;
      say("recording again replaces the answer with the new take", Boolean(firstTake) && Boolean(secondTake) && firstTake !== secondTake, `${firstTake} → ${secondTake}`);

      await card2.getByRole("button", { name: "Record your answer" }).click();
      await record(card2);
      await card2.getByText("Weekends and most evenings after five", { exact: true }).waitFor({ timeout: 30000 });
      say("the next answer is shown back in its card, word for word", await shows(card2.getByText(SAID_2, { exact: true })));
      await card2.getByRole("button", { name: "Correct or add to how it reads" }).click();
      await card2.getByLabel("Your answer, in your own words").fill(CLARIFIED);
      await card2.getByRole("button", { name: "Keep this wording" }).click();
      say("their added detail is labelled as their clarification, not a quote", await shows(card2.getByRole("heading", { name: "Your clarification" })));
      say("what they said stays as they said it", await shows(card2.getByText(SAID_2, { exact: true })));
      say("the optional question can stay unanswered", await shows(cardOf(page, Q_OPTIONAL).getByText("Optional: you can leave this one.")));

      await page.getByLabel("Gender").selectOption("non_binary");
      await page.getByLabel("Veteran status").selectOption("not_protected_veteran");
      await shot(page, "01-guest-single-page");
      await page.getByRole("button", { name: "Submit application" }).click();
      say("the terms must be agreed to", await shows(page.getByText("Tick this box to submit your application.")));
      await page.getByLabel(/I agree to the Terms and Conditions/).check();
      await page.getByRole("button", { name: "Submit application" }).click();
      say("the application is sent", await shows(page.getByRole("heading", { name: "Application sent" })));
      const [draft] = (await answersOf(job.id)).filter((row) => row.email.startsWith("jordan."));
      say("as a submitted video application to the employer's questions", draft?.status === "submitted" && draft.details.mode === "questions");
      const [application] = await sql("select a.id from applications a join candidates c on c.id = a.candidate_id where a.job_id = $1 and c.email like 'jordan.%'", [job.id]);
      const [identity] = await sql(
        "select d.gender, d.veteran_status, d.race_ethnicity from candidate_demographics d join candidates c on c.id = d.candidate_id where c.email = $1",
        [draft?.email],
      );
      say("the self-identification is kept with the candidate's own answers, the skipped one empty", identity?.gender === "non_binary" && identity.veteran_status === "not_protected_veteran" && identity.race_ethnicity === null, JSON.stringify(identity));
      const [frozen] = application ? await sql("select snapshot::text as text from application_submissions where application_id = $1", [application.id]) : [];
      say("and is not in what the employer receives", Boolean(frozen) && !/non_binary|veteran|gender/i.test(frozen.text));
      say("the terms they agreed to are recorded with it", Boolean(frozen) && JSON.parse(frozen.text).consent.terms_version === "2026-10");

      // Sam reads it without watching anything.
      await hire.goto(`${WEB}/hire/applicants?job=${job.id}`);
      const row = hire.getByRole("listitem").filter({ hasText: "Jordan Rivera" }).first();
      await row.getByRole("button", { name: "Their answers" }).click();
      say("Sam sees each answer with a status in words", (await shows(row.getByText("Evidence provided"))) && (await shows(row.getByText("Requires clarification"))));
      say("the passage and when it was said", await shows(row.getByText(/at 0:00/)));
      say("the candidate's added detail is marked as their clarification", await shows(row.getByText("Candidate-provided clarification")));
      say("and nothing claims it was checked", await shows(row.getByText(/None of it has been checked/)));
      say("Sam never sees the self-identification", (await row.getByText(/veteran|non-binary|gender|ethnicity/i).count()) === 0);
      say("the recordings stay closed until he shortlists and asks", (await shows(row.getByText(/Shortlist this applicant/))) && (await shows(row.getByRole("button", { name: "Shortlist" }))) && (await row.locator("video").count()) === 0);
      await shot(hire, "02-sam-reads-answers");
      say("no page errors", errors.length === 0, errors.join(" | "));
      say("the application exists once", Boolean(application));
      await owner.close();
      await visitor.close();
    });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Pass 2: phone, signed in, an adjustment, the recording gate
  // ------------------------------------------------------------------------------------------------------------------

  async function videoQuestionsPhone() {
    const say = (name, ok, detail = "") => check(`video questions, phone (stand-in AI): ${name}`, ok, detail);
    const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `video-questions-phone-${name}.png`), fullPage: true });
    await rules(rulesFor(1));
    const sam = await token(SAM);
    const title = `Grill Cook ${Date.now().toString(36).slice(-4)}`;
    const created = await api(sam, "POST", "/jobs", { title, status: "open", location: "Portland, OR", description: "Grill work on weekends." });
    if (created.status !== 201) throw new Error(`job: ${created.status} ${JSON.stringify(created.json)}`);
    const jobId = created.json.id;
    const saved = await api(sam, "PUT", `/jobs/${jobId}/application-questions`, { questions: [{ prompt: Q_LIBRARY, source: "library" }, { prompt: Q_OWN }], requirements: ["Grill"] });
    say("the job's questions are saved through the API", saved.status === 200 && saved.json.version === 1, JSON.stringify(saved.json));

    await withBrowser("video-questions-phone", async (browser) => {
      const context = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await signIn(page, SOPHIA, "candidate");
      await page.waitForURL(/\/candidate/, { timeout: 30000 });
      await page.goto(`${WEB}/jobs/${jobId}/apply`);
      const card1 = cardOf(page, Q_LIBRARY);
      const card2 = cardOf(page, Q_OWN);
      await card1.getByRole("button", { name: "Record your answer" }).waitFor({ timeout: 30000 });
      say("signed in, the name and email are the account's", (await page.getByLabel("Email").isDisabled()) && (await page.getByLabel("Email").inputValue()) === SOPHIA && (await page.getByLabel("First name").inputValue()) === "Sophia");
      say("the application page fits a phone", (await overflow(page)) <= 1);
      const first = await axe(page);
      say("the application page has no serious accessibility problems", first.length === 0, first.join(" | "));
      await page.getByLabel("Phone number").fill("+1 503 555 0199");
      await page.getByLabel(/I agree that Hirvello turns my answers into text/).check();
      await page.getByLabel(/I agree to be recorded/).check();
      await card1.getByRole("button", { name: "Record your answer" }).click();
      await record(card1);
      await card1.getByText("Two years as a line cook at Rosie's Diner").waitFor({ timeout: 30000 });

      // An adjustment: the next answer by voice only.
      await page.getByRole("button", { name: "Need an adjustment?" }).click();
      const dialog = page.getByRole("dialog", { name: "Ask for an adjustment" });
      await dialog.getByLabel("Answer by voice, without the camera").check();
      await dialog.getByLabel(/Anything you'd like the employer to know/).fill("My camera doesn't work well.");
      await dialog.getByRole("button", { name: "Save" }).click();
      say("the adjustment is shown, and the employer will see it", await shows(page.getByText(/Adjustment: Answer by voice, without the camera/)));
      await card2.getByRole("button", { name: "Record your answer" }).click();
      await record(card2);
      await card2.getByText("Weekends and most evenings after five", { exact: true }).waitFor({ timeout: 30000 });
      say("with both answers shown back, the page still fits a phone", (await overflow(page)) <= 1);
      const review = await axe(page);
      say("and has no serious accessibility problems", review.length === 0, review.join(" | "));
      await page.getByLabel("Race or ethnicity").selectOption("prefer_not_to_say");
      await shot(page, "00-single-page");
      await page.getByLabel(/I agree to the Terms and Conditions/).check();
      await page.getByRole("button", { name: "Submit application" }).click();
      say("the application is sent", await shows(page.getByRole("heading", { name: "Application sent" })));
      const [draft] = (await answersOf(jobId)).filter((row) => row.email === SOPHIA);
      const [application] = await sql("select a.id from applications a join candidates c on c.id = a.candidate_id where a.job_id = $1 and c.email = $2", [jobId, SOPHIA]);
      const [sent] = application ? await sql("select snapshot from application_submissions where application_id = $1", [application.id]) : [];
      const kept = sent?.snapshot.answers ?? {};
      say("after asking for voice only, every answer goes as sound only, the one first recorded on camera too", draft?.method === "voice" && Boolean(draft.details.answers.q1.media.video) && kept.q1?.media.video === null && Boolean(kept.q1?.media.audio) && kept.q2?.media.video === null && Boolean(kept.q2?.media.audio));
      const [declined] = await sql("select d.race_ethnicity from candidate_demographics d join candidates c on c.id = d.candidate_id where c.email = $1", [SOPHIA]);
      say("\"I don't wish to answer\" is kept as her answer", declined?.race_ethnicity === "prefer_not_to_say");
      say("and the picture isn't kept", (await sql("select status, deleted_reason from application_media where id = $1", [draft.details.answers.q1.media.video]))[0]?.deleted_reason === "not_submitted");
      await page.getByRole("link", { name: "View your application" }).click();
      say("her portal shows what she sent, question by question", await shows(page.getByText("Your answers to the employer's 2 questions")));

      // The gate: shortlist, ask, agree; then the answer plays from the passage.
      const alex = await token(ALEX);
      const sophia = await token(SOPHIA);
      const view = await api(sam, "GET", `/applications/${application.id}/video-answers`);
      const mediaId = view.json?.questions?.[0]?.media_id;
      say("another company can't read the answers", (await api(alex, "GET", `/applications/${application.id}/video-answers`)).status === 404);
      say("or reach a recording", (await api(alex, "GET", `/applications/${application.id}/recording?media=${mediaId}`)).status === 404);
      say("before the candidate agrees, no recording opens", (await api(sam, "GET", `/applications/${application.id}/recording?media=${mediaId}`)).status === 403);
      say("a guest route without its token finds nothing", (await api(null, "GET", `/careers/video-applications/${draft ? (await sql("select id from application_drafts where application_id = $1", [application.id]))[0].id : "x"}`)).status === 404);
      await api(sam, "POST", `/applications/${application.id}/shortlist`);
      await api(sam, "POST", `/applications/${application.id}/recording/request`, { reason: "To hear the grill example" });
      const asked = await api(sophia, "GET", `/candidate/applications/${application.id}/submission`);
      const request = asked.json?.access?.[0];
      const decided = await api(sophia, "POST", `/candidate/recording-requests/${request?.id}/decision`, { approve: true, sharing_consent: true });
      say("Sophia agrees to share", decided.status === 200, JSON.stringify(decided.json));

      const owner = await browser.newContext({ viewport: DESKTOP });
      const hire = await owner.newPage();
      await signIn(hire, SAM, "business");
      await hire.waitForURL("**/hire", { timeout: 30000 });
      await hire.goto(`${WEB}/hire/applicants?job=${jobId}`);
      const row = hire.getByRole("listitem").filter({ hasText: "Sophia Martinez" }).first();
      await row.getByRole("button", { name: "Their answers" }).click();
      say("Sam sees the adjustment she asked for", await shows(row.getByText(/Adjustment asked for: Answer by voice/)));
      await row.getByRole("button", { name: /at 0:00/ }).first().click();
      await row.getByRole("button", { name: "Watch this answer" }).first().click(); // the player's own words; sound only here
      say("once she agreed, Sam can play her answer, as sound only", (await shows(row.locator("audio"))) && (await row.locator("video").count()) === 0);
      await shot(hire, "01-sam-watches");
      say("no page errors", errors.length === 0, errors.join(" | "));
      await owner.close();
      await context.close();
    });
  }

  return { videoQuestionsDesktop, videoQuestionsPhone };
}
