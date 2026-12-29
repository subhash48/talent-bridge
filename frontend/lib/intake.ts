// Applying by describing your experience: the rules the candidate's pages share (which step a draft is at, what
// each detail is called, where a detail came from). No React and no network, so `npm test` covers it
// (tests/intake.test.mjs).

import type { Draft, FieldSource, FieldValue, Method, Statement, StatementChange, StatementField } from "@/types/intake";

export const METHODS: { value: Method; label: string; detail: (minutes: number) => string }[] = [
  { value: "video", label: "Record a short video", detail: (minutes) => `Up to ${minutes} minutes, with your camera and microphone.` },
  { value: "voice", label: "Record your voice", detail: (minutes) => `Up to ${minutes} minutes, with your microphone only.` },
  { value: "text", label: "Write your answer", detail: () => "A few paragraphs, typed here." },
];

export function methodLabel(method: Method | "resume" | null | undefined): string {
  if (method === "video") return "Video answer";
  if (method === "voice") return "Voice answer";
  if (method === "text") return "Written answer";
  return "Résumé";
}

/** What each detail of a work example is called on the candidate's pages, in the order shown. */
export const FIELD_LABELS: Record<StatementField, { label: string; hint: string; long?: boolean }> = {
  title: { label: "What it was", hint: "A project, a responsibility or a piece of work, in a few words." },
  role: { label: "Your role", hint: "Your job title or the part you played." },
  employer: { label: "Where", hint: "The employer, client or setting. Leave blank if you'd rather not say." },
  period: { label: "When", hint: "Roughly is fine: 2023 to 2024." },
  context: { label: "The situation", hint: "What was going on, and what needed doing.", long: true },
  action: { label: "What you did yourself", hint: "Your own part, even if a team did the rest.", long: true },
  outcome: { label: "What came of it", hint: "The result, in your words. Leave blank if there isn't one to share.", long: true },
  metric: { label: "How it was measured", hint: "Only if you know and can share it. Never guess a number." },
  artifactUrl: { label: "Link to the work", hint: "Optional: something public that shows it, such as a repository or an article." },
};

const SOURCE_LABELS: Record<FieldSource, string> = {
  answer: "From your answer",
  clarification: "From your reply to a follow-up",
  candidate: "Added by you",
  profile: "From your career profile",
};

/** Whose words a detail is, as a short tag. A detail the candidate changed says so, and keeps what was read. */
export function provenance(field: Pick<FieldValue, "source" | "edited"> | undefined): string | null {
  if (!field) return null;
  return field.edited ? "Edited by you" : SOURCE_LABELS[field.source];
}

const GAP_NOTES: Record<string, string> = {
  personal_contribution: "This doesn't say which part you did yourself. Add it under \u201cWhat you did yourself\u201d, or leave it: nothing is assumed either way.",
  measurement: "This mentions a result but not how it was measured. Add that if you know it and can share it. Leave it blank if it's confidential.",
};

export function gapNote(code: string): string {
  return GAP_NOTES[code] ?? "Something here isn't stated. You can add it, or leave it as it is.";
}

export type Step = "answer" | "reading" | "question" | "review" | "done";

/** A few sentences: the least the API accepts as an answer (backend/app/services/intake/drafts.py MIN_ANSWER). */
export const MIN_ANSWER = 40;

export function hasAnswer(draft: Pick<Draft, "transcript" | "answerText">): boolean {
  return Boolean(draft.transcript?.text?.trim()) || (draft.answerText ?? "").trim().length >= MIN_ANSWER;
}

/**
 * Which step the page shows for a draft, so a refresh, another tab or a second visit lands where the person left
 * off. `manual`: they chose to fill the details in themselves instead of answering first.
 */
export function stepOf(draft: Draft, manual = false): Step {
  if (draft.status === "submitted") return "done";
  if (draft.processing === "transcribing" || draft.processing === "extracting") return "reading";
  if (draft.question) return "question";
  // An example from the career profile arrives included or left out by how it relates to the job: only one the
  // candidate has changed since says they reached the details.
  const examples = draft.statements.some((statement) => statement.origin !== "profile" || statement.touched === true || statement.corrected.length > 0);
  const read = draft.processing !== "idle";
  if (manual || examples || (hasAnswer(draft) && read)) return "review";
  return "answer";
}

/** The audio recording that is attached and ready (the part that is turned into text). */
export function readyRecording(draft: Pick<Draft, "media">, kind: "audio" | "video" = "audio") {
  return draft.media.find((item) => item.kind === kind && item.status === "ready") ?? null;
}

/**
 * One example's change as the API takes it. `include` is always sent: the API reads a change without it as
 * "include this example", which would quietly bring back one the candidate had left out.
 */
export function changeFor(statement: Pick<Statement, "id" | "include">, edits: Omit<StatementChange, "id">): StatementChange {
  return { id: statement.id, include: edits.include ?? statement.include, ...(edits.remove ? { remove: true } : {}), ...(edits.fields ? { fields: edits.fields } : {}), ...(edits.tools ? { tools: edits.tools } : {}) };
}

/** What the page holds of one example that hasn't been saved: typed text per detail, tools as typed, include. */
type PendingEdit = { include?: boolean; fields?: Partial<Record<StatementField, string>>; tools?: string };

/**
 * The career profile as it should be after saving: every example that is kept, with only the details that were
 * changed (a blank one is cleared). The API replaces the profile with exactly this list, so an example that
 * isn't in it is removed.
 */
export function profileChanges(kept: Pick<Statement, "id">[], edits: Record<string, PendingEdit>): StatementChange[] {
  return kept.map(({ id }) => {
    const edit = edits[id];
    const fields = edit?.fields ? Object.fromEntries(Object.entries(edit.fields).map(([name, value]) => [name, value.trim() || null])) : undefined;
    return { id, ...(fields ? { fields } : {}), ...(edit?.tools === undefined ? {} : { tools: listOf(edit.tools, 12) }) };
  });
}

/** "Redis, Postgres ,  Kafka" -> ["Redis", "Postgres", "Kafka"], without repeats (case kept, compared without). */
export function listOf(text: string, most = 30): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const item = part.trim().replace(/\s+/g, " ");
    if (!item || seen.has(item.toLowerCase())) continue;
    seen.add(item.toLowerCase());
    out.push(item);
    if (out.length === most) break;
  }
  return out;
}

/** The line that names an example in a list: its title, else the start of what was said. */
export function exampleTitle(statement: Pick<Statement, "fields" | "quote">): string {
  const value = (name: StatementField) => statement.fields[name]?.value?.trim() || "";
  return value("title") || value("outcome") || value("action") || statement.quote?.text || "Work example";
}
