// Editing a job's application questions: moving, adding and checking them before the API's safeguards see them.
// The API decides what may be asked (services/questions/guard.py); these only keep the editor honest about length,
// count and duplicates as the employer types. Run with `npm test` (tests/application-questions.test.mjs).

import type { DraftQuestion, Issue, QuestionItem } from "@/types/application-questions";

export const MIN_LENGTH = 10;
export const MAX_LENGTH = 300;

/** The list with item `index` moved one place up (-1) or down (+1). Out of range: the same list. */
export function move<T>(items: readonly T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Folded for comparing: case, spacing and punctuation don't make two questions different. */
export function folded(prompt: string): string {
  return prompt.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Adds a question unless the same one is already there. */
export function addQuestion(items: readonly QuestionItem[], item: QuestionItem): QuestionItem[] {
  const prompt = item.prompt.trim().replace(/\s+/g, " ");
  if (!prompt || items.some((each) => folded(each.prompt) === folded(prompt))) return [...items];
  return [...items, { ...item, prompt }];
}

/** What the editor can say about one question before the API is asked: too short or too long. */
export function localIssues(prompt: string): Issue[] {
  const length = prompt.trim().length;
  if (length < MIN_LENGTH) return [{ code: "too_short", severity: "blocked", message: "Write the whole question." }];
  if (length > MAX_LENGTH) return [{ code: "too_long", severity: "blocked", message: `Keep it under ${MAX_LENGTH} characters.` }];
  return [];
}

/** The advice on how many questions: 3 to 5 keeps it to a few minutes for the applicant. */
export function countAdvice(count: number, low: number, high: number, max: number, answerSeconds: number): string {
  const minutes = Math.max(1, Math.round((count * answerSeconds) / 60));
  if (count === 0) return `Add ${low} to ${high} questions. Applicants answer each one in a video of up to ${answerSeconds} seconds.`;
  if (count > max) return `Up to ${max} questions. Take some out.`;
  if (count < low) return `${count} ${count === 1 ? "question" : "questions"}. ${low} to ${high} usually tells you enough.`;
  if (count > high) return `${count} questions, up to ${minutes} minutes of answers. ${low} to ${high} is easier for applicants.`;
  return `${count} questions, up to ${minutes} ${minutes === 1 ? "minute" : "minutes"} of answers.`;
}

/** From an assistant job draft's questions (snake_case) to the editor's, and back. */
export function fromDraft(items: readonly DraftQuestion[] | undefined): QuestionItem[] {
  return (items ?? []).map((item) => ({ id: item.id, prompt: item.prompt, required: item.required, source: item.source, libraryKey: item.library_key ?? null }));
}

export function toDraft(items: readonly QuestionItem[]): DraftQuestion[] {
  return items.map((item) => ({
    ...(item.id ? { id: item.id } : {}),
    prompt: item.prompt.trim(),
    required: item.required,
    source: item.source,
    library_key: item.libraryKey ?? null,
  }));
}

/** The problems the API returned with 422 questions_refused, as one message per line. */
export function refusalLines(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  return details
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const { message, field } = item as { message?: unknown; field?: unknown };
      if (typeof message !== "string") return null;
      const index = typeof field === "string" ? /^questions\.(\d+)\./.exec(field)?.[1] : undefined;
      return index !== undefined ? `Question ${Number(index) + 1}: ${message}` : message;
    })
    .filter((line): line is string => line !== null);
}
