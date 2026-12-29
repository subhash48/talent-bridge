// Evidence-first review of an application in the recruiter workspace (camelCase; the API's shapes are
// backend/app/schemas/evidence.py). There is no score, rank or recommendation here: a criterion has a support level,
// which says what kind of material was found for it, and the excerpts it rests on.

export type SupportLevel = "no_information" | "mentioned_only" | "described_with_example" | "artifact_supplied" | "independently_verified";

/** Weakest kind of material to strongest. An order of kinds, never an amount. */
export const SUPPORT_LEVELS: SupportLevel[] = ["no_information", "mentioned_only", "described_with_example", "artifact_supplied", "independently_verified"];

export type VerificationMethod = "reference" | "work_sample" | "credential_check" | "artifact_review" | "other";

export type RecordingState = "none" | "deleted" | "blind" | "not_shortlisted" | "can_request" | "requested" | "approved" | "declined" | "revoked" | "expired";

export type Ownership = "individual" | "team" | "both" | "unknown";

export type EvidenceRow = {
  supportLevel: SupportLevel;
  statement: string | null;
  context: string | null;
  /** What they say they did themselves; null when it isn't stated. */
  individualAction: string | null;
  tools: string[];
  outcome: string | null;
  metric: string | null;
  ownership: Ownership;
  sourceType: string;
  sourceLabel: string;
  excerpt: string;
  spanStart: number | null;
  spanEnd: number | null;
  documentLocation: string | null;
  /** Where in the recording it was said, when there is one. */
  tStartMs: number | null;
  tEndMs: number | null;
  candidateCorrected: boolean;
  unresolvedGaps: string[];
  mappedBy: "rules" | "ai";
  match: string;
  selfReported: boolean;
};

export type Verification = { id: string; method: VerificationMethod; note: string; verifiedBy: string; verifiedAt: string; revokedAt: string | null };

export type CriterionEvidence = {
  criterionId: string;
  label: string;
  importance: string;
  supportLevel: SupportLevel;
  supportLabel: string;
  /** What the material supports, without a reviewer's verification. */
  materialLevel: SupportLevel;
  rows: EvidenceRow[];
  verifications: Verification[];
  related: string[];
};

export type FieldView = { value: string | null; source: string; sourceLabel: string; corrected: boolean; original: string | null };

export type StatementView = {
  id: string;
  summary: string;
  origin: string;
  excerpt: string | null;
  spanStart: number | null;
  spanEnd: number | null;
  tStartMs: number | null;
  tEndMs: number | null;
  fields: Record<string, FieldView>;
  tools: string[];
  toolsCorrected: boolean;
  ownership: Ownership;
  ownershipLabel: string;
  /** The outcome and how it was measured, as stated by the applicant. */
  claimedImpact: string | null;
  gaps: string[];
  followUps: { question: string; answer: string }[];
};

export type SourceView = {
  kind: "transcript" | "typed_answer" | "none";
  text: string;
  segments: { text: string; startMs: number; endMs: number }[];
  durationMs: number | null;
};

export type RecordingAccess = {
  exists: boolean;
  kind: "video" | "audio" | null;
  durationMs: number | null;
  state: RecordingState;
  why: string;
  canRequest: boolean;
  canPlay: boolean;
  requestedAt: string | null;
  expiresAt: string | null;
};

export type EvidenceDetail = {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  blindReview: boolean;
  name: string;
  method: "video" | "voice" | "text" | "resume";
  submittedAt: string | null;
  submissionVersion: number | null;
  shortlisted: boolean;
  shortlistedAt: string | null;
  shortlistedBy: string | null;
  withdrawn: boolean;
  guidedOffered: boolean;
  screened: boolean;
  criteriaVersion: number | null;
  currentVersion: number | null;
  stale: boolean;
  criteria: CriterionEvidence[];
  statements: StatementView[];
  skills: string[];
  source: SourceView;
  recording: RecordingAccess;
  fixture: boolean;
  readBy: string | null;
  redacted: boolean;
  /** Each support level and what it means, for the page's key. */
  levels: Record<SupportLevel, string>;
};

export type GuidedSetting = { available: boolean; enabled: boolean; offered: boolean; criteriaApproved: boolean };

export type CompareCell = { supportLevel: SupportLevel; supportLabel: string; excerpt: string | null; ownership: Ownership | null; gaps: string[] };

export type Comparison = {
  jobId: string;
  jobTitle: string;
  blindReview: boolean;
  criteria: { criterionId: string; label: string; importance: string }[];
  applicants: { applicationId: string; name: string; method: string; shortlisted: boolean; stale: boolean; cells: Record<string, CompareCell> }[];
  levels: Record<SupportLevel, string>;
};

export const VERIFICATION_METHODS: { value: VerificationMethod; label: string }[] = [
  { value: "reference", label: "Spoke to a reference" },
  { value: "work_sample", label: "Reviewed a work sample" },
  { value: "credential_check", label: "Checked a credential" },
  { value: "artifact_review", label: "Reviewed the artifact and who made it" },
  { value: "other", label: "Another way" },
];
