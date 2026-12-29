// Applying by describing your experience: which step a draft is at, what a change sends, and what the services
// keep exactly as the API sent it (lib/intake.ts, services/intake.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { changeFor, exampleTitle, gapNote, hasAnswer, listOf, methodLabel, profileChanges, provenance, readyRecording, stepOf } from "../lib/intake.ts";
import { ApiError } from "../services/api.ts";
import { LEAVING_BYTES, intakeState, saveDraft, sendPart, submitDraft } from "../services/intake.ts";
import { readRecording, refusalReason } from "../services/recordings.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const field = (value, extra = {}) => ({ value, source: "answer", edited: false, original: null, ...extra });
const statement = (extra = {}) => ({ id: "s1", origin: "extracted", include: true, quote: null, fields: {}, tools: { value: [], source: "answer", edited: false, original: null }, ownership: "unknown", gaps: [], corrected: [], ...extra });
const draft = (extra = {}) => ({
  id: "d1", status: "open", method: "text", revision: 1, answerText: null, transcript: null, statements: [], skills: [], question: null,
  processing: "idle", processingCode: null, processingMessage: null, media: [], canSubmit: false, missing: [], ...extra,
});
const LONG = "I rebuilt the checkout cache so that peak traffic stopped timing out for customers.";

test("a draft opens at the step it had reached, wherever it is opened", () => {
  assert.equal(stepOf(draft()), "answer");
  assert.equal(stepOf(draft({ answerText: LONG })), "answer", "typed but not read yet: still writing");
  assert.equal(stepOf(draft({ answerText: LONG, processing: "extracting" })), "reading");
  assert.equal(stepOf(draft({ method: "voice", processing: "transcribing" })), "reading");
  assert.equal(stepOf(draft({ answerText: LONG, processing: "ready", question: { id: "q1" } })), "question");
  assert.equal(stepOf(draft({ answerText: LONG, processing: "ready" })), "review");
  assert.equal(stepOf(draft({ status: "submitted" })), "done");
});

test("when nothing could be read, the person still gets to the details", () => {
  // No model could read the answer: they add their examples by hand.
  assert.equal(stepOf(draft({ answerText: LONG, processing: "needs_input", processingCode: "extraction_unavailable" })), "review");
  // The recording couldn't be turned into text: back to the answer, to type what was said.
  assert.equal(stepOf(draft({ method: "voice", processing: "needs_input", processingCode: "transcription_unavailable" })), "answer");
  // Our failure with an answer on record: the details, with a way to try again.
  assert.equal(stepOf(draft({ answerText: LONG, processing: "failed" })), "review");
  // Choosing to fill the details in themselves skips the answer.
  assert.equal(stepOf(draft(), true), "review");
});

test("examples brought from the career profile don't skip the answer until they are touched", () => {
  const fromProfile = statement({ origin: "profile" });
  assert.equal(stepOf(draft({ statements: [fromProfile] })), "answer");
  // Brought in left out, because it doesn't relate to this job: still nothing the candidate did.
  assert.equal(stepOf(draft({ statements: [{ ...fromProfile, include: false }] })), "answer");
  assert.equal(stepOf(draft({ statements: [{ ...fromProfile, include: false, touched: true }] })), "review");
  assert.equal(stepOf(draft({ statements: [{ ...fromProfile, touched: true }] })), "review");
  assert.equal(stepOf(draft({ statements: [statement({ origin: "candidate" })] })), "review");
});

test("an answer is a few sentences, typed or transcribed", () => {
  assert.equal(hasAnswer({ transcript: null, answerText: "Too short." }), false);
  assert.equal(hasAnswer({ transcript: null, answerText: LONG }), true);
  assert.equal(hasAnswer({ transcript: { text: "Short but said." }, answerText: null }), true);
});

test("the attached recording is the one that finished uploading", () => {
  const media = [{ id: "a", kind: "audio", status: "uploading" }, { id: "b", kind: "video", status: "ready" }, { id: "c", kind: "audio", status: "ready" }];
  assert.equal(readyRecording({ media }).id, "c");
  assert.equal(readyRecording({ media }, "video").id, "b");
  assert.equal(readyRecording({ media: media.slice(0, 1) }), null);
});

test("a change always says whether the example is included, so a left-out one never comes back by accident", () => {
  const leftOut = statement({ include: false });
  assert.deepEqual(changeFor(leftOut, { fields: { action: "I added caching" } }), { id: "s1", include: false, fields: { action: "I added caching" } });
  assert.deepEqual(changeFor(leftOut, { include: true }), { id: "s1", include: true });
  assert.deepEqual(changeFor(statement(), { remove: true }), { id: "s1", include: true, remove: true });
  assert.deepEqual(changeFor(statement(), { tools: ["Redis"] }), { id: "s1", include: true, tools: ["Redis"] });
});

test("a detail says whose words it is, and a changed one says so", () => {
  assert.equal(provenance(field("x")), "From your answer");
  assert.equal(provenance(field("x", { source: "clarification" })), "From your reply to a follow-up");
  assert.equal(provenance(field("x", { source: "candidate" })), "Added by you");
  assert.equal(provenance(field("x", { source: "profile" })), "From your career profile");
  assert.equal(provenance(field("x", { edited: true, original: "y" })), "Edited by you");
  assert.equal(provenance(undefined), null);
});

test("what an example leaves unsaid is explained without pressure to fill it in", () => {
  assert.match(gapNote("personal_contribution"), /nothing is assumed/);
  assert.match(gapNote("measurement"), /confidential/);
  assert.match(gapNote("something_new"), /leave it/);
});

test("lists typed with commas become clean lists", () => {
  assert.deepEqual(listOf(" Redis, Postgres ,, redis\nKafka  Streams "), ["Redis", "Postgres", "Kafka Streams"]);
  assert.deepEqual(listOf("a,b,c", 2), ["a", "b"]);
  assert.deepEqual(listOf(""), []);
});

test("a saved career profile is every example that is kept, with only the details that changed", () => {
  const kept = [{ id: "e1" }, { id: "e3" }]; // e2 was removed on the page: leaving it out is what removes it
  const edits = { e1: { fields: { role: "  Staff engineer ", outcome: "   " }, tools: "Redis, redis , Kafka" }, e2: { fields: { role: "x" } } };
  assert.deepEqual(profileChanges(kept, edits), [
    { id: "e1", fields: { role: "Staff engineer", outcome: null }, tools: ["Redis", "Kafka"] },
    { id: "e3" },
  ]);
  assert.deepEqual(profileChanges([], edits), [], "nothing kept: an empty profile");
});

test("labels", () => {
  assert.equal(methodLabel("video"), "Video answer");
  assert.equal(methodLabel("resume"), "Résumé");
  assert.equal(methodLabel(null), "Résumé");
  assert.equal(exampleTitle(statement({ fields: { title: field("Checkout cache") } })), "Checkout cache");
  assert.equal(exampleTitle(statement({ fields: { action: field("I added caching") } })), "I added caching");
  assert.equal(exampleTitle(statement({ quote: { text: "We made it faster." } })), "We made it faster.");
  assert.equal(exampleTitle(statement()), "Work example");
});

// The services

/** The API answering `status` with `body`; returns the requests it was sent. */
function api(status, body, headers = {}) {
  const sent = [];
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body, keepalive: init.keepalive === true });
    return new Response(typeof body === "string" || body instanceof Blob ? body : JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
  };
  return sent;
}

test("a job that doesn't take applications this way answers null, and the résumé form is used", async () => {
  api(404, { error: { code: "job_not_found", message: "We couldn't find that job." } });
  assert.equal(await intakeState("job-1"), null);
  api(500, { error: { code: "boom", message: "Something went wrong." } });
  await assert.rejects(intakeState("job-1"), (error) => error instanceof ApiError && error.status === 500);
});

test("a save sends the revision and the API's own field names", async () => {
  const sent = api(200, { id: "d1", job_id: "j1", revision: 4, statements: [{ id: "s1", fields: { artifact_url: { value: "https://example.com", source: "candidate", edited: false, original: null } } }] });
  const saved = await saveDraft("d1", 3, { answerText: "x", statements: [{ id: "s1", include: true, fields: { artifactUrl: "https://example.com" } }], contact: { phone: null, phoneConsent: false, linkedinUrl: null, availability: [] } });
  assert.equal(sent[0].method, "PATCH");
  assert.deepEqual(JSON.parse(sent[0].body), {
    revision: 3,
    answer_text: "x",
    statements: [{ id: "s1", include: true, fields: { artifact_url: "https://example.com" } }],
    contact: { phone: null, phone_consent: false, linkedin_url: null, availability: [] },
  });
  assert.equal(saved.jobId, "j1");
  assert.equal(saved.statements[0].fields.artifactUrl.value, "https://example.com");
});

test("a save made as the page closes is one the browser may finish afterwards, when it is small enough for that", async () => {
  const sent = api(200, { id: "d1", revision: 2 });
  await saveDraft("d1", 1, { answerText: "x" });
  await saveDraft("d1", 1, { answerText: "x" }, { leaving: true });
  // Four bytes a character: over what a browser will finish after a page has gone, so it goes the ordinary way.
  await saveDraft("d1", 1, { answerText: "𝒜".repeat(LEAVING_BYTES / 4) }, { leaving: true });
  assert.deepEqual(sent.map((request) => request.keepalive), [false, true, false]);
  assert.ok(new TextEncoder().encode(sent[1].body).length <= LEAVING_BYTES);
  assert.ok(LEAVING_BYTES < 64 * 1024, "browsers allow 64 KiB for all such requests together");
});

test("submitting confirms, and sends the résumé only when there is one", async () => {
  const sent = api(200, { status: "submitted", application_id: "a1", job_title: "Engineer", company: "Northwind" });
  const result = await submitDraft("d1", 7, null);
  assert.deepEqual(JSON.parse(sent[0].body), { revision: 7, confirm: true, resume: null });
  assert.equal(result.applicationId, "a1");
  await submitDraft("d1", 7, { fileName: "cv.pdf", contentType: "application/pdf", data: "QUJD" });
  assert.deepEqual(JSON.parse(sent[1].body).resume, { file_name: "cv.pdf", content_type: "application/pdf", data: "QUJD" });
});

test("a part of a recording goes up as raw bytes, never as JSON", async () => {
  const sent = api(200, { id: "m1", kind: "audio", parts: 1, part_bytes: 2097152 });
  const media = await sendPart("d1", "m1", 0, new Blob(["abc"]));
  assert.equal(sent[0].method, "PUT");
  assert.match(sent[0].url, /\/candidate\/intake\/d1\/media\/m1\/parts\/0$/);
  assert.equal(sent[0].headers.get("Content-Type"), "application/octet-stream");
  assert.ok(sent[0].body instanceof Blob);
  assert.equal(media.partBytes, 2097152);
});

test("a recording is asked for in ranges, and a refusal carries its reason", async () => {
  const sent = [];
  const bytes = new Uint8Array(5).fill(7);
  globalThis.fetch = async (url, init = {}) => {
    const range = new Headers(init.headers).get("Range");
    sent.push(range);
    return new Response(bytes, { status: 206, headers: { "Content-Type": "audio/webm", "Content-Range": "bytes 0-4/5" } });
  };
  const blob = await readRecording("/candidate/media/m1");
  assert.equal(blob.size, 5);
  assert.equal(blob.type, "audio/webm");
  assert.deepEqual(sent, ["bytes=0-2097151"]);

  api(403, { error: { code: "recording_not_available", message: "The recording is no longer available.", details: { reason: "revoked" } } });
  await assert.rejects(readRecording("/applications/a1/recording"), (error) => refusalReason(error) === "revoked");
  assert.equal(refusalReason(new Error("x")), null);
});
