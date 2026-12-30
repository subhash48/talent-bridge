import { apiFetch } from "@/services/api";
import type { ApiPortalAccess } from "@/types/api";
import type { PortalAccess } from "@/types/workspace";

// Candidate portal access, for recruiters.

/** POST /candidates/{id}/portal-invite: send or retry the portal invitation. Never sets a password. */
export async function inviteToPortal(candidateId: string): Promise<PortalAccess> {
  return fromAccess(await apiFetch<ApiPortalAccess>(`/candidates/${candidateId}/portal-invite`, { method: "POST" }));
}

function fromAccess(access: ApiPortalAccess): PortalAccess {
  return { status: access.status, invitedAt: access.invited_at, activatedAt: access.activated_at, problem: access.problem };
}
