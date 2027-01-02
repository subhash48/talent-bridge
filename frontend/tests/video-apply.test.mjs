// Applying on video to an employer's questions, and editing those questions: the checks on the applicant's details,
// the self-identification that is sent, what an answer's state says, where a guest's token is kept, the employer editor's checks, and what the services
// send (lib/video-apply.ts, lib/application-questions.ts, services/video-applications.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { addQuestion, countAdvice, fromDraft, localIssues, move, refusalLines, toDraft } from "../lib/application-questions.ts";
import {
  answerState,
  detailsProblems,
  ETHNICITY_OPTIONS,
  EVIDENCE_LABELS,
  forgetToken,
  GENDER_OPTIONS,
  keepToken,
  phoneProblem,
  progressLabel,
  readyMedia,
  savedToken,
  secondsLeft,
  seekFor,
  selfIdentificationOf,
  stillReading,
  VETERAN_OPTIONS,
} from "../lib/video-apply.ts";
import { saveJobQuestions, questionRecordingPath } from "../services/application-questions.ts";
import { answerRecording, readVideoDraft, sendAnswerPart, startAsGuest, submitVideoDraft, videoState } from "../services/video-applications.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const media = (kind, status = "ready") => ({ id: `${kind}-1`, kind, status, contentType: `${kind}/webm`, partBytes: 2097152 });
const answer = (extra = {}) => ({
  id: "q1", prompt: "Tell us about your experience.", required: true, position: 0, media: [], durationMs: null, processing: "idle",
  processingCode: null, processingMessage: null, transcript: null, extracted: null, edited: null, written: null, answered: false, ...extra,
});
const draft = (questions, extra = {}) => ({ id: "d1", method: "video", questions, revision: 3, ...extra });

test("a guest's first name, last name, email and phone are each checked; signed in, only the phone", () => {
  const filled = { firstName: "Jordan", lastName: "Rivera", email: "jordan@example.net", phone: "+1 512 555 0142" };
  assert.deepEqual(detailsProblems(filled, false), {});
  assert.deepEqual(detailsProblems({ firstName: " ", lastName: "", email: "jordan@", phone: "" }, false), {
    firstName: "Enter your first name.",
    lastName: "Enter your last name.",
    email: "Enter your email address.",
    phone: "Enter your phone number.",
  });
  assert.deepEqual(detailsProblems({ firstName: "", lastName: "", email: "", phone: "+1 512 555 0142" }, true), {});
  const questions = [answer({ answered: true }), answer({ id: "q2", required: false }), answer({ id: "q3" })];
  assert.equal(progressLabel(draft(questions)), "1 of 3 answered");
});

test("self-identification sends only what was chosen, and every question can be declined", () => {
  assert.equal(selfIdentificationOf({ gender: "", veteranStatus: "", raceEthnicity: "" }), null);
  assert.deepEqual(selfIdentificationOf({ gender: "non_binary", veteranStatus: "", raceEthnicity: "prefer_not_to_say" }), {
    gender: "non_binary",
    raceEthnicity: "prefer_not_to_say",
  });
  assert.equal(selfIdentificationOf({ gender: "robot", veteranStatus: "", raceEthnicity: "" }), null, "only known values");
  for (const options of [GENDER_OPTIONS, VETERAN_OPTIONS, ETHNICITY_OPTIONS]) {
    assert.deepEqual(options.at(-1), ["prefer_not_to_say", "I don't wish to answer"]);
  }
});

test("an answer's state says whether it is uploading, being read, read, or needs a look", () => {
  assert.equal(answerState(answer(), "video"), "empty");
  assert.equal(answerState(answer({ media: [media("video", "uploading")] }), "video"), "uploading");
  assert.equal(answerState(answer({ answered: true, processing: "extracting" }), "video"), "reading");
  assert.equal(answerState(answer({ answered: true, processing: "needs_input", processingCode: "no_speech" }), "video"), "needs_attention");
  assert.equal(answerState(answer({ answered: true, processing: "ready", transcript: { text: "Hi" } }), "video"), "read");
  assert.equal(answerState(answer({ written: "I worked at a diner." }), "text"), "written");
  assert.equal(stillReading(draft([answer({ processing: "transcribing" })])), true);
  assert.equal(stillReading(draft([answer({ processing: "ready" })])), false);
});

test("the recording to play is the picture when there is one, and only a finished one", () => {
  assert.equal(readyMedia(answer({ media: [media("audio"), media("video")] }))?.kind, "video");
  assert.equal(readyMedia(answer({ media: [media("audio"), media("video", "uploading")] }))?.kind, "audio");
  assert.equal(readyMedia(answer({ media: [media("audio")] }), "video"), null);
});

test("the timer and seeking never go below zero", () => {
  assert.equal(secondsLeft(0, 60), 60);
  assert.equal(secondsLeft(59_100, 60), 1);
  assert.equal(secondsLeft(75_000, 60), 0);
  assert.deepEqual(seekFor({ startMs: 4200 }), { ms: 3200 });
  assert.deepEqual(seekFor({ startMs: 300 }), { ms: 0 });
  assert.equal(seekFor({ startMs: null }), null);
  assert.equal(seekFor(null), null);
});

test("statuses are words, never scores", () => {
  assert.deepEqual(Object.values(EVIDENCE_LABELS), ["Evidence provided", "Partial evidence", "Not mentioned", "Requires clarification"]);
});

test("a guest's token is kept for its job in this tab, and survives nothing it shouldn't", () => {
  const values = new Map();
  const store = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  assert.equal(savedToken(store, "job-1"), null);
  keepToken(store, "job-1", "d1", "secret-token");
  assert.deepEqual(savedToken(store, "job-1"), { draftId: "d1", token: "secret-token" });
  assert.equal(savedToken(store, "job-2"), null);
  values.set("hirvello:video-application:job-3", "{not json");
  assert.equal(savedToken(store, "job-3"), null);
  forgetToken(store, "job-1");
  assert.equal(savedToken(store, "job-1"), null);
  const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("denied"); } };
  assert.doesNotThrow(() => keepToken(broken, "job-1", "d1", "t"));
  assert.equal(savedToken(broken, "job-1"), null);
  assert.equal(savedToken(null, "job-1"), null);
});

test("a phone number is checked the way the API checks it", () => {
  assert.equal(phoneProblem("+1 (512) 555-0142"), null);
  assert.equal(phoneProblem(""), "Enter your phone number.");
  assert.equal(phoneProblem("call me"), "Use digits, spaces and dashes only.");
  assert.equal(phoneProblem("12345"), "Enter the full number, with the area code.");
});

test("the employer's editor moves, adds and checks questions", () => {
  const items = [{ prompt: "First question here?", required: true, source: "custom" }, { prompt: "Second question here?", required: true, source: "library" }];
  assert.deepEqual(move(items, 1, -1).map((item) => item.prompt), ["Second question here?", "First question here?"]);
  assert.deepEqual(move(items, 0, -1), items);
  assert.equal(addQuestion(items, { prompt: "  first QUESTION here ", required: true, source: "custom" }).length, 2, "the same question twice is one");
  assert.equal(addQuestion(items, { prompt: "  Third   question  ", required: false, source: "bobby" })[2].prompt, "Third question");
  assert.equal(localIssues("Why?")[0].code, "too_short");
  assert.equal(localIssues("x".repeat(301))[0].code, "too_long");
  assert.deepEqual(localIssues("Tell us about your experience."), []);
  assert.match(countAdvice(0, 3, 5, 10, 60), /Add 3 to 5 questions/);
  assert.match(countAdvice(4, 3, 5, 10, 60), /4 questions, up to 4 minutes/);
  assert.match(countAdvice(11, 3, 5, 10, 60), /Up to 10 questions/);
  const round = toDraft(fromDraft([{ id: "q1", prompt: "A question?", required: false, source: "library", library_key: "availability" }]));
  assert.deepEqual(round, [{ id: "q1", prompt: "A question?", required: false, source: "library", library_key: "availability" }]);
  assert.deepEqual(
    refusalLines([{ field: "questions.2.prompt", code: "age", message: "Questions about age aren't allowed." }, { field: "questions", code: "duplicate", message: "Two questions are the same." }, "junk"]),
    ["Question 3: Questions about age aren't allowed.", "Two questions are the same."],
  );
});

function capture(response = {}, status = 200) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(response), { status, headers: { "Content-Type": "application/json" } });
  };
  return calls;
}

test("a guest's calls carry their token and go to the careers routes; signed-in calls go to the portal's", async () => {
  let calls = capture({ draft: { id: "d1", job_id: "j1" }, token: "tok" });
  const started = await startAsGuest("j1", { firstName: "Jordan", lastName: "Rivera", email: "j@example.net", phone: "+1 512 555 0142", processingConsent: true, recordingConsent: true, availability: [] });
  assert.equal(started.token, "tok");
  assert.match(calls[0].url, /\/careers\/jobs\/j1\/video-application$/);
  assert.deepEqual(JSON.parse(calls[0].init.body), { first_name: "Jordan", last_name: "Rivera", email: "j@example.net", phone: "+1 512 555 0142", processing_consent: true, recording_consent: true, availability: [] });

  calls = capture({ id: "d1" });
  await readVideoDraft({ kind: "guest", token: "tok" }, "d1");
  assert.match(calls[0].url, /\/careers\/video-applications\/d1$/);
  assert.equal(new Headers(calls[0].init.headers).get("X-Application-Token"), "tok");

  calls = capture({ id: "m1" });
  await sendAnswerPart({ kind: "guest", token: "tok" }, "d1", "m1", 0, new Blob(["x"]));
  const sent = new Headers(calls[0].init.headers);
  assert.equal(sent.get("X-Application-Token"), "tok");
  assert.equal(sent.get("Content-Type"), "application/octet-stream");

  calls = capture({ status: "submitted" });
  await submitVideoDraft({ kind: "candidate" }, "d1", 7, { agreed: true, selfIdentification: { veteranStatus: "prefer_not_to_say" } });
  assert.match(calls[0].url, /\/candidate\/video-applications\/d1\/submit$/);
  assert.equal(new Headers(calls[0].init.headers).get("X-Application-Token"), null);
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    revision: 7,
    confirmed: true,
    terms_accepted: true,
    self_identification: { veteran_status: "prefer_not_to_say" },
  });
  calls = capture({ status: "submitted" });
  await submitVideoDraft({ kind: "guest", token: "tok" }, "d1", 8, { agreed: true, selfIdentification: null });
  assert.deepEqual(JSON.parse(calls[0].init.body), { revision: 8, confirmed: true, terms_accepted: true }, "nothing chosen, nothing sent");

  assert.deepEqual(answerRecording({ kind: "guest", token: "tok" }, "d1", "m1"), { path: "/careers/video-applications/d1/media/m1", headers: { "X-Application-Token": "tok" } });
  assert.equal(questionRecordingPath("a1", "m1"), "/applications/a1/recording?media=m1");
});

test("a job that doesn't take video applications reads as none, so the résumé form opens as before", async () => {
  capture({ error: { code: "job_not_found", message: "Not listed." } }, 404);
  assert.equal(await videoState("j1", false), null);
});

test("saving questions sends them in the API's words", async () => {
  const calls = capture({ job_id: "j1", version: 2, questions: [], requirements: [] });
  await saveJobQuestions("j1", [{ prompt: "A question here?", required: true, source: "library", libraryKey: "availability" }], ["Cash handling"]);
  assert.equal(calls[0].init.method, "PUT");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    questions: [{ prompt: "A question here?", required: true, source: "library", library_key: "availability" }],
    requirements: ["Cash handling"],
  });
});
