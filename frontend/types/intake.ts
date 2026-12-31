// Applying by describing your experience: the candidate's side (camelCase; the API's shapes are
// backend/app/schemas/intake.py). Nothing here names where a recording is kept, and nothing rates the candidate.

import type { Weekday } from "@/lib/days";

export type Method = "video" | "voice" | "text";
export type Processing = "idle" | "transcribing" | "extracting" | "ready" | "needs_input" | "failed";
export type MediaKind = "video" | "audio";

/** The details of one work example, in the order they are shown. */
export const STATEMENT_FIELDS = ["title", "role", "employer", "period", "context", "action", "outcome", "metric", "artifactUrl"] as const;
export type StatementField = (typeof STATEMENT_FIELDS)[number];

/** Whose words a detail is: said in the answer, a reply to a follow-up question, typed in while reviewing, or the profile. */
export type FieldSource = "answer" | "clarification" | "candidate" | "profile";

export type FieldValue = { value: string | null; source: FieldSource; edited: boolean; original: string | null };

export type Quote = { text: string; start: number; end: number; startMs: number | null; endMs: number | null };

export type Statement = {
  id: string;
  origin: "extracted" | "candidate" | "profile";
  include: boolean;
  quote: Quote | null;
  fields: Partial<Record<StatementField, FieldValue>>;
  tools: { value: string[]; source: FieldSource; edited: boolean; original: string[] | null };
  ownership: "individual" | "team" | "unknown";
  gaps: string[];
  corrected: string[];
  /** The candidate has changed it on the review page: included it, left it out or edited a detail. */
  changed?: boolean;
};

export type FollowUpQuestion = { id: string; statementId: string; about: string; question: string; number: number; of: number };
export type Answered = { question: string; answer: string; statementId: string };

export type Media = {
  id: string;
  kind: MediaKind;
  status: "uploading" | "ready" | "rejected" | "deleted";
  contentType: string;
  declaredBytes: number;
  receivedBytes: number;
  /** How many parts have arrived, which is also the index of the next one to send. */
  parts: number;
  partBytes: number;
  partsExpected: number;
  durationMs: number | null;
  rejectedReason: string | null;
};

export type Transcript = { text: string; segments: { text: string; startMs: number; endMs: number }[]; durationMs: number | null; language: string | null };

export type Contact = { phone: string | null; phoneConsent: boolean; linkedinUrl: string | null; availability: Weekday[] };

export type AIAvailability = { transcription: boolean; extraction: boolean };

export type Limits = {
  maxSeconds: number;
  maxVideoBytes: number;
  maxAudioBytes: number;
  partBytes: number;
  answerCharacters: number;
  videoTypes: string[];
  audioTypes: string[];
  draftDays: number;
  recordingDays: number;
};

export type Draft = {
  id: string;
  jobId: string;
  jobTitle: string;
  company: string | null;
  status: "open" | "submitted";
  method: Method | null;
  revision: number;
  consentVersion: string | null;
  recordingConsent: boolean;
  processingConsent: boolean;
  answerText: string | null;
  transcript: Transcript | null;
  statements: Statement[];
  skills: string[];
  question: FollowUpQuestion | null;
  questionsTotal: number;
  questionsDone: number;
  answered: Answered[];
  processing: Processing;
  processingCode: string | null;
  processingMessage: string | null;
  media: Media[];
  contact: Contact;
  workDays: Weekday[];
  canSubmit: boolean;
  /** What is still needed before submitting, in words. */
  missing: string[];
  ai: AIAvailability;
  /** Read by a local stand-in, not a hosted model (development and tests only). */
  fixture: boolean;
  /** Details a model proposed that the answer didn't carry, and so were dropped. */
  unsupported: number;
  applicationId: string | null;
  expiresAt: string;
  updatedAt: string;
};

export type IntakeState = {
  /** This job takes applications made by describing your experience. */
  offered: boolean;
  /** ...and this candidate can start one: they haven't applied to it yet. */
  available: boolean;
  reason: string | null;
  jobId: string;
  jobTitle: string;
  company: string | null;
  applied: boolean;
  /** They applied and then withdrew. */
  withdrawn: boolean;
  applicationId: string | null;
  draft: Draft | null;
  limits: Limits;
  consentVersion: string;
  ai: AIAvailability;
  workDays: Weekday[];
  profileExamples: number;
};

/** One example as the candidate leaves it. A field left out keeps its value; null clears it. */
export type StatementChange = {
  id?: string;
  include?: boolean;
  remove?: boolean;
  fields?: Partial<Record<StatementField, string | null>>;
  tools?: string[];
};

/** How a save is sent. leaving: the page is being hidden or closed, so the browser is asked to finish it afterwards. */
export type SaveOptions = { leaving?: boolean };

export type DraftChanges = {
  method?: Method;
  recordingConsent?: boolean;
  answerText?: string;
  statements?: StatementChange[];
  skills?: string[];
  contact?: Contact;
};

export type SubmitResult = { status: "submitted" | "already_submitted"; applicationId: string; jobTitle: string; company: string | null };

// After submitting

export type Recording = {
  exists: boolean;
  kinds: MediaKind[];
  mediaId: string | null;
  durationMs: number | null;
  expiresAt: string | null;
  deletedAt: string | null;
  onHold: boolean;
};

export type AccessRequest = {
  id: string;
  status: "requested" | "approved" | "declined" | "revoked" | "expired";
  requestedAt: string;
  requestedBy: string | null;
  company: string | null;
  reason: string | null;
  decidedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
};

export type Submission = {
  applicationId: string;
  jobTitle: string;
  company: string | null;
  /** False for an application made with a résumé, which has no submission to show. */
  guided: boolean;
  version: number | null;
  method: Method | null;
  submittedAt: string | null;
  sourceText: string | null;
  statements: Statement[];
  skills: string[];
  answered: Answered[];
  recording: Recording;
  access: AccessRequest[];
  withdrawnAt: string | null;
  canWithdraw: boolean;
  redacted: boolean;
  fixture: boolean;
  sharingConsentVersion: string;
  grantDays: number;
  /** questions: an application that answered the employer's questions on video, one answer each. */
  mode?: "guided" | "questions";
  questions?: SubmittedAnswer[];
};

/** One of the employer's questions, as the candidate answered it. Their own wording, when they changed what was read, is kept apart. */
export type SubmittedAnswer = { id: string; prompt: string; transcript: string | null; answer: string | null; edited: string | null; written: string | null };

export type CareerProfile = { experiences: Statement[]; skills: string[]; revision: number; updatedAt: string | null };
