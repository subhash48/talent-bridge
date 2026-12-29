import { camelize, snakeize } from "@/lib/case";
import { apiFetch } from "@/services/api";
import type {
  CandidateScreening,
  CriteriaState,
  Decision,
  Identity,
  QueueFilters,
  QueuePage,
  ScreeningCriterion,
  ScreeningDetail,
  ScreeningRule,
  ScreeningSettings,
  Teammate,
} from "@/types/screening";
import type { EvidenceStatus } from "@/types/career";

// Evidence-first screening. The workspace calls are scoped to the recruiter's company by the API; the candidate calls
// to the signed-in candidate's own applications. Nothing here rejects or moves an application.

const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(snakeize(body)) }) });

/** GET /jobs/{id}/screening's query for these filters (arrays repeat the key; empty values are left out). */
export function queueParams(filters: QueueFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const value of filters.stage) params.append("stage", value);
  for (const value of filters.evidenced) params.append("evidenced", value);
  for (const value of filters.missing) params.append("missing", value);
  for (const value of filters.described) params.append("described", value);
  if (filters.shortlisted) params.set("shortlisted", "true");
  for (const value of filters.available) params.append("available", value);
  if (filters.unreviewed) params.set("unreviewed", "true");
  if (filters.hasConflicts) params.set("has_conflicts", "true");
  if (filters.flagged) params.set("flagged", "true");
  if (filters.assigned) params.set("assigned", filters.assigned);
  if (filters.appliedAfter) params.set("applied_after", filters.appliedAfter);
  if (filters.appliedBefore) params.set("applied_before", filters.appliedBefore);
  if (filters.location.trim()) params.set("location", filters.location.trim());
  if (filters.q.trim()) params.set("q", filters.q.trim());
  params.set("order", filters.order);
  params.set("page_size", String(filters.pageSize));
  params.set("page", String(filters.page));
  return params;
}

export async function screeningRules(): Promise<ScreeningRule[]> {
  return camelize(await apiFetch("/screening/rules"));
}

export async function team(): Promise<Teammate[]> {
  return camelize(await apiFetch("/screening/team"));
}

export async function criteriaState(jobId: string): Promise<CriteriaState> {
  return camelize(await apiFetch(`/jobs/${jobId}/screening/criteria`));
}

export async function approveCriteria(
  jobId: string,
  input: { criteria: Partial<ScreeningCriterion>[]; settings: ScreeningSettings; reason: string },
): Promise<CriteriaState> {
  return camelize(await apiFetch(`/jobs/${jobId}/screening/criteria`, send("POST", input)));
}

export async function setBlindReview(jobId: string, blindReview: boolean): Promise<boolean> {
  return camelize<{ blindReview: boolean }>(await apiFetch(`/jobs/${jobId}/screening/blind`, send("PATCH", { blindReview }))).blindReview;
}

export async function screenJob(jobId: string): Promise<number> {
  return (await apiFetch<{ screened: number }>(`/jobs/${jobId}/screening/run`, send("POST"))).screened;
}

type RawQueue = { items?: { support?: Record<string, string> }[]; support_levels?: Record<string, string> };

/** The queue as the page uses it. camelize renames keys at every depth, so the two maps keyed by the API's own
 * values (criterion ids, support levels) are put back exactly as they were sent. */
export function queueFrom(raw: unknown): QueuePage {
  const page = camelize<QueuePage>(raw);
  const sent = (raw ?? {}) as RawQueue;
  return {
    ...page,
    supportLevels: { ...sent.support_levels },
    items: (page.items ?? []).map((item, index) => ({ ...item, support: { ...sent.items?.[index]?.support } })),
  };
}

export async function screeningQueue(jobId: string, filters: QueueFilters): Promise<QueuePage> {
  return queueFrom(await apiFetch(`/jobs/${jobId}/screening?${queueParams(filters)}`));
}

export async function screeningDetail(applicationId: string): Promise<ScreeningDetail> {
  return camelize(await apiFetch(`/applications/${applicationId}/screening`));
}

export async function screenApplication(applicationId: string): Promise<ScreeningDetail> {
  return camelize(await apiFetch(`/applications/${applicationId}/screening/run`, send("POST")));
}

export async function addReview(
  applicationId: string,
  input: { kind: "override" | "note" | "decision"; criterionId?: string; status?: EvidenceStatus; decision?: Decision; note: string },
): Promise<ScreeningDetail> {
  return camelize(await apiFetch(`/applications/${applicationId}/screening/reviews`, send("POST", input)));
}

export async function askCandidate(applicationId: string, question: string, criterionId?: string | null): Promise<ScreeningDetail> {
  return camelize(await apiFetch(`/applications/${applicationId}/screening/questions`, send("POST", { question, criterionId: criterionId ?? null })));
}

export async function withdrawQuestion(applicationId: string, questionId: string): Promise<ScreeningDetail> {
  return camelize(await apiFetch(`/applications/${applicationId}/screening/questions/${questionId}/withdraw`, send("POST")));
}

export async function reviewSubmission(applicationId: string, submissionId: string, accept: boolean, note?: string): Promise<ScreeningDetail> {
  return camelize(
    await apiFetch(`/applications/${applicationId}/screening/submissions/${submissionId}/review`, send("POST", { accept, note: note || null })),
  );
}

export async function assign(applicationId: string, assignedTo: string | null): Promise<ScreeningDetail> {
  return camelize(await apiFetch(`/applications/${applicationId}/assignment`, send("PATCH", { assignedTo })));
}

export async function flag(applicationId: string, value: string | null): Promise<ScreeningDetail> {
  return camelize(await apiFetch(`/applications/${applicationId}/review-flag`, send("PATCH", { flag: value })));
}

export async function reveal(applicationId: string): Promise<Identity> {
  return camelize(await apiFetch(`/applications/${applicationId}/screening/reveal`, send("POST")));
}

// The candidate's side

export async function myScreening(applicationId: string): Promise<CandidateScreening> {
  return camelize(await apiFetch(`/candidate/applications/${applicationId}/screening`));
}

export async function answerQuestion(questionId: string, answer: string): Promise<CandidateScreening> {
  return camelize(await apiFetch(`/candidate/questions/${questionId}/answer`, send("POST", { answer })));
}

export async function submitEvidence(
  applicationId: string,
  input: { kind: "correction" | "additional"; criterionId?: string | null; content: string },
): Promise<CandidateScreening> {
  return camelize(await apiFetch(`/candidate/applications/${applicationId}/evidence`, send("POST", input)));
}
