// Applying on video to an employer's questions: which step the page is at, what each answer's state means in words,
// the labels the hiring team reads, and where a guest's token is kept. No network or camera here, so all of it runs
// in `npm test` (tests/video-apply.test.mjs).

import type { Media, Quote } from "@/types/intake";
import type { EvidenceStatus, VideoAnswer, VideoDraft } from "@/types/video-application";

export type VideoStep = "details" | "record" | "review";

/**
 * Where an application in progress opens: recording until every required question has an answer, then the review.
 * A page that holds no draft yet starts at the details.
 */
export function stepOf(draft: VideoDraft | null): VideoStep {
  if (!draft) return "details";
  return draft.questions.some((answer) => answer.required && !answer.answered) ? "record" : "review";
}

/** The question to record next: the first required one without an answer, else the first without one, else the last. */
export function nextQuestion(draft: VideoDraft): number {
  const required = draft.questions.findIndex((answer) => answer.required && !answer.answered);
  if (required >= 0) return required;
  const any = draft.questions.findIndex((answer) => !answer.answered);
  return any >= 0 ? any : Math.max(0, draft.questions.length - 1);
}

/** "2 of 4 answered". */
export function progressLabel(draft: VideoDraft): string {
  const done = draft.questions.filter((answer) => answer.answered).length;
  return `${done} of ${draft.questions.length} answered`;
}

/** The finished recording of one answer: the picture for a video answer, the sound otherwise. */
export function readyMedia(answer: VideoAnswer, kind?: "video" | "audio"): Media | null {
  const ready = answer.media.filter((item) => item.status === "ready");
  if (kind) return ready.find((item) => item.kind === kind) ?? null;
  return ready.find((item) => item.kind === "video") ?? ready.find((item) => item.kind === "audio") ?? null;
}

export type AnswerState = "empty" | "uploading" | "reading" | "read" | "needs_attention" | "written";

/** One answer's state, for the progress list and the review. */
export function answerState(answer: VideoAnswer, method: VideoDraft["method"]): AnswerState {
  if (method === "text") return answer.written ? (answer.processing === "transcribing" || answer.processing === "extracting" ? "reading" : "written") : "empty";
  if (answer.media.some((item) => item.status === "uploading")) return "uploading";
  if (!answer.answered) return "empty";
  if (answer.processing === "transcribing" || answer.processing === "extracting") return "reading";
  if (answer.processing === "needs_input" || answer.processing === "failed") return "needs_attention";
  return answer.transcript ? "read" : "needs_attention";
}

export const ANSWER_STATE_LABELS: Record<AnswerState, string> = {
  empty: "Not answered yet",
  uploading: "Uploading",
  reading: "Being read",
  read: "Answered",
  needs_attention: "Answered: check it",
  written: "Answered in writing",
};

/** Whether any answer is still being read, so the page should look again shortly. */
export function stillReading(draft: VideoDraft): boolean {
  return draft.questions.some((answer) => answer.processing === "transcribing" || answer.processing === "extracting");
}

/** Codes after which the transcript can't be made: the candidate can record again or write the answer themselves. */
export const NO_TRANSCRIPT = new Set(["transcription_unavailable", "transcription_failed", "no_speech", "recording_missing"]);

/** The seconds left of an answer, for the timer: never below zero. */
export function secondsLeft(elapsedMs: number, limitSeconds: number): number {
  return Math.max(0, Math.ceil(limitSeconds - elapsedMs / 1000));
}

/** Where to start playing a recording to hear a passage: a second early, never before the start. */
export function seekFor(quote: Pick<Quote, "startMs"> | { startMs: number | null } | null): { ms: number } | null {
  if (!quote || quote.startMs === null || quote.startMs === undefined) return null;
  return { ms: Math.max(0, quote.startMs - 1000) };
}

// The hiring team's words for each status. None of them is a score, and none is a decision.

export const EVIDENCE_LABELS: Record<EvidenceStatus, string> = {
  evidence_provided: "Evidence provided",
  partial_evidence: "Partial evidence",
  not_mentioned: "Not mentioned",
  requires_clarification: "Requires clarification",
};

export const EVIDENCE_TONES: Record<EvidenceStatus, string> = {
  evidence_provided: "bg-success/10 text-success",
  partial_evidence: "bg-brand-soft text-brand-ink",
  not_mentioned: "bg-muted text-stone",
  requires_clarification: "bg-caution/10 text-caution",
};

export const ANSWER_SOURCE_LABELS = {
  ai_extracted: "Read from what they said",
  transcript: "Their words",
  written: "Their written answer",
  none: "No answer",
} as const;

export const ACCOMMODATION_LABELS = {
  more_time: "More time for each answer",
  camera_off: "Answer by voice, without the camera",
  written: "Write the answers instead of recording them",
  other: "Something else",
} as const;

// A guest's token. It is kept in this tab's session storage only (gone when the tab closes), under the draft's id,
// so a refresh can carry on and nothing outlives the tab. The API stores only its hash.

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const tokenKey = (jobId: string) => `hirvello:video-application:${jobId}`;

export function keepToken(store: Store | null, jobId: string, draftId: string, token: string): void {
  try {
    store?.setItem(tokenKey(jobId), JSON.stringify({ draftId, token }));
  } catch {
    // Private browsing or a full store: the application carries on in this page, it just can't survive a refresh.
  }
}

export function savedToken(store: Store | null, jobId: string): { draftId: string; token: string } | null {
  try {
    const raw = store?.getItem(tokenKey(jobId));
    if (!raw) return null;
    const value = JSON.parse(raw) as { draftId?: unknown; token?: unknown };
    return typeof value.draftId === "string" && typeof value.token === "string" ? { draftId: value.draftId, token: value.token } : null;
  } catch {
    return null;
  }
}

export function forgetToken(store: Store | null, jobId: string): void {
  try {
    store?.removeItem(tokenKey(jobId));
  } catch {
    // Nothing to do.
  }
}

/** A phone number the API will take: 7 to 15 digits, with spaces, dashes, dots, brackets and a leading +. */
export function phoneProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Enter your phone number.";
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return "Use digits, spaces and dashes only.";
  const digits = trimmed.replace(/\D/g, "").length;
  if (digits < 7 || digits > 15) return "Enter the full number, with the area code.";
  return null;
}
