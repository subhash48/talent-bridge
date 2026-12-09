// A candidate's own career workspace and the Career Copilot, as the app uses them (camelCase). The API's
// snake_case shapes (backend/app/schemas/career.py and copilot.py) are converted by lib/case.camelize.

import type { CareerJob, JobOrigin } from "@/types/careers";

export type JobRef = { jobId: string; origin: JobOrigin };

export type PortalResume = {
  id: string;
  purpose: "application" | "library";
  label: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  readable: boolean;
  createdAt: string;
  sentTo: string | null;
};

export type SavedJobItem = { jobId: string; origin: JobOrigin; savedAt: string; job: CareerJob | null };

export type AlertQuery = {
  q?: string | null;
  location?: string | null;
  arrangement?: string[];
  type?: string[];
  salary?: string | null;
  source?: string | null;
};

export type JobAlert = {
  id: string;
  name: string;
  query: AlertQuery;
  active: boolean;
  lastCheckedAt: string;
  createdAt: string;
  newMatches: number;
  latest: CareerJob[];
};

export type TrackedStatus = "planning" | "applied" | "interviewing" | "offer" | "closed";

export type TrackedItem = {
  id: string;
  company: string;
  title: string;
  url: string | null;
  status: TrackedStatus;
  appliedOn: string | null;
  interviewAt: string | null;
  nextAction: string | null;
  nextActionOn: string | null;
  followUpOn: string | null;
  notes: string | null;
  jobId: string | null;
  origin: JobOrigin | null;
  createdAt: string;
  updatedAt: string;
  statusSource: "you";
};

export type HirvelloTracked = {
  applicationId: string;
  company: string;
  title: string;
  stageLabel: string;
  status: "active" | "inactive" | "no_longer_considered";
  appliedAt: string;
  updatedAt: string;
  nextInterviewAt: string | null;
  statusSource: "employer";
};

export type Tracker = { hirvello: HirvelloTracked[]; recorded: TrackedItem[]; reminders: string[] };

export type TrackedInput = {
  company: string;
  title: string;
  url?: string | null;
  status?: TrackedStatus;
  appliedOn?: string | null;
  interviewAt?: string | null;
  nextAction?: string | null;
  nextActionOn?: string | null;
  followUpOn?: string | null;
  notes?: string | null;
  job?: JobRef | null;
};

// The Career Copilot

export type EvidenceStatus = "evidenced" | "partially_evidenced" | "related" | "needs_verification" | "not_evidenced";

export type EvidenceItem = {
  quote: string;
  section: string;
  context: string;
  contextLabel: string;
  term: string;
  match: "exact" | "related" | "alternative";
  entry: string | null;
  dates: string | null;
  relatedTo: string | null;
};

export type CriterionResult = {
  id: string;
  label: string;
  importance: "required" | "preferred";
  category: string;
  status: EvidenceStatus;
  explanation: string;
  yearsShown: number | null;
  strongestContext: string | null;
  evidence: EvidenceItem[];
};

export type ExperienceItem = { heading: string; kind: string; dates: string | null; shows: string[] };

export type Analysis = {
  jobTitle: string;
  company: string;
  resume: { id: string; fileName: string; label: string | null };
  requiredShown: number;
  requiredTotal: number;
  preferredShown: number;
  preferredTotal: number;
  criteria: CriterionResult[];
  relevantExperience: ExperienceItem[];
  transferable: CriterionResult[];
  projects: ExperienceItem[];
  improvements: { criterion: string; suggestion: string }[];
  clarifications: { message: string; question: string }[];
  experienceLabel: string;
  notes: string[];
};

export type ContactChannel = {
  kind: "recruiter_named" | "company_contact" | "official_apply" | "hirvello_messages";
  label: string;
  value: string;
  source: string;
  verifiedAt: string | null;
};

export type Contacts = { channels: ContactChannel[]; recruiterFound: boolean; note: string };

export type DocumentKind = "outreach_email" | "linkedin_note" | "follow_up" | "cover_letter" | "introduction";

export const DOCUMENT_KINDS: { value: DocumentKind; label: string }[] = [
  { value: "outreach_email", label: "Recruiter email" },
  { value: "linkedin_note", label: "LinkedIn note" },
  { value: "follow_up", label: "Follow-up" },
  { value: "cover_letter", label: "Cover letter" },
  { value: "introduction", label: "Introduction" },
];

export type Draft = {
  kind: DocumentKind;
  title: string;
  subject: string | null;
  body: string;
  groundedOn: string[];
  generator: "ai" | "rules";
  notes: string[];
};

export type SavedDocument = {
  id: string;
  kind: DocumentKind;
  title: string;
  body: string;
  jobId: string | null;
  origin: JobOrigin | null;
  createdAt: string;
  updatedAt: string;
};

export type Resource = { title: string; url: string; kind: "documentation" | "course" | "guide" };

export type GapItem = {
  criterion: string;
  importance: "required" | "preferred";
  status: EvidenceStatus;
  gap: "documentation" | "transferable" | "not_shown";
  gapExplanation: string;
  whatItMeans: string;
  whyItMatters: string;
  relatedShown: string[];
  resources: Resource[];
  exercises: string[];
  howToShow: string;
};

export type Gaps = { items: GapItem[]; generator: "ai" | "rules" };

export type ProjectPlan = {
  title: string;
  objective: string;
  requirements: string[];
  stack: string[];
  difficulty: "beginner" | "intermediate" | "advanced";
  effort: string;
  steps: string[];
  deliverables: string[];
  testing: string[];
  github: string[];
  interview: string[];
};

export type ProjectSuggestions = { projects: ProjectPlan[]; generator: "ai" | "rules"; note: string };

export type ProjectStatus = "saved" | "in_progress" | "completed";

export type SavedProject = {
  id: string;
  title: string;
  plan: ProjectPlan;
  status: ProjectStatus;
  stepsDone: number[];
  notes: string | null;
  jobId: string | null;
  origin: JobOrigin | null;
  createdAt: string;
  updatedAt: string;
};

export type InterviewPrep = {
  technical: string[];
  behavioral: string[];
  projectDiscussion: string[];
  questionsToAsk: string[];
  generator: "ai" | "rules";
  note: string;
};

export type PracticeFeedback = { points: string[]; generator: "ai" | "rules" };

export const STATUS_LABELS: Record<EvidenceStatus, string> = {
  evidenced: "Shown",
  partially_evidenced: "Partly shown",
  related: "Related experience",
  needs_verification: "Worth clarifying",
  not_evidenced: "Not shown",
};
