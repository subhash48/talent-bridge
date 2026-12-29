import { camelize, snakeize } from "@/lib/case";
import { apiFetch } from "@/services/api";
import type { CompareCell, Comparison, EvidenceDetail, GuidedSetting, SupportLevel, VerificationMethod } from "@/types/evidence";

// Evidence-first review, in the recruiter's own workspace (another employer's job or application answers 404).
// Nothing here ranks, scores or rejects anyone. An applicant's recording is never part of these answers: it is read
// separately, range by range, and only while the API says it may be (lib/recording.ts).

const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(snakeize(body)) }) });
const application = (applicationId: string) => `/applications/${encodeURIComponent(applicationId)}`;

type Raw = Record<string, unknown>;

/** camelize renames keys at every depth, so a map keyed by a support level is put back as the API sent it. */
function levelsOf(raw: unknown): Record<SupportLevel, string> {
  return { ...((raw as Raw | undefined)?.levels as Record<SupportLevel, string> | undefined) } as Record<SupportLevel, string>;
}

function detailOf(raw: unknown): EvidenceDetail {
  return { ...camelize<EvidenceDetail>(raw), levels: levelsOf(raw) };
}

/** Where the applicant's recording is read from, while the API allows it. */
export function recordingPath(applicationId: string): string {
  return `${application(applicationId)}/recording`;
}

export async function evidenceDetail(applicationId: string): Promise<EvidenceDetail> {
  return detailOf(await apiFetch(`${application(applicationId)}/evidence`));
}

/** A person's decision, recorded with who and when. It moves nothing and tells the candidate nothing. */
export async function shortlist(applicationId: string): Promise<EvidenceDetail> {
  return detailOf(await apiFetch(`${application(applicationId)}/shortlist`, send("POST")));
}

export async function unshortlist(applicationId: string): Promise<EvidenceDetail> {
  return detailOf(await apiFetch(`${application(applicationId)}/shortlist`, send("DELETE")));
}

/** Ask the candidate to share their recording with this hiring team. They answer in their portal. */
export async function requestRecording(applicationId: string, reason: string | null): Promise<EvidenceDetail> {
  return detailOf(await apiFetch(`${recordingPath(applicationId)}/request`, send("POST", { reason })));
}

/** Take a waiting request back, or give up an approval the team no longer needs. */
export async function giveUpRecording(applicationId: string): Promise<EvidenceDetail> {
  return detailOf(await apiFetch(`${recordingPath(applicationId)}/request`, send("DELETE")));
}

/** A reviewer's record that they verified a criterion apart from the applicant's own account. */
export async function recordVerification(
  applicationId: string,
  criterionId: string,
  input: { method: VerificationMethod; note: string },
): Promise<EvidenceDetail> {
  return detailOf(await apiFetch(`${application(applicationId)}/evidence/${encodeURIComponent(criterionId)}/verifications`, send("POST", input)));
}

export async function revokeVerification(applicationId: string, verificationId: string): Promise<EvidenceDetail> {
  return detailOf(await apiFetch(`${application(applicationId)}/evidence/verifications/${verificationId}`, send("DELETE")));
}

/** Up to four applicants to one job, criterion by criterion, in the order given: never ranked. */
export async function compareApplicants(jobId: string, applicationIds: string[]): Promise<Comparison> {
  const params = new URLSearchParams();
  for (const id of applicationIds) params.append("application", id);
  const raw = await apiFetch<Raw>(`/jobs/${jobId}/evidence/compare?${params}`);
  const out = camelize<Comparison>(raw);
  const applicants = (raw.applicants as Raw[] | undefined) ?? [];
  return {
    ...out,
    levels: levelsOf(raw),
    // Cells are keyed by criterion id, which is kept exactly as the API sent it.
    applicants: out.applicants.map((applicant, index) => ({
      ...applicant,
      cells: Object.fromEntries(
        Object.entries((applicants[index]?.cells as Raw | undefined) ?? {}).map(([criterionId, cell]) => [criterionId, camelize<CompareCell>(cell)]),
      ),
    })),
  };
}

export async function guidedSetting(jobId: string): Promise<GuidedSetting> {
  return camelize(await apiFetch(`/jobs/${jobId}/guided-applications`));
}

/** Let applicants to this job answer with a short recording, a voice note or in writing. Needs approved criteria. */
export async function setGuided(jobId: string, enabled: boolean): Promise<GuidedSetting> {
  return camelize(await apiFetch(`/jobs/${jobId}/guided-applications`, send("PUT", { enabled })));
}
