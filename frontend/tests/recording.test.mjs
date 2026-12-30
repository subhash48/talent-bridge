// Recording an answer, sending it in parts and reading one back in ranges (lib/recording.ts). Run with `npm test`.
import assert from "node:assert/strict";
import test from "node:test";

import {
  backoffMs,
  baseType,
  clock,
  contentRange,
  MAX_TRIES,
  nextPartFrom,
  partsPlan,
  pickType,
  readRanges,
  recorderProblem,
  recorderView,
  recordingUnavailable,
  retryable,
  sendParts,
  UploadStopped,
} from "../lib/recording.ts";

const MIB = 1024 * 1024;

test("the recording type is the first one the browser can make and the API takes", () => {
  const accepted = ["video/webm", "video/mp4", "audio/webm", "audio/mp4"];
  assert.equal(pickType("video", accepted, () => true), "video/webm;codecs=vp9,opus");
  assert.equal(pickType("video", accepted, (type) => type === "video/mp4"), "video/mp4", "Safari records mp4");
  assert.equal(pickType("audio", accepted, (type) => type.startsWith("audio/ogg")), null, "ogg isn't accepted here, so it isn't chosen");
  assert.equal(pickType("audio", ["audio/ogg"], (type) => type.startsWith("audio/ogg")), "audio/ogg;codecs=opus");
  assert.equal(pickType("video", accepted, () => false), null);
  assert.equal(baseType("Video/WebM; codecs=vp9,opus"), "video/webm");
});

test("times read as minutes and seconds", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(83_000), "1:23");
  assert.equal(clock(180_400), "3:00");
  assert.equal(clock(-5), "0:00");
});

test("what stopped the camera is told apart, and each case leaves another way to answer", () => {
  assert.equal(recorderProblem({ name: "NotAllowedError" }, "video").code, "denied");
  assert.match(recorderProblem({ name: "NotAllowedError" }, "video").message, /site settings/);
  assert.match(recorderProblem({ name: "NotAllowedError" }, "video").message, /another way/);
  assert.equal(recorderProblem({ name: "NotFoundError" }, "voice").code, "no_device");
  assert.match(recorderProblem({ name: "NotFoundError" }, "video").message, /voice only/);
  assert.equal(recorderProblem({ name: "NotReadableError" }, "video").code, "in_use");
  assert.equal(recorderProblem({ name: "Unsupported" }, "voice").code, "unsupported");
  assert.equal(recorderProblem({ name: "Insecure" }, "voice").code, "insecure");
  assert.equal(recorderProblem(new Error("boom"), "video").code, "failed");
  assert.equal(recorderProblem(null, "video").code, "failed");
});

test("a browser that can't record is noticed before anyone is asked for permission", () => {
  assert.equal(recordingUnavailable({ isSecureContext: true, hasMediaDevices: true, hasRecorder: true }), null);
  assert.equal(recordingUnavailable({ isSecureContext: false, hasMediaDevices: true, hasRecorder: true }), "Insecure");
  assert.equal(recordingUnavailable({ isSecureContext: true, hasMediaDevices: false, hasRecorder: true }), "Unsupported");
  assert.equal(recordingUnavailable({ hasMediaDevices: true, hasRecorder: false }), "Unsupported");
});

test("once a recording is up the page says so until the reading starts, and never flashes back to the first step", () => {
  const start = { attached: false, retaking: false, recorderIdle: true, upload: "none", recorded: false };
  assert.equal(recorderView(start), "recorder");
  assert.equal(recorderView({ ...start, recorderIdle: false, recorded: true }), "recorder"); // a take to watch back
  assert.equal(recorderView({ ...start, upload: "sending", recorded: true }), "uploading");
  // The last part is up and the take on this device is gone, but the page's draft doesn't show the recording yet:
  // without "sent" that looked like nothing recorded, and the first step ("Turn on microphone") showed for a moment.
  assert.equal(recorderView({ ...start, upload: "sent" }), "sent");
  assert.equal(recorderView({ ...start, upload: "sent", attached: true }), "sent");
  // Reading didn't start: the attached recording, which says why and offers to try again.
  assert.equal(recorderView({ ...start, attached: true }), "attached");
  assert.equal(recorderView({ ...start, attached: true, retaking: true }), "recorder");
  assert.equal(recorderView({ ...start, upload: "failed", recorded: true }), "uploading");
});

test("a file goes up in whole parts, the last one shorter", () => {
  const plan = partsPlan(5 * MIB + 10, 2 * MIB);
  assert.equal(plan.count, 3);
  assert.deepEqual(plan.slice(0), [0, 2 * MIB]);
  assert.deepEqual(plan.slice(2), [4 * MIB, 5 * MIB + 10]);
  assert.equal(partsPlan(2 * MIB, 2 * MIB).count, 1);
});

test("which failures are worth another try, and how long to wait", () => {
  assert.equal(retryable({ status: 0, code: "network_error" }), true);
  assert.equal(retryable({ status: 503, code: "upload_retry" }), true);
  assert.equal(retryable({ status: 429, code: "too_many_uploads" }), true);
  assert.equal(retryable({ status: 422, code: "invalid_media" }), false);
  assert.equal(retryable({ status: 404, code: "media_not_found" }), false);
  assert.deepEqual([1, 2, 3, 4, 5].map(backoffMs), [1000, 2000, 4000, 8000, 8000]);
  assert.equal(nextPartFrom({ status: 409, code: "part_out_of_order", details: { next: 3 } }), 3);
  assert.equal(nextPartFrom({ status: 409, code: "part_out_of_order", details: { next: "3" } }), null);
  assert.equal(nextPartFrom({ status: 409, code: "upload_closed" }), null);
});

/** A stand-in API: accepts parts in order, failing as scripted. */
function server(script = {}) {
  const got = [];
  const tries = {};
  const waits = [];
  return {
    got,
    waits,
    options: (bytes, extra = {}) => ({
      bytes,
      partBytes: 2 * MIB,
      failureOf: (error) => error.failure ?? { status: 0, code: "unknown" },
      wait: async (ms) => void waits.push(ms),
      send: async (index, start, end) => {
        tries[index] = (tries[index] ?? 0) + 1;
        const failure = script[index]?.[tries[index] - 1];
        if (failure) throw Object.assign(new Error("failed"), { failure });
        got.push([index, start, end]);
      },
      ...extra,
    }),
  };
}

test("every part is sent once, in order, and progress ends at the file's size", async () => {
  const api = server();
  const progress = [];
  await sendParts(api.options(5 * MIB, { onProgress: (sent) => progress.push(sent) }));
  assert.deepEqual(api.got, [[0, 0, 2 * MIB], [1, 2 * MIB, 4 * MIB], [2, 4 * MIB, 5 * MIB]]);
  assert.equal(progress.at(-1), 5 * MIB);
  assert.deepEqual(api.waits, []);
});

test("a dropped connection costs one part: it is sent again after a pause, and nothing is sent twice", async () => {
  const drop = { status: 0, code: "network_error" };
  const api = server({ 1: [drop, drop] });
  const states = [];
  await sendParts(api.options(5 * MIB, { onProgress: (_sent, state) => states.push(state) }));
  assert.deepEqual(api.got.map(([index]) => index), [0, 1, 2]);
  assert.deepEqual(api.waits, [1000, 2000]);
  assert.ok(states.includes("retrying"));
});

test("a resumed upload starts at the part the API still needs", async () => {
  const api = server();
  await sendParts(api.options(5 * MIB, { from: 2 }));
  assert.deepEqual(api.got.map(([index]) => index), [2]);
});

test("when the API says another part is next, sending carries on from that one", async () => {
  // The first try of part 1 did arrive although its answer was lost: the retry is told part 2 is next.
  const api = server({ 1: [{ status: 409, code: "part_out_of_order", details: { next: 2 } }] });
  await sendParts(api.options(5 * MIB));
  assert.deepEqual(api.got.map(([index]) => index), [0, 2]);
  assert.deepEqual(api.waits, []);
});

test("a refusal that trying again can't fix stops the upload at once, with the API's reason", async () => {
  const api = server({ 0: [{ status: 422, code: "invalid_media" }] });
  await assert.rejects(sendParts(api.options(5 * MIB)), (error) => error instanceof UploadStopped && error.failure.code === "invalid_media");
  assert.deepEqual(api.waits, []);
});

test("it gives up after a handful of tries, and never loops forever", async () => {
  const drop = { status: 0, code: "network_error" };
  const api = server({ 0: Array(20).fill(drop) });
  await assert.rejects(sendParts(api.options(5 * MIB)), (error) => error instanceof UploadStopped && error.failure.status === 0);
  assert.equal(api.waits.length, MAX_TRIES - 1);
});

test("while the device is offline it waits without using up its tries", async () => {
  const api = server();
  let checks = 0;
  const states = [];
  await sendParts(api.options(3 * MIB, { online: () => ++checks > 3, onProgress: (_sent, state) => states.push(state) }));
  assert.deepEqual(api.got.map(([index]) => index), [0, 1]);
  assert.equal(api.waits.filter((ms) => ms === 1000).length, 3);
  assert.ok(states.includes("offline"));
});

test("cancelling stops before the next part", async () => {
  const api = server();
  let stop = false;
  const sending = sendParts(api.options(5 * MIB, { aborted: () => stop, onProgress: (sent) => { if (sent === 2 * MIB) stop = true; } }));
  await assert.rejects(sending, (error) => error instanceof UploadStopped && error.failure === null);
  assert.deepEqual(api.got.map(([index]) => index), [0]);
});

test("a range's place is read from its header", () => {
  assert.deepEqual(contentRange("bytes 0-99/1234"), { start: 0, end: 100, total: 1234 });
  assert.equal(contentRange(null), null);
  assert.equal(contentRange("bytes */1234"), null);
});

/** A stand-in recording of `size` bytes, served in ranges like the API (at most `cap` bytes an answer). */
function recording(size, { cap = Infinity, header = true } = {}) {
  const asked = [];
  return {
    asked,
    range: async (start, length) => {
      asked.push([start, length]);
      if (start >= size) return null;
      const end = Math.min(size, start + Math.min(length, cap));
      return {
        bytes: new Blob([new Uint8Array(end - start).fill(start % 251)]),
        contentRange: header ? `bytes ${start}-${end - 1}/${size}` : null,
        contentType: "video/webm",
      };
    },
  };
}

test("a recording is read range by range into one piece, and no request is wasted", async () => {
  const file = recording(250);
  const progress = [];
  const blob = await readRanges({ range: file.range, step: 100, onProgress: (read, total) => progress.push([read, total]) });
  assert.equal(blob.size, 250);
  assert.equal(blob.type, "video/webm");
  assert.deepEqual(file.asked, [[0, 100], [100, 100], [200, 100]]);
  assert.deepEqual(progress.at(-1), [250, 250]);
});

test("it still ends correctly when the range header can't be read, even on an exact multiple", async () => {
  const exact = recording(200, { header: false });
  assert.equal((await readRanges({ range: exact.range, step: 100 })).size, 200);
  assert.deepEqual(exact.asked, [[0, 100], [100, 100], [200, 100]], "one more request finds the end");
  const short = recording(150, { header: false });
  assert.equal((await readRanges({ range: short.range, step: 100 })).size, 150);
  assert.equal(short.asked.length, 2);
});

test("an answer shorter than asked is followed up when the total says there is more", async () => {
  const file = recording(250, { cap: 60 });
  assert.equal((await readRanges({ range: file.range, step: 100 })).size, 250);
  assert.deepEqual(file.asked.map(([start]) => start), [0, 60, 120, 180, 240]);
});

test("a refusal part-way through (access ended) stops the read with that refusal", async () => {
  const file = recording(300);
  let calls = 0;
  const refused = Object.assign(new Error("The recording is no longer available."), { code: "recording_not_available" });
  await assert.rejects(readRanges({ range: async (start, length) => (++calls > 1 ? Promise.reject(refused) : file.range(start, length)), step: 100 }), (error) => error === refused);
});

test("leaving the page stops the read", async () => {
  const file = recording(300);
  let stop = false;
  const reading = readRanges({ range: async (start, length) => { const answer = await file.range(start, length); stop = true; return answer; }, step: 100, aborted: () => stop });
  await assert.rejects(reading, (error) => error.name === "AbortError");
  assert.equal(file.asked.length, 1);
});
