import { camelize, snakeize } from "@/lib/case";
import { apiFetch } from "@/services/api";
import type { ApiCareerJobSummary, CareerJob } from "@/types/careers";
import type {
  Analysis,
  AlertQuery,
  Contacts,
  DocumentKind,
  Draft,
  Gaps,
  InterviewPrep,
  JobAlert,
  JobRef,
  PortalResume,
  PracticeFeedback,
  ProjectPlan,
  ProjectStatus,
  ProjectSuggestions,
  SavedDocument,
  SavedJobItem,
  SavedProject,
  Tracker,
  TrackedInput,
  TrackedItem,
} from "@/types/career";
import type { ResumeUpload } from "@/types/careers";
import type { PortalNotice } from "@/types/notices";
import { fromSummary } from "@/services/careers";

// The candidate's own career workspace (/candidate/resumes, saved-jobs, job-views, alerts, tracker, documents,
// projects) and the Career Copilot (/candidate/copilot/*). Everything here is the signed-in candidate's own:
// the API scopes every call to them, and no employer ever sees any of it.

const json = (body: unknown): RequestInit => ({ body: JSON.stringify(snakeize(body)) });
const post = (body: unknown): RequestInit => ({ method: "POST", ...json(body) });
const patch = (body: unknown): RequestInit => ({ method: "PATCH", ...json(body) });
const remove: RequestInit = { method: "DELETE" };

const job = (summary: ApiCareerJobSummary | null): CareerJob | null => (summary ? fromSummary(summary) : null);

// Résumés

/** Hiring teams' questions, gig messages and responses, and alert matches waiting for the candidate. */
export async function listNotices(): Promise<PortalNotice[]> {
  return camelize(await apiFetch("/candidate/notices"));
}

export async function listResumes(): Promise<PortalResume[]> {
  return camelize(await apiFetch("/candidate/resumes"));
}

export async function addResume(resume: ResumeUpload, label?: string): Promise<PortalResume> {
  return camelize(await apiFetch("/candidate/resumes", post({ label: label || null, resume })));
}

export async function renameResume(id: string, label: string): Promise<PortalResume> {
  return camelize(await apiFetch(`/candidate/resumes/${id}`, patch({ label })));
}

export async function deleteResume(id: string): Promise<void> {
  await apiFetch(`/candidate/resumes/${id}`, remove);
}

// Saved and viewed jobs

export async function listSavedJobs(): Promise<SavedJobItem[]> {
  const items = await apiFetch<{ job_id: string; origin: JobRef["origin"]; saved_at: string; job: ApiCareerJobSummary | null }[]>(
    "/candidate/saved-jobs",
  );
  return items.map((item) => ({ jobId: item.job_id, origin: item.origin, savedAt: item.saved_at, job: job(item.job) }));
}

export async function saveJob(ref: JobRef): Promise<void> {
  await apiFetch("/candidate/saved-jobs", { method: "PUT", ...json(ref) });
}

export async function unsaveJob(ref: JobRef): Promise<void> {
  await apiFetch(`/candidate/saved-jobs/${ref.origin}/${ref.jobId}`, remove);
}

export async function recordJobView(ref: JobRef): Promise<void> {
  await apiFetch("/candidate/job-views", post(ref));
}

export async function recentlyViewed(): Promise<CareerJob[]> {
  return (await apiFetch<ApiCareerJobSummary[]>("/candidate/job-views")).map(fromSummary);
}

// Alerts

type ApiAlert = Omit<JobAlert, "latest"> & { latest: ApiCareerJobSummary[] };

function fromAlert(alert: Record<string, unknown>): JobAlert {
  const { latest, ...rest } = alert as { latest: ApiCareerJobSummary[] };
  return { ...camelize<Omit<ApiAlert, "latest">>(rest), latest: latest.map(fromSummary) };
}

export async function listAlerts(): Promise<JobAlert[]> {
  return (await apiFetch<Record<string, unknown>[]>("/candidate/alerts")).map(fromAlert);
}

export async function createAlert(name: string, query: AlertQuery): Promise<JobAlert> {
  return fromAlert(await apiFetch("/candidate/alerts", post({ name, query })));
}

export async function updateAlert(id: string, change: { name?: string; active?: boolean }): Promise<JobAlert> {
  return fromAlert(await apiFetch(`/candidate/alerts/${id}`, patch(change)));
}

export async function markAlertSeen(id: string): Promise<JobAlert> {
  return fromAlert(await apiFetch(`/candidate/alerts/${id}/seen`, { method: "POST" }));
}

export async function deleteAlert(id: string): Promise<void> {
  await apiFetch(`/candidate/alerts/${id}`, remove);
}

// Tracker

export async function getTracker(): Promise<Tracker> {
  return camelize(await apiFetch("/candidate/tracker"));
}

export async function trackApplication(input: TrackedInput): Promise<TrackedItem> {
  return camelize(await apiFetch("/candidate/tracker", post(input)));
}

export async function updateTracked(id: string, change: Partial<TrackedInput>): Promise<TrackedItem> {
  return camelize(await apiFetch(`/candidate/tracker/${id}`, patch(change)));
}

export async function untrack(id: string): Promise<void> {
  await apiFetch(`/candidate/tracker/${id}`, remove);
}

export async function deleteCareerData(): Promise<Record<string, number>> {
  return apiFetch("/candidate/career-data", remove);
}

// The Career Copilot

type CopilotInput = JobRef & { resumeId?: string | null };

export async function analyse(input: CopilotInput): Promise<Analysis> {
  return camelize(await apiFetch("/candidate/copilot/analysis", post(input)));
}

export async function contactsFor(ref: JobRef): Promise<Contacts> {
  return camelize(await apiFetch("/candidate/copilot/contacts", post(ref)));
}

export async function draftDocument(
  input: CopilotInput & { kind: DocumentKind; instructions?: string | null; recipient?: string | null },
): Promise<Draft> {
  return camelize(await apiFetch("/candidate/copilot/drafts", post(input)));
}

export async function skillsGaps(input: CopilotInput): Promise<Gaps> {
  return camelize(await apiFetch("/candidate/copilot/gaps", post(input)));
}

export async function projectIdeas(input: CopilotInput): Promise<ProjectSuggestions> {
  return camelize(await apiFetch("/candidate/copilot/projects", post(input)));
}

export async function interviewPrep(input: CopilotInput & { stage?: string | null }): Promise<InterviewPrep> {
  return camelize(await apiFetch("/candidate/copilot/interview", post(input)));
}

export async function practiceFeedback(input: CopilotInput & { question: string; answer: string }): Promise<PracticeFeedback> {
  return camelize(await apiFetch("/candidate/copilot/interview/practice", post(input)));
}

// Saved drafts and projects

export async function listDocuments(): Promise<SavedDocument[]> {
  return camelize(await apiFetch("/candidate/documents"));
}

export async function saveDocument(input: { kind: DocumentKind; title: string; body: string; job?: JobRef | null }): Promise<SavedDocument> {
  return camelize(await apiFetch("/candidate/documents", post(input)));
}

export async function updateDocument(id: string, change: { title?: string; body?: string }): Promise<SavedDocument> {
  return camelize(await apiFetch(`/candidate/documents/${id}`, patch(change)));
}

export async function deleteDocument(id: string): Promise<void> {
  await apiFetch(`/candidate/documents/${id}`, remove);
}

export async function listProjects(): Promise<SavedProject[]> {
  return camelize(await apiFetch("/candidate/projects"));
}

export async function saveProject(plan: ProjectPlan, job?: JobRef | null): Promise<SavedProject> {
  return camelize(await apiFetch("/candidate/projects", post({ plan, job: job ?? null })));
}

export async function updateProject(
  id: string,
  change: { status?: ProjectStatus; stepsDone?: number[]; notes?: string | null },
): Promise<SavedProject> {
  return camelize(await apiFetch(`/candidate/projects/${id}`, patch(change)));
}

export async function deleteProject(id: string): Promise<void> {
  await apiFetch(`/candidate/projects/${id}`, remove);
}
