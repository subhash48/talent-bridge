// Recording an answer in the browser, sending it to the API in parts and reading one back in ranges. The parts that
// need a camera or a network are passed in, so everything here runs in `npm test` as well as in the page
// (tests/recording.test.mjs). A recording never has a link: it is always bytes moved with the user's own sign-in.

export type RecordingKind = "video" | "audio";

// Tried in this order: the first the browser can record and the API accepts is used.
const CANDIDATES: Record<RecordingKind, string[]> = {
  video: ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"],
  audio: ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"],
};

/** "video/webm;codecs=vp9,opus" as the API knows it: "video/webm". */
export function baseType(type: string): string {
  return type.split(";")[0].trim().toLowerCase();
}

/** The type to record in: one this browser supports and the API takes. Null when there is none. */
export function pickType(kind: RecordingKind, accepted: readonly string[], supported: (type: string) => boolean): string | null {
  return CANDIDATES[kind].find((type) => accepted.includes(baseType(type)) && supported(type)) ?? null;
}

/** 83_000 -> "1:23". */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 3_400_000 -> "3.2 MB". */
export function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type RecorderProblem = { code: "denied" | "no_device" | "in_use" | "unsupported" | "insecure" | "failed"; title: string; message: string };

/**
 * What stopped the camera or microphone, in words a person can act on, from what getUserMedia threw. Every one of
 * them leaves the other ways of answering (typing, or a résumé) open.
 */
export function recorderProblem(error: unknown, wanted: "video" | "voice"): RecorderProblem {
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
  const device = wanted === "video" ? "camera and microphone" : "microphone";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
    return {
      code: "denied",
      title: `Hirvello can't use your ${device}`,
      message: `Access is blocked for this site. Allow it in your browser's site settings (the icon beside the address), then try again. Or answer another way: nothing is lost.`,
    };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return {
      code: "no_device",
      title: wanted === "video" ? "No camera or microphone was found" : "No microphone was found",
      message: wanted === "video" ? "Connect one and try again, record your voice only, or type your answer." : "Connect one and try again, or type your answer.",
    };
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return {
      code: "in_use",
      title: `Your ${device} couldn't be started`,
      message: "Another app or tab may be using it. Close that, then try again, or answer another way.",
    };
  }
  if (name === "Unsupported") {
    return {
      code: "unsupported",
      title: "This browser can't record here",
      message: wanted === "video" ? "Try a current version of Chrome, Edge, Firefox or Safari, record your voice only, or type your answer." : "Try a current version of Chrome, Edge, Firefox or Safari, or type your answer.",
    };
  }
  if (name === "Insecure") {
    return { code: "insecure", title: "Recording needs a secure connection", message: "Open this page over https, or type your answer." };
  }
  return { code: "failed", title: "Recording didn't start", message: "Try again, or answer another way." };
}

/** Why this browser can't record at all, before anything is asked of the person; null when it can try. */
export function recordingUnavailable(scope: { isSecureContext?: boolean; hasMediaDevices: boolean; hasRecorder: boolean }): "Insecure" | "Unsupported" | null {
  if (scope.isSecureContext === false) return "Insecure";
  if (!scope.hasMediaDevices || !scope.hasRecorder) return "Unsupported";
  return null;
}

// Which screen

/** The recorder's screens: the recording attached to the draft, an upload under way (or stopped), the recording up
 * and about to be read, or the recorder itself (its first step, the preview, a take). */
export type RecorderView = "attached" | "uploading" | "sent" | "recorder";

export type RecorderAt = {
  /** The draft holds a finished recording. */
  attached: boolean;
  /** The person chose to record another one. */
  retaking: boolean;
  /** The recorder holds no camera, microphone or take. */
  recorderIdle: boolean;
  upload: "none" | "sending" | "failed" | "sent";
  /** A take is still on this device. */
  recorded: boolean;
};

/**
 * Which screen the recorder shows. Once the last part is up, "sent" holds until the page moves on to the reading: by
 * then the copy on this device is gone and the draft the page holds doesn't show the recording yet, which would
 * otherwise read as nothing recorded and flash the first step ("Turn on microphone") at a person who just sent one.
 */
export function recorderView(at: RecorderAt): RecorderView {
  if (at.upload === "sent") return "sent";
  if (at.attached && !at.retaking && at.recorderIdle && at.upload === "none") return "attached";
  if (at.upload !== "none" && at.recorded) return "uploading";
  return "recorder";
}

// Sending

export type PartsPlan = { count: number; slice: (index: number) => [start: number, end: number] };

/** How a file of `bytes` goes up: parts of `partBytes`, the last one shorter. */
export function partsPlan(bytes: number, partBytes: number): PartsPlan {
  return {
    count: Math.ceil(bytes / partBytes),
    slice: (index) => [index * partBytes, Math.min(bytes, (index + 1) * partBytes)],
  };
}

export type UploadFailure = { status: number; code: string; details?: unknown };

/** The part the API expects next, when it said a part arrived out of order. */
export function nextPartFrom(failure: UploadFailure): number | null {
  if (failure.status !== 409 || failure.code !== "part_out_of_order") return null;
  const next = (failure.details as { next?: unknown } | undefined)?.next;
  return typeof next === "number" && Number.isInteger(next) && next >= 0 ? next : null;
}

/** Worth sending the same part again: the network dropped, the API was busy, or the store asked for a retry. */
export function retryable(failure: UploadFailure): boolean {
  return failure.status === 0 || failure.status === 408 || failure.status === 429 || failure.status >= 500;
}

/** How long to wait before try number `attempt` (1, 2, 3...): 1 s, 2 s, 4 s, then 8 s at most. */
export function backoffMs(attempt: number): number {
  return Math.min(8000, 1000 * 2 ** Math.max(0, attempt - 1));
}

export const MAX_TRIES = 5;

export type SendPartsOptions = {
  bytes: number;
  partBytes: number;
  /** The part to start from: how many the API already has (a resumed upload). */
  from?: number;
  send: (index: number, start: number, end: number) => Promise<void>;
  /** What a thrown error was, in the API's terms. Anything unrecognised is { status: 0, code: "unknown" }. */
  failureOf: (error: unknown) => UploadFailure;
  wait: (ms: number) => Promise<void>;
  /** False while the device is offline: sending waits (through `wait`) instead of using up its tries. */
  online?: () => boolean;
  aborted?: () => boolean;
  onProgress?: (sentBytes: number, state: "sending" | "retrying" | "offline") => void;
};

export class UploadStopped extends Error {
  readonly failure: UploadFailure | null;
  constructor(message: string, failure: UploadFailure | null) {
    super(message);
    this.name = "UploadStopped";
    this.failure = failure;
  }
}

/**
 * Sends every part in order. A dropped connection costs one part: it is sent again, with a growing pause, up to
 * MAX_TRIES times; while the device is offline it waits without counting. If the API says another part is next
 * (another tab, or a retry whose first try did arrive), it carries on from the one the API names.
 */
export async function sendParts(options: SendPartsOptions): Promise<void> {
  const plan = partsPlan(options.bytes, options.partBytes);
  const online = options.online ?? (() => true);
  const aborted = options.aborted ?? (() => false);
  let index = Math.min(Math.max(0, options.from ?? 0), plan.count);
  let tries = 0;
  while (index < plan.count) {
    if (aborted()) throw new UploadStopped("The upload was cancelled.", null);
    const [start, end] = plan.slice(index);
    if (!online()) {
      options.onProgress?.(start, "offline");
      await options.wait(1000);
      continue;
    }
    try {
      options.onProgress?.(start, tries ? "retrying" : "sending");
      await options.send(index, start, end);
      index += 1;
      tries = 0;
      options.onProgress?.(end, "sending");
    } catch (error) {
      if (aborted()) throw new UploadStopped("The upload was cancelled.", null);
      const failure = options.failureOf(error);
      const next = nextPartFrom(failure);
      if (next !== null && next !== index && next <= plan.count) {
        index = next;
        tries = 0;
        continue;
      }
      tries += 1;
      if (!retryable(failure) || tries >= MAX_TRIES) throw new UploadStopped("The upload stopped.", failure);
      options.onProgress?.(start, online() ? "retrying" : "offline");
      await options.wait(backoffMs(tries));
    }
  }
}

// Reading back

export type RangeAnswer = { bytes: Blob; contentRange: string | null; contentType: string | null };

/** Where a range sits, from "bytes 0-99/1234". Null when the header is missing or isn't one. */
export function contentRange(header: string | null): { start: number; end: number; total: number } | null {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header ?? "");
  return match ? { start: Number(match[1]), end: Number(match[2]) + 1, total: Number(match[3]) } : null;
}

export const RANGE_BYTES = 2 * 1024 * 1024;

export type ReadOptions = {
  /** Fetch [start, start + length). Rejects when the API refuses; resolves null when there is nothing from `start` on. */
  range: (start: number, length: number) => Promise<RangeAnswer | null>;
  step?: number;
  aborted?: () => boolean;
  onProgress?: (readBytes: number, totalBytes: number | null) => void;
};

/**
 * A whole recording, read range by range into one Blob held in this page's memory: there is never a link to it, so
 * nothing can be copied out of an address bar, and every range is checked against the rules again by the API.
 */
export async function readRanges({ range, step = RANGE_BYTES, aborted = () => false, onProgress }: ReadOptions): Promise<Blob> {
  const parts: Blob[] = [];
  let type = "";
  let read = 0;
  for (;;) {
    if (aborted()) throw new DOMException("Reading the recording was cancelled.", "AbortError");
    const answer = await range(read, step);
    if (answer === null || answer.bytes.size === 0) break;
    parts.push(answer.bytes);
    type ||= answer.contentType ?? "";
    read += answer.bytes.size;
    const total = contentRange(answer.contentRange)?.total ?? null;
    onProgress?.(read, total);
    if (total !== null ? read >= total : answer.bytes.size < step) break;
  }
  return new Blob(parts, { type });
}
