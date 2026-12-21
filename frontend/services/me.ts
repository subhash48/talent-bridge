import { USE_MOCK_API, apiFetch } from "@/services/api";
import { mockApi } from "@/services/mock/api";
import type { ApiUser, ApiWorkspace } from "@/types/api";
import type { CurrentUser, Workspace } from "@/types/workspace";

const TITLES: Record<ApiUser["role"], string> = { recruiter: "Recruiter", admin: "Admin", candidate: "Candidate" };

// GET /me: whoever the access token belongs to, with the role the API has on record for them.
export async function getCurrentUser(): Promise<CurrentUser> {
  if (USE_MOCK_API) return mockApi.getCurrentUser();
  return toCurrentUser(await apiFetch<ApiUser>("/me"));
}

/** The API's description of a signed-in user (/me, and the account set-up endpoints). */
export function toCurrentUser(user: ApiUser): CurrentUser {
  return {
    id: user.id,
    name: user.full_name,
    title: TITLES[user.role],
    email: user.email,
    organization: user.organization,
    role: user.role,
    candidateId: user.candidate_id,
    workspace: user.workspace ? toWorkspace(user.workspace) : null,
    isPlatformAdmin: user.is_platform_admin ?? false,
  };
}

/** The API's description of a workspace (/me, PATCH /workspace). */
export function toWorkspace(workspace: ApiWorkspace): Workspace {
  return {
    id: workspace.id,
    name: workspace.name,
    mode: workspace.mode,
    location: workspace.location,
    canManage: workspace.can_manage,
    status: workspace.status ?? "active",
    verified: workspace.verified ?? true,
    canInvite: workspace.can_invite ?? false,
  };
}
