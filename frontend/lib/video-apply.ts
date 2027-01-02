// Applying on video to an employer's questions, on one page: the checks on the applicant's details, what each answer's
// state means in words, the self-identification choices, the labels the hiring team reads, and where a guest's token
// is kept. No network or camera here, so all of it runs in `npm test` (tests/video-apply.test.mjs).

import type { Media, Quote } from "@/types/intake";
import type { EvidenceStatus, Gender, RaceEthnicity, SelfIdentification, VeteranStatus, VideoAnswer, VideoDraft } from "@/types/video-application";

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

export type Details = { firstName: string; lastName: string; email: string; phone: string };

/**
 * What's wrong with the applicant's details, by field, in words. Signed in, the name and email are the account's and
 * aren't checked here. Empty: they can be used.
 */
export function detailsProblems(details: Details, signedIn: boolean): Partial<Record<keyof Details, string>> {
  const found: Partial<Record<keyof Details, string>> = {};
  if (!signedIn) {
    if (!details.firstName.trim()) found.firstName = "Enter your first name.";
    if (!details.lastName.trim()) found.lastName = "Enter your last name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim())) found.email = "Enter your email address.";
  }
  const phone = phoneProblem(details.phone);
  if (phone) found.phone = phone;
  return found;
}

// Voluntary self-identification: every question optional, each with "I don't wish to answer". The words follow the
// US equal employment opportunity forms. An unanswered question ("") is not sent at all.

export const GENDER_OPTIONS: [Gender, string][] = [
  ["female", "Female"],
  ["male", "Male"],
  ["non_binary", "Non-binary"],
  ["another_identity", "Another gender identity"],
  ["prefer_not_to_say", "I don't wish to answer"],
];

export const VETERAN_OPTIONS: [VeteranStatus, string][] = [
  ["protected_veteran", "I am a protected veteran"],
  ["not_protected_veteran", "I am not a protected veteran"],
  ["prefer_not_to_say", "I don't wish to answer"],
];

export const ETHNICITY_OPTIONS: [RaceEthnicity, string][] = [
  ["american_indian_alaska_native", "American Indian or Alaska Native"],
  ["asian", "Asian"],
  ["black", "Black or African American"],
  ["hispanic_latino", "Hispanic or Latino"],
  ["middle_eastern_north_african", "Middle Eastern or North African"],
  ["native_hawaiian_pacific_islander", "Native Hawaiian or Other Pacific Islander"],
  ["white", "White"],
  ["multiracial", "Two or more races"],
  ["another_identity", "Another identity"],
  ["prefer_not_to_say", "I don't wish to answer"],
];

/** The answers given, or null when none was: only a known value is ever sent. */
export function selfIdentificationOf(values: { gender: string; veteranStatus: string; raceEthnicity: string }): SelfIdentification | null {
  const known = <T extends string>(value: string, options: [T, string][]): T | undefined => options.find(([key]) => key === value)?.[0];
  const given: SelfIdentification = {
    gender: known(values.gender, GENDER_OPTIONS),
    veteranStatus: known(values.veteranStatus, VETERAN_OPTIONS),
    raceEthnicity: known(values.raceEthnicity, ETHNICITY_OPTIONS),
  };
  const kept = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)) as SelfIdentification;
  return Object.keys(kept).length ? kept : null;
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
