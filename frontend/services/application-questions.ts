import { camelize, snakeize } from "@/lib/case";
import { apiFetch } from "@/services/api";
import type { CheckResult, QuestionItem, QuestionLibrary, QuestionSet, SuggestInput, Suggestions } from "@/types/application-questions";
import type { VideoAnswers } from "@/types/video-application";

// A job's application questions and what the hiring team reads of the answers, from the employer's own workspace.
// Another company's job or application answers 404. While video applications are switched off for the service, the
// library says enabled: false and saving answers 503 video_applications_off.

const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(snakeize(body)) }) });

export async function questionLibrary(): Promise<QuestionLibrary> {
  return camelize(await apiFetch("/application-questions/library"));
}

/** Every problem the safeguards find, per question and for the list. ok false: something can't be saved. */
export async function checkQuestions(prompts: string[]): Promise<CheckResult> {
  return camelize(await apiFetch("/application-questions/check", send("POST", { questions: prompts })));
}

/** Bobby's suggestions for a job, already through the safeguards. */
export async function suggestQuestions(input: SuggestInput): Promise<Suggestions> {
  return camelize(await apiFetch("/application-questions/suggest", send("POST", input)));
}

export async function jobQuestions(jobId: string): Promise<QuestionSet> {
  return camelize(await apiFetch(`/jobs/${encodeURIComponent(jobId)}/application-questions`));
}

/** Save the next version. Applications already started keep the version they started with. 422 questions_refused. */
export async function saveJobQuestions(jobId: string, questions: QuestionItem[], requirements?: string[]): Promise<QuestionSet> {
  return camelize(await apiFetch(`/jobs/${encodeURIComponent(jobId)}/application-questions`, send("PUT", { questions, requirements })));
}

/** A video application as the hiring team reads it: statuses in words, passages and when they were said. */
export async function videoAnswers(applicationId: string): Promise<VideoAnswers> {
  return camelize(await apiFetch(`/applications/${encodeURIComponent(applicationId)}/video-answers`));
}

/** Where one question's recording is played from, once the candidate has agreed (the API checks every range). */
export function questionRecordingPath(applicationId: string, mediaId: string): string {
  return `/applications/${encodeURIComponent(applicationId)}/recording?media=${encodeURIComponent(mediaId)}`;
}
