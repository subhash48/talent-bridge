import { apiFetch } from "@/services/api";
import { toWorkspace } from "@/services/me";
import type { ApiWorkspace } from "@/types/api";
import type { Workspace } from "@/types/workspace";

// The signed-in recruiter's workspace (backend /workspace): the company and where it is. How it hires (full or
// Simple Hire) and whether it's open are Hirvello's to set, in the admin portal.

export type WorkspaceChanges = { name?: string; location?: string | null };

/** PATCH /workspace, admins only (403 admins_only otherwise). Only what's given changes. */
export async function updateWorkspace(changes: WorkspaceChanges): Promise<Workspace> {
  return toWorkspace(await apiFetch<ApiWorkspace>("/workspace", { method: "PATCH", body: JSON.stringify(changes) }));
}
