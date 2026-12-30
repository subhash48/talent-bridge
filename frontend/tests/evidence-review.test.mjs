// Evidence-first review in the recruiter workspace: support levels in words, what the services keep exactly as the
// API sent it, and the compare selection (lib/evidence-review.ts, services/evidence.ts, services/screening.ts).
// Run with `npm test`.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { MAX_COMPARED, SUPPORT_MEANINGS, citedIn, evidencePlace, markedRanges, supportLabel, supportSummary, supportTone, toggleCompared } from "../lib/evidence-review.ts";
import { compareApplicants, evidenceDetail, recordVerification, requestRecording, setGuided } from "../services/evidence.ts";
import { queueFrom, queueParams } from "../services/screening.ts";
import { SUPPORT_LEVELS, VERIFICATION_METHODS } from "../types/evidence.ts";
import { EMPTY_FILTERS } from "../types/screening.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const LABELS = {
  no_information: "No information",
  mentioned_only: "Mentioned only",
  described_with_example: "Described with an example",
  artifact_supplied: "Artifact supplied",
  independently_verified: "Independently verified",
};

function api(body) {
  const sent = [];
  globalThis.fetch = async (url, init = {}) => {
    sent.push({ url: String(url), method: init.method ?? "GET", body: init.body });
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  return sent;
}

test("every level has a meaning, and none of them is a score", () => {
  assert.deepEqual(Object.keys(SUPPORT_MEANINGS).sort(), [...SUPPORT_LEVELS].sort());
  for (const meaning of Object.values(SUPPORT_MEANINGS)) assert.doesNotMatch(meaning, /score|rank|percent|%|match/i);
  assert.match(SUPPORT_MEANINGS.no_information, /unknown, not a no/);
  assert.match(SUPPORT_MEANINGS.artifact_supplied, /doesn't show who made it/);
  assert.match(SUPPORT_MEANINGS.independently_verified, /apart from the applicant's own account/);
});

test("a level is named in the API's words, or ours when it sent none", () => {
  assert.equal(supportLabel("mentioned_only", { mentioned_only: "Named only" }), "Named only");
  assert.equal(supportLabel("mentioned_only"), "Mentioned only");
  assert.equal(supportLabel("something_else"), "No information");
});

test("the list's summary counts criteria by kind of support, strongest kind first", () => {
  const support = { a1: "described_with_example", b2: "mentioned_only", c3: "described_with_example", e5: "independently_verified" };
  assert.equal(supportSummary(support, ["a1", "b2", "c3", "d4", "e5"], LABELS), "1 independently verified, 2 described with an example, 1 mentioned only, 1 no information");
  assert.equal(supportSummary({}, ["a1"], LABELS), "1 no information", "a criterion their material is silent on is unknown");
  assert.equal(supportSummary({ a1: "bogus" }, ["a1"], LABELS), "1 no information");
  assert.equal(supportSummary(support, [], LABELS), "");
});

test("a badge's tint follows the kind, and is never the only signal", () => {
  assert.equal(supportTone("independently_verified"), "strong");
  assert.equal(supportTone("described_with_example"), "strong");
  assert.equal(supportTone("mentioned_only"), "some");
  assert.equal(supportTone("no_information"), "none");
});

test("up to four applicants can be compared; a fifth is refused, never swapped in", () => {
  let chosen = [];
  for (const id of ["a", "b", "c", "d"]) chosen = toggleCompared(chosen, id);
  assert.deepEqual(chosen, ["a", "b", "c", "d"]);
  assert.equal(MAX_COMPARED, 4);
  assert.deepEqual(toggleCompared(chosen, "e"), ["a", "b", "c", "d"]);
  assert.deepEqual(toggleCompared(chosen, "b"), ["a", "c", "d"], "the order chosen is kept");
});

test("verification methods say what was checked, and the artifact one names authorship", () => {
  assert.deepEqual(VERIFICATION_METHODS.map((option) => option.value), ["reference", "work_sample", "credential_check", "artifact_review", "other"]);
  assert.match(VERIFICATION_METHODS.find((option) => option.value === "artifact_review").label, /who made it/);
});

test("the new filters reach the API only when they are set", () => {
  assert.equal(queueParams(EMPTY_FILTERS).toString(), "order=applied&page_size=10&page=1");
  const params = queueParams({ ...EMPTY_FILTERS, described: ["a1", "b2"], shortlisted: true });
  assert.deepEqual(params.getAll("described"), ["a1", "b2"]);
  assert.equal(params.get("shortlisted"), "true");
});

test("the queue keeps criterion ids and support levels exactly as the API sent them", () => {
  const page = queueFrom({
    items: [{ application_id: "x", has_recording: true, shortlisted: true, method: "video", support: { a_b1: "described_with_example", c3: "no_information" } }],
    total: 1,
    page_size: 10,
    support_levels: LABELS,
    guided_offered: true,
  });
  assert.equal(page.items[0].applicationId, "x");
  assert.equal(page.items[0].hasRecording, true);
  assert.deepEqual(page.items[0].support, { a_b1: "described_with_example", c3: "no_information" });
  assert.deepEqual(page.supportLevels, LABELS);
  assert.equal(page.guidedOffered, true);
  // An API from before this feature: the page still works, with nothing to summarise.
  const older = queueFrom({ items: [{ application_id: "y" }], total: 1 });
  assert.deepEqual(older.items[0].support, {});
  assert.deepEqual(older.supportLevels, {});
});

test("an application's evidence keeps its level names as keys", async () => {
  api({ application_id: "a1", job_title: "Engineer", criteria: [{ criterion_id: "c1", support_level: "mentioned_only", rows: [{ t_start_ms: 1200, individual_action: null }] }], levels: LABELS, recording: { can_play: false } });
  const detail = await evidenceDetail("a1");
  assert.equal(detail.applicationId, "a1");
  assert.equal(detail.criteria[0].rows[0].tStartMs, 1200);
  assert.equal(detail.criteria[0].rows[0].individualAction, null);
  assert.deepEqual(detail.levels, LABELS);
  assert.equal(detail.recording.canPlay, false);
});

test("a comparison keeps its cells under the criterion ids, in the order asked", async () => {
  const sent = api({
    job_id: "j1",
    criteria: [{ criterion_id: "a_b1", label: "Caching" }],
    applicants: [
      { application_id: "x", cells: { a_b1: { support_level: "described_with_example", support_label: "Described with an example", excerpt: "I added caching.", ownership: "individual", gaps: [] } } },
      { application_id: "y", cells: {} },
    ],
    levels: LABELS,
  });
  const comparison = await compareApplicants("j1", ["x", "y"]);
  assert.match(sent[0].url, /\/jobs\/j1\/evidence\/compare\?application=x&application=y$/);
  assert.deepEqual(comparison.applicants.map((applicant) => applicant.applicationId), ["x", "y"]);
  assert.equal(comparison.applicants[0].cells.a_b1.supportLevel, "described_with_example");
  assert.deepEqual(comparison.applicants[1].cells, {});
  assert.deepEqual(comparison.levels, LABELS);
});

test("asking for a recording, recording a verification and the job's switch send what the API expects", async () => {
  const sent = api({ application_id: "a1", levels: LABELS, enabled: true, available: true, offered: true, criteria_approved: true });
  await requestRecording("a1", "To hear how you explained the cache design.");
  assert.equal(sent[0].method, "POST");
  assert.match(sent[0].url, /\/applications\/a1\/recording\/request$/);
  assert.deepEqual(JSON.parse(sent[0].body), { reason: "To hear how you explained the cache design." });
  await recordVerification("a1", "c1", { method: "reference", note: "Their former lead confirmed it." });
  assert.match(sent[1].url, /\/applications\/a1\/evidence\/c1\/verifications$/);
  assert.deepEqual(JSON.parse(sent[1].body), { method: "reference", note: "Their former lead confirmed it." });
  const setting = await setGuided("j1", true);
  assert.equal(sent[2].method, "PUT");
  assert.deepEqual(JSON.parse(sent[2].body), { enabled: true });
  assert.equal(setting.criteriaApproved, true);
});

test("a cited passage says where it comes from once: an application's names its own place", () => {
  const resume = { match: "exact", term: "Redis", context: "professional", contextLabel: "Used professionally", entry: "Backend engineer at Northwind" };
  assert.equal(evidencePlace(resume), "Used professionally, Backend engineer at Northwind");
  assert.equal(evidencePlace({ ...resume, entry: null }), "Used professionally");
  assert.equal(evidencePlace({ ...resume, match: "related", term: "Memcached" }), "related: Memcached, Backend engineer at Northwind");
  const said = { match: "exact", term: "Redis", context: "application", contextLabel: "From their application", entry: "Their recorded answer, at 0:03" };
  assert.equal(evidencePlace(said), "Their recorded answer, at 0:03"); // not "From their application, Their recorded answer"
  assert.equal(evidencePlace({ ...said, entry: null }), "From their application");
});

test("the note under an applicant's text only speaks of highlights that are there", () => {
  const said = ["I worked on the payments platform at Northwind.", "Our team reduced payment latency by 40%."];
  assert.equal(citedIn(said, ["Our team reduced payment latency by 40%."]), "here");
  // Cited, but from a reply to a follow-up question and from the tools they typed in: nothing in the recording's text.
  assert.equal(citedIn(said, ["I added Redis caching in front of the pricing service", "Redis, Python"]), "elsewhere");
  assert.equal(citedIn(said, []), "none");
  // Too short to mark without matching by accident, so it doesn't count as a highlight either.
  assert.equal(citedIn(said, ["by"]), "none");
  assert.equal(citedIn([], ["Our team reduced payment latency by 40%."]), "elsewhere");
  // An excerpt that runs from one line of the transcript into the next is here too.
  assert.equal(citedIn(said, [said.join(" ")]), "here");
});

test("an excerpt is marked where it is, even across a transcript's lines", () => {
  const lines = ["I rebuilt the lookup cache.", "Response time went from 800 ms to 200 ms.", "Then I moved teams."];
  // Across the first two lines: the whole of each, and nothing of the third.
  assert.deepEqual(markedRanges(lines, [`${lines[0]} ${lines[1]}`]), [[[0, lines[0].length]], [[0, lines[1].length]], []]);
  // Part of a line, twice; overlapping excerpts make one mark; a short one is ignored.
  assert.deepEqual(markedRanges(["cache, cache"], ["cache"]), [[[0, 5], [7, 12]]]);
  assert.deepEqual(markedRanges([lines[0]], ["rebuilt the lookup", "the lookup cache", "I"]), [[[2, 26]]]);
  assert.deepEqual(markedRanges(lines, []), [[], [], []]);
  // Ending at a line's last character doesn't spill into the next line.
  assert.deepEqual(markedRanges(lines, ["lookup cache."]), [[[14, 27]], [], []]);
});
