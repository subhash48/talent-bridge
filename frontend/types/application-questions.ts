// The questions an employer sets for a job's video applications (backend: api/application_questions.py). snake_case
// where they travel inside an assistant job draft (types/assistant.ts), camelCase everywhere else, as the services
// return them.

export type QuestionSource = "library" | "bobby" | "custom";

/** One question as it is edited and saved. A new one has no id until it is saved. */
export type QuestionItem = {
  id?: string;
  prompt: string;
  required: boolean;
  source: QuestionSource;
  libraryKey?: string | null;
};

/** The same, as an assistant job draft carries it. */
export type DraftQuestion = { id?: string; prompt: string; required: boolean; source: QuestionSource; library_key?: string | null };

export type QuestionSet = {
  jobId: string;
  enabled: boolean;
  version: number;
  questions: (QuestionItem & { id: string })[];
  requirements: string[];
  updatedAt: string | null;
};

export type Issue = { code: string; severity: "blocked" | "warning"; message: string };

export type CheckResult = { ok: boolean; questions: { index: number; issues: Issue[] }[]; set: Issue[] };

export type LibraryQuestion = { key: string; prompt: string; category: string; categoryLabel: string };

export type QuestionLibrary = {
  enabled: boolean;
  library: LibraryQuestion[];
  recommendedMin: number;
  recommendedMax: number;
  maxQuestions: number;
  maxLength: number;
  answerSeconds: number;
};

export type Suggestion = { prompt: string; why: string; source: QuestionSource; libraryKey: string | null };
export type Suggestions = { suggestions: Suggestion[]; by: "ai" | "rules" };

export type SuggestInput = {
  title: string;
  requirements?: string[];
  summary?: string | null;
  shift?: string | null;
  workDays?: string[];
  existing?: string[];
};
