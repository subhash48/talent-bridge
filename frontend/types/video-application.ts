import type { Weekday } from "@/lib/days";
import type { AIAvailability, Media, MediaKind, Method, Processing, Quote, Transcript } from "@/types/intake";

// Applying on video to an employer's questions (backend: api/video_apply.py, schemas/video_apply.py), signed in or as
// a guest. What was said (the transcript), what was read from it (extracted) and the candidate's own wording (edited)
// are always kept apart: the page never shows their wording as a quote.

export type VideoLimits = {
  answerSeconds: number;
  moreTimeSeconds: number;
  countdownSeconds: number;
  maxVideoBytes: number;
  maxAudioBytes: number;
  partBytes: number;
  videoTypes: string[];
  audioTypes: string[];
  draftDays: number;
  recordingDays: number;
};

export type QuestionPreview = { id: string; prompt: string; required: boolean; position: number };

export type Fact = {
  id: string;
  kind: "skill" | "experience" | "qualification" | "availability" | "other";
  value: string;
  quote: Quote | null;
  removed: boolean;
};

/** What was read from one answer. Every part of it is in the transcript; `unsupported` counts what was dropped. */
export type Extracted = {
  answer: string | null;
  quote: Quote | null;
  addresses: "yes" | "partly" | "no";
  missing: string[];
  facts: Fact[];
  unsupported: number;
};

/** The candidate's own wording. `material`: it says something the recording doesn't (a candidate-provided clarification). */
export type Edit = { text: string; material: boolean; at: string };

export type VideoAnswer = {
  id: string;
  prompt: string;
  required: boolean;
  position: number;
  media: Media[];
  durationMs: number | null;
  processing: Processing;
  processingCode: string | null;
  processingMessage: string | null;
  transcript: Transcript | null;
  extracted: Extracted | null;
  edited: Edit | null;
  written: string | null;
  answered: boolean;
};

export type AccommodationType = "more_time" | "camera_off" | "written" | "other";
export type Accommodation = { types: AccommodationType[]; note: string | null; requestedAt: string | null };

export type VideoDraft = {
  id: string;
  jobId: string;
  jobTitle: string;
  company: string | null;
  status: "open" | "submitted";
  revision: number;
  method: Method;
  guest: boolean;
  consentVersion: string | null;
  recordingConsent: boolean;
  processingConsent: boolean;
  contact: {
    fullName: string | null;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    phone: string | null;
    availability: Weekday[];
  };
  questionVersion: number;
  questions: VideoAnswer[];
  limits: VideoLimits;
  accommodation: Accommodation | null;
  workDays: Weekday[];
  missing: string[];
  canSubmit: boolean;
  ai: AIAvailability;
  applicationId: string | null;
  expiresAt: string | null;
  updatedAt: string | null;
};

export type VideoState = {
  offered: boolean;
  jobId: string;
  jobTitle: string;
  company: string;
  questions: QuestionPreview[];
  limits: VideoLimits;
  consentVersion: string;
  workDays: Weekday[];
  applicant: { fullName: string; firstName: string | null; lastName: string | null; email: string; phone: string | null } | null;
  applied: boolean;
  applicationId: string | null;
  draft: VideoDraft | null;
};

export type StartInput = {
  processingConsent: boolean;
  recordingConsent: boolean;
  phone: string;
  availability: Weekday[];
  /** An adjustment asked for from the start: with written answers, nothing is recorded. */
  accommodation?: { types: AccommodationType[]; note: string | null };
};

export type GuestStartInput = StartInput & { firstName: string; lastName: string; email: string };

export type AnswerChange = {
  id: string;
  editedText?: string;
  clearEdit?: boolean;
  removeFacts?: string[];
  restoreFacts?: string[];
  written?: string;
};

export type VideoChanges = {
  firstName?: string;
  lastName?: string;
  phone?: string;
  availability?: Weekday[];
  answers?: AnswerChange[];
  accommodation?: { types: AccommodationType[]; note: string | null };
  recordingConsent?: boolean;
};

// Voluntary self-identification, sent once with the application. It goes to the candidate's own answers, never to
// the employer: no view, order, score or AI context reads it (backend: services/video_apply/submit.py).

export type Gender = "female" | "male" | "non_binary" | "another_identity" | "prefer_not_to_say";
export type VeteranStatus = "protected_veteran" | "not_protected_veteran" | "prefer_not_to_say";
export type RaceEthnicity =
  | "american_indian_alaska_native"
  | "asian"
  | "black"
  | "hispanic_latino"
  | "middle_eastern_north_african"
  | "native_hawaiian_pacific_islander"
  | "white"
  | "multiracial"
  | "another_identity"
  | "prefer_not_to_say";
export type SelfIdentification = { gender?: Gender; veteranStatus?: VeteranStatus; raceEthnicity?: RaceEthnicity };

export type VideoSubmitResult = {
  status: "submitted" | "already_submitted";
  applicationId: string;
  jobTitle: string;
  company: string | null;
  portalLink: "invitation_sent" | "sign_in_link_sent" | "unavailable" | null;
  email: string | null;
};

// What the hiring team reads

export type EvidenceStatus = "evidence_provided" | "partial_evidence" | "not_mentioned" | "requires_clarification";

export type EvidenceExcerpt = { questionId: string; text: string; startMs: number | null; endMs: number | null };

export type QuestionEvidence = {
  id: string;
  prompt: string;
  required: boolean;
  position: number;
  status: EvidenceStatus;
  statusReason: string;
  answer: string | null;
  answerSource: "ai_extracted" | "transcript" | "written" | "none";
  excerpt: EvidenceExcerpt | null;
  facts: Fact[];
  missing: string[];
  clarification: string | null;
  clarificationMaterial: boolean;
  transcript: Transcript | null;
  mediaId: string | null;
  mediaKind: MediaKind | null;
  durationMs: number | null;
};

export type RequirementEvidence = {
  requirement: string;
  status: EvidenceStatus;
  statusReason: string;
  excerpt: EvidenceExcerpt | null;
  clarification: string | null;
};

export type VideoAnswers = {
  applicationId: string;
  jobId: string;
  questionVersion: number;
  method: Method;
  submittedAt: string;
  shortlisted: boolean;
  accommodation: Accommodation | null;
  questions: QuestionEvidence[];
  requirements: RequirementEvidence[];
  recording: { state: string; why: string; canRequest: boolean; canPlay: boolean; expiresAt: string | null };
  notice: string;
  redacted: boolean;
};
