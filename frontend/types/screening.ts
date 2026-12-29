// Evidence-first screening in the recruiter workspace (camelCase; the API's shapes are backend/app/schemas/screening.py).

import type { EvidenceStatus } from "@/types/career";

export type Decision = "advance" | "hold" | "decline";

export type ScreeningCriterion = {
  id: string;
  label: string;
  importance: "required" | "preferred";
  terms: string[];
  minYears: number | null;
  category: "skill" | "experience" | "education" | "certification" | "other";
  alternatives: boolean;
  legal: boolean;
  notes: string;
};

export type ScreeningSettings = { equivalents: boolean; projects: boolean; listedCounts: boolean; candidateVisibility: boolean };

export type CriteriaVersion = {
  id: string;
  version: number;
  criteria: ScreeningCriterion[];
  settings: ScreeningSettings;
  reason: string;
  createdBy: string | null;
  createdAt: string;
};

export type CriteriaState = {
  jobId: string;
  jobTitle: string;
  blindReview: boolean;
  current: CriteriaVersion | null;
  history: CriteriaVersion[];
  draft: ScreeningCriterion[];
  refused: { text: string; reason: string }[];
};

export type ScreeningEvidence = {
  quote: string;
  source: string;
  section: string;
  context: string;
  contextLabel: string;
  term: string;
  match: string;
  entry: string | null;
  dates: string | null;
  relatedTo: string | null;
  note: string | null;
};

export type ScreeningResult = {
  criterionId: string;
  label: string;
  importance: string;
  status: EvidenceStatus;
  explanation: string;
  yearsShown: number | null;
  strongestContext: string | null;
  evidence: ScreeningEvidence[];
  override: EvidenceStatus | null;
  overrideNote: string | null;
};

export type QueueItem = {
  applicationId: string;
  name: string;
  headline: string | null;
  stage: string;
  appliedAt: string;
  assignedTo: string | null;
  assignedName: string | null;
  reviewFlag: string | null;
  screened: boolean;
  stale: boolean;
  criteria: ScreeningResult[];
  decision: Decision | null;
  openClarifications: number;
  pendingSubmissions: number;
  conflicts: number;
  /** On the shortlist: a person's decision, and nothing else sets it. */
  shortlisted: boolean;
  /** How the application was made. */
  method: "resume" | "video" | "voice" | "text";
  /** Criterion id -> the kind of support their material gives it (types/evidence.ts SupportLevel). Never an amount. */
  support: Record<string, string>;
  /** A recording exists. Whether it can be opened is the application's own answer. */
  hasRecording: boolean;
};

export type QueuePage = {
  items: QueueItem[];
  total: number;
  page: number;
  pageSize: 5 | 10 | 20;
  blindReview: boolean;
  criteriaVersion: number | null;
  explanation: string[];
  order: string;
  /** Each support level in words, for the list's key. */
  supportLevels: Record<string, string>;
  /** This job takes applications made by describing your experience. */
  guidedOffered: boolean;
};

export type QueueFilters = {
  stage: string[];
  evidenced: string[];
  missing: string[];
  /** Criterion ids the applicant described an example for (or supplied an artifact, or a reviewer verified). */
  described: string[];
  /** Only the people on the shortlist. */
  shortlisted: boolean;
  unreviewed: boolean;
  hasConflicts: boolean;
  flagged: boolean;
  assigned: "me" | "none" | "anyone" | null;
  appliedAfter: string;
  appliedBefore: string;
  available: string[];
  location: string;
  q: string;
  order: "applied" | "criteria_shown";
  pageSize: 5 | 10 | 20;
  page: number;
};

export const EMPTY_FILTERS: QueueFilters = {
  stage: [],
  evidenced: [],
  missing: [],
  described: [],
  shortlisted: false,
  unreviewed: false,
  hasConflicts: false,
  flagged: false,
  assigned: null,
  appliedAfter: "",
  appliedBefore: "",
  available: [],
  location: "",
  q: "",
  order: "applied",
  pageSize: 10,
  page: 1,
};

export type ScreeningReview = {
  id: string;
  kind: "override" | "note" | "decision";
  criterionId: string | null;
  status: EvidenceStatus | null;
  decision: Decision | null;
  note: string;
  reviewer: string | null;
  createdAt: string;
};

export type Clarification = {
  id: string;
  criterionId: string | null;
  question: string;
  askedBy: string | null;
  askedAt: string;
  answer: string | null;
  answeredAt: string | null;
  status: "open" | "answered" | "withdrawn";
};

export type Submission = {
  id: string;
  kind: "correction" | "additional";
  criterionId: string | null;
  content: string;
  status: "pending" | "accepted" | "declined";
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export type AuditEntry = { action: string; actorRole: string; actor: string | null; details: Record<string, unknown>; createdAt: string };

export type ScreeningRunInfo = {
  id: string;
  criteriaVersion: number;
  parserVersion: string;
  model: string;
  unsupportedClaims: number;
  createdAt: string;
  sources: Record<string, unknown>[];
};

export type ScreeningDetail = {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  blindReview: boolean;
  name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  headline: string | null;
  stage: string;
  appliedAt: string;
  availability: string[];
  assignedTo: string | null;
  reviewFlag: string | null;
  resumeText: string | null;
  experienceNote: string | null;
  criteriaVersion: number | null;
  currentVersion: number | null;
  results: ScreeningResult[];
  timeline: { months?: number; label?: string | null; uncertain?: boolean; overlaps?: { first: string; second: string; months: number }[]; undated?: string[] };
  conflicts: { kind: string; message: string; question: string; quotes: string[] }[];
  runs: ScreeningRunInfo[];
  reviews: ScreeningReview[];
  clarifications: Clarification[];
  submissions: Submission[];
  audit: AuditEntry[];
};

export type Teammate = { id: string; name: string };

export type ScreeningRule = { number: number; name: string; configurable: boolean; setting?: string; summary: string };

export type Identity = { name: string; email: string; phone: string | null; location: string | null };

// The candidate's view of screening on their own application.
export type CandidateScreening = {
  applicationId: string;
  visible: boolean;
  criteria: { criterionId: string; label: string; found: string[]; shown: boolean }[];
  clarifications: Clarification[];
  submissions: Submission[];
};
