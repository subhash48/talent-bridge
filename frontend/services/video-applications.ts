import { camelize, snakeize } from "@/lib/case";
import { ApiError, apiFetch, apiResponse } from "@/services/api";
import type { Media, MediaKind } from "@/types/intake";
import type {
  GuestStartInput,
  SelfIdentification,
  StartInput,
  VideoChanges,
  VideoDraft,
  VideoState,
  VideoSubmitResult,
} from "@/types/video-application";

// Applying on video to an employer's questions. The same calls serve two kinds of applicant:
//
//   signed in   /candidate/...  with the account's own sign-in, like every portal call
//   a guest     /careers/...    with the token their start returned, in the X-Application-Token header
//
// The API answers 404 for anyone else's draft or recording, as if it didn't exist. Recordings go up in parts and
// come back in ranges; there is never a link to one.

export const TOKEN_HEADER = "X-Application-Token";

/** Who is applying: signed in, or a guest holding their draft's token. */
export type Applicant = { kind: "candidate" } | { kind: "guest"; token: string };

const base = (who: Applicant) => (who.kind === "guest" ? "/careers" : "/candidate");
const headers = (who: Applicant): Record<string, string> => (who.kind === "guest" ? { [TOKEN_HEADER]: who.token } : {});
const send = (who: Applicant, method: string, body?: unknown): RequestInit => ({
  method,
  headers: headers(who),
  ...(body === undefined ? {} : { body: JSON.stringify(snakeize(body)) }),
});
const draftPath = (who: Applicant, draftId: string) => `${base(who)}/video-applications/${encodeURIComponent(draftId)}`;
const jobPath = (who: Applicant | null, jobId: string) => `${who ? base(who) : "/careers"}/jobs/${encodeURIComponent(jobId)}/video-application`;

/**
 * Whether this job takes video applications, its questions and limits (shown before anything is recorded) and,
 * signed in, the application in progress. Null when it can't be read: the résumé form opens as it always has.
 */
export async function videoState(jobId: string, signedIn: boolean): Promise<VideoState | null> {
  try {
    return camelize(await apiFetch(jobPath(signedIn ? { kind: "candidate" } : null, jobId)));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

export async function startSignedIn(jobId: string, input: StartInput): Promise<VideoDraft> {
  return camelize(await apiFetch(jobPath({ kind: "candidate" }, jobId), send({ kind: "candidate" }, "POST", input)));
}

/** Start without an account. The token comes back once: keep it for this draft (lib/video-apply.ts keepToken). */
export async function startAsGuest(jobId: string, input: GuestStartInput): Promise<{ draft: VideoDraft; token: string }> {
  return camelize(await apiFetch(jobPath(null, jobId), { method: "POST", body: JSON.stringify(snakeize(input)) }));
}

export async function readVideoDraft(who: Applicant, draftId: string): Promise<VideoDraft> {
  return camelize(await apiFetch(draftPath(who, draftId), send(who, "GET")));
}

/** Save changes with the revision this page last read. 409 stale_draft: another tab saved since. */
export async function saveVideoDraft(who: Applicant, draftId: string, revision: number, changes: VideoChanges): Promise<VideoDraft> {
  return camelize(await apiFetch(draftPath(who, draftId), send(who, "PATCH", { revision, ...changes })));
}

export async function announceAnswer(
  who: Applicant,
  draftId: string,
  questionId: string,
  input: { kind: MediaKind; contentType: string; bytes: number; durationMs: number },
): Promise<Media> {
  return camelize(await apiFetch(`${draftPath(who, draftId)}/answers/${encodeURIComponent(questionId)}/media`, send(who, "POST", input)));
}

export async function sendAnswerPart(who: Applicant, draftId: string, mediaId: string, index: number, part: Blob, signal?: AbortSignal): Promise<Media> {
  const response = await apiResponse(`${draftPath(who, draftId)}/media/${encodeURIComponent(mediaId)}/parts/${index}`, {
    method: "PUT",
    body: part,
    headers: { ...headers(who), "Content-Type": "application/octet-stream" },
    signal,
  });
  return camelize(await response.json());
}

/** Finish an upload. Once the sound is up the answer is read after this returns: poll readVideoDraft. */
export async function completeAnswer(who: Applicant, draftId: string, mediaId: string): Promise<VideoDraft> {
  return camelize(await apiFetch(`${draftPath(who, draftId)}/media/${encodeURIComponent(mediaId)}/complete`, send(who, "POST")));
}

/** Delete one answer's recording to record it again. */
export async function deleteAnswer(who: Applicant, draftId: string, questionId: string): Promise<VideoDraft> {
  return camelize(await apiFetch(`${draftPath(who, draftId)}/answers/${encodeURIComponent(questionId)}`, send(who, "DELETE")));
}

/** Read an answer again, after a failure or when no model was available. */
export async function readAnswerAgain(who: Applicant, draftId: string, questionId: string): Promise<VideoDraft> {
  return camelize(await apiFetch(`${draftPath(who, draftId)}/answers/${encodeURIComponent(questionId)}/process`, send(who, "POST")));
}

/**
 * Send the application. `agreed`: the one tick that they agree to the terms and the privacy policy and that their
 * answers are accurate. The optional self-identification goes with it, to their own answers only.
 */
export async function submitVideoDraft(
  who: Applicant,
  draftId: string,
  revision: number,
  { agreed, selfIdentification }: { agreed: boolean; selfIdentification: SelfIdentification | null },
): Promise<VideoSubmitResult> {
  const body = { revision, confirmed: agreed, termsAccepted: agreed, ...(selfIdentification ? { selfIdentification } : {}) };
  return camelize(await apiFetch(`${draftPath(who, draftId)}/submit`, send(who, "POST", body)));
}

/** Where one of this application's own recordings is read from, and the headers to read it with. */
export function answerRecording(who: Applicant, draftId: string, mediaId: string): { path: string; headers: Record<string, string> } {
  return { path: `${draftPath(who, draftId)}/media/${encodeURIComponent(mediaId)}`, headers: headers(who) };
}
