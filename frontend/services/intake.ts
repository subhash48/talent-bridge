import { camelize, snakeize } from "@/lib/case";
import { ApiError, apiFetch, apiResponse } from "@/services/api";
import type { ResumeUpload } from "@/types/careers";
import type {
  CareerProfile,
  Draft,
  DraftChanges,
  IntakeState,
  Media,
  MediaKind,
  Method,
  SaveOptions,
  StatementChange,
  Submission,
  SubmitResult,
} from "@/types/intake";

// Applying by describing your experience, as the signed-in candidate. Every call is the candidate's own: the API
// answers 404 for anyone else's draft, recording or application. A recording goes up in parts and comes back in
// ranges, always with the candidate's token and never through a link.

const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(snakeize(body)) }) });
const job = (jobId: string) => `/candidate/jobs/${encodeURIComponent(jobId)}/intake`;
const draft = (draftId: string) => `/candidate/intake/${encodeURIComponent(draftId)}`;

/** Whether this job takes applications made this way, and the one in progress if there is one. Null when it doesn't. */
export async function intakeState(jobId: string): Promise<IntakeState | null> {
  try {
    return camelize(await apiFetch(job(jobId)));
  } catch (error) {
    // 404: the feature is switched off, or the job isn't open. The résumé way of applying is unaffected.
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

export async function startDraft(
  jobId: string,
  input: { method: Method; processingConsent: boolean; recordingConsent: boolean; useProfile: boolean },
): Promise<Draft> {
  return camelize(await apiFetch(job(jobId), send("POST", input)));
}

export async function readDraft(draftId: string): Promise<Draft> {
  return camelize(await apiFetch(draft(draftId)));
}

/** The most a save that has to outlive its page may carry: a browser finishes only small requests after a page has gone. */
export const LEAVING_BYTES = 48_000;

/**
 * Save changes with the revision this page last read. 409 stale_draft: another tab saved since, so read it again.
 * A save made as the page is hidden or closed (leaving) asks the browser to finish it after the page has gone; one
 * too large for that is sent the ordinary way.
 */
export async function saveDraft(draftId: string, revision: number, changes: DraftChanges, { leaving = false }: SaveOptions = {}): Promise<Draft> {
  const init = send("PATCH", { revision, ...changes });
  const small = typeof init.body === "string" && new TextEncoder().encode(init.body).length <= LEAVING_BYTES;
  return camelize(await apiFetch(draft(draftId), leaving && small ? { ...init, keepalive: true } : init));
}

/** Ask for the answer to be read (turned into text, then into details). Returns at once; poll readDraft for progress. */
export async function processDraft(draftId: string): Promise<Draft> {
  return camelize(await apiFetch(`${draft(draftId)}/process`, send("POST")));
}

export async function answerFollowUp(
  draftId: string,
  questionId: string,
  input: { choice: "answer" | "skip" | "unknown"; answer?: string },
): Promise<Draft> {
  return camelize(await apiFetch(`${draft(draftId)}/questions/${encodeURIComponent(questionId)}`, send("POST", input)));
}

export async function submitDraft(draftId: string, revision: number, resume: ResumeUpload | null): Promise<SubmitResult> {
  return camelize(await apiFetch(`${draft(draftId)}/submit`, send("POST", { revision, confirm: true, resume })));
}

// Recordings

export async function announceMedia(
  draftId: string,
  input: { kind: MediaKind; contentType: string; bytes: number; durationMs: number },
): Promise<Media> {
  return camelize(await apiFetch(`${draft(draftId)}/media`, send("POST", input)));
}

/** One part of a recording, as raw bytes. Sending a part again replaces it; 409 part_out_of_order says which is next. */
export async function sendPart(draftId: string, mediaId: string, index: number, part: Blob, signal?: AbortSignal): Promise<Media> {
  const response = await apiResponse(`${draft(draftId)}/media/${mediaId}/parts/${index}`, {
    method: "PUT",
    body: part,
    headers: { "Content-Type": "application/octet-stream" },
    signal,
  });
  return camelize(await response.json());
}

export async function completeMedia(draftId: string, mediaId: string): Promise<Media> {
  return camelize(await apiFetch(`${draft(draftId)}/media/${mediaId}/complete`, send("POST")));
}

/** Cancel an upload or delete a recording made for an application that hasn't been submitted. */
export async function deleteMedia(draftId: string, mediaId: string): Promise<void> {
  await apiFetch(`${draft(draftId)}/media/${mediaId}`, send("DELETE"));
}

/** Where the candidate's own recording is read from (services/recordings.ts reads it, range by range). */
export function myRecordingPath(mediaId: string): string {
  return `/candidate/media/${mediaId}`;
}

// After submitting

const application = (applicationId: string) => `/candidate/applications/${encodeURIComponent(applicationId)}`;

export async function mySubmission(applicationId: string): Promise<Submission> {
  return camelize(await apiFetch(`${application(applicationId)}/submission`));
}

export async function withdrawApplication(applicationId: string): Promise<Submission> {
  return camelize(await apiFetch(`${application(applicationId)}/withdraw`, send("POST")));
}

export async function deleteMyRecording(applicationId: string): Promise<Submission> {
  return camelize(await apiFetch(`${application(applicationId)}/recording`, send("DELETE")));
}

/** Answer a hiring team's request to open the recording. Approving needs sharingConsent, asked there and then. */
export async function decideRecordingRequest(requestId: string, approve: boolean, sharingConsent: boolean): Promise<Submission> {
  return camelize(await apiFetch(`/candidate/recording-requests/${requestId}/decision`, send("POST", { approve, sharingConsent })));
}

export async function revokeRecordingAccess(requestId: string): Promise<Submission> {
  return camelize(await apiFetch(`/candidate/recording-requests/${requestId}/revoke`, send("POST")));
}

// The candidate's own career profile

export async function careerProfile(): Promise<CareerProfile> {
  return camelize(await apiFetch("/candidate/career-profile"));
}

export async function saveCareerProfile(revision: number, experiences: StatementChange[], skills: string[]): Promise<CareerProfile> {
  return camelize(await apiFetch("/candidate/career-profile", send("PUT", { revision, experiences, skills })));
}

export async function deleteCareerProfile(): Promise<void> {
  await apiFetch("/candidate/career-profile", send("DELETE"));
}
