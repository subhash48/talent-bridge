import { apiFetch } from "@/services/api";
import { toCurrentUser } from "@/services/me";
import type { ApiUser } from "@/types/api";
import type {
  AuditEntry,
  CreatedInvitation,
  Invitation,
  InvitationPreview,
  InvitedRole,
  Member,
  Organization,
  OrganizationChanges,
  OrganizationDetail,
} from "@/types/access";
import type { CurrentUser, WorkspaceMode, WorkspaceStatus } from "@/types/workspace";

// Invitations (backend /invitations, /workspace/invitations) and Hirvello's admin portal (/admin). Every rule is the
// API's: who may invite, whether an invitation still works, and who may open the admin portal at all.

type ApiInvitation = {
  id: string;
  email: string;
  full_name: string;
  role: InvitedRole;
  state: Invitation["state"];
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};
type ApiCreated = { invitation: ApiInvitation; token: string; link: string; delivery: CreatedInvitation["delivery"] };
type ApiMember = { id: string; email: string; full_name: string; role: string; signed_in: boolean; disabled: boolean };
type ApiOrganization = {
  id: string;
  name: string;
  slug: string;
  mode: WorkspaceMode;
  status: WorkspaceStatus;
  verified: boolean;
  members_can_invite: boolean;
  location: string | null;
  website: string | null;
  members: number;
  open_invitations: number;
  created_at: string;
};
type ApiOrganizationDetail = ApiOrganization & { people: ApiMember[]; invitations: ApiInvitation[] };
type ApiAuditEntry = {
  id: string;
  action: string;
  actor: string | null;
  actor_role: string;
  entity_type: string;
  entity_id: string | null;
  organization: string | null;
  details: Record<string, unknown>;
  created_at: string;
};

const toInvitation = (item: ApiInvitation): Invitation => ({
  id: item.id,
  email: item.email,
  fullName: item.full_name,
  role: item.role,
  state: item.state,
  createdAt: item.created_at,
  expiresAt: item.expires_at,
  acceptedAt: item.accepted_at,
  revokedAt: item.revoked_at,
});

/**
 * The invitation's link on the site this page is on. The API's own link uses its FRONTEND_URL, which a local or
 * preview deployment may not have; the token is the same either way.
 */
export function invitationLink(token: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/invite/${encodeURIComponent(token)}`;
}

const toCreated = (created: ApiCreated): CreatedInvitation => ({
  invitation: toInvitation(created.invitation),
  token: created.token,
  link: invitationLink(created.token),
  delivery: created.delivery,
});

const toMember = (member: ApiMember): Member => ({
  id: member.id,
  email: member.email,
  fullName: member.full_name,
  role: member.role,
  signedIn: member.signed_in,
  disabled: member.disabled,
});

const toOrganization = (org: ApiOrganization): Organization => ({
  id: org.id,
  name: org.name,
  slug: org.slug,
  mode: org.mode,
  status: org.status,
  verified: org.verified,
  membersCanInvite: org.members_can_invite,
  location: org.location,
  website: org.website,
  members: org.members,
  openInvitations: org.open_invitations,
  createdAt: org.created_at,
});

// --- An invitation link (/invite/<token>) -------------------------------------------------------------------------

export async function previewInvitation(token: string): Promise<InvitationPreview> {
  const preview = await apiFetch<{
    organization: string;
    email: string;
    role: InvitationPreview["role"];
    state: InvitationPreview["state"];
    expires_at: string;
    organization_status: WorkspaceStatus;
  }>(`/invitations/${encodeURIComponent(token)}`);
  return {
    organization: preview.organization,
    email: preview.email,
    role: preview.role,
    state: preview.state,
    expiresAt: preview.expires_at,
    organizationStatus: preview.organization_status,
  };
}

/** Joins the invitation's workspace with the signed-in, verified address it was sent to. */
export async function acceptInvitation(token: string, fullName?: string): Promise<CurrentUser> {
  const user = await apiFetch<ApiUser>("/invitations/accept", {
    method: "POST",
    body: JSON.stringify({ token, full_name: fullName?.trim() || null }),
  });
  return toCurrentUser(user);
}

// --- A workspace admin inviting their own team (only when Hirvello allows it) ----------------------------------

export async function listTeamInvitations(): Promise<Invitation[]> {
  return (await apiFetch<ApiInvitation[]>("/workspace/invitations")).map(toInvitation);
}

export async function inviteTeammate(email: string, fullName?: string): Promise<CreatedInvitation> {
  const created = await apiFetch<ApiCreated>("/workspace/invitations", {
    method: "POST",
    body: JSON.stringify({ email: email.trim(), full_name: fullName?.trim() || null }),
  });
  return toCreated(created);
}

export async function revokeTeamInvitation(id: string): Promise<Invitation> {
  return toInvitation(await apiFetch<ApiInvitation>(`/workspace/invitations/${id}/revoke`, { method: "POST" }));
}

// --- Hirvello's admin portal ---------------------------------------------------------------------------------

export async function listOrganizations(): Promise<Organization[]> {
  return (await apiFetch<ApiOrganization[]>("/admin/organizations")).map(toOrganization);
}

export async function getOrganization(id: string): Promise<OrganizationDetail> {
  const org = await apiFetch<ApiOrganizationDetail>(`/admin/organizations/${id}`);
  return { ...toOrganization(org), people: org.people.map(toMember), invitations: org.invitations.map(toInvitation) };
}

export async function createOrganization(input: {
  name: string;
  location?: string;
  website?: string;
  status: "pending" | "active";
}): Promise<Organization> {
  const org = await apiFetch<ApiOrganization>("/admin/organizations", {
    method: "POST",
    body: JSON.stringify({
      name: input.name.trim(),
      location: input.location?.trim() || null,
      website: input.website?.trim() || null,
      status: input.status,
    }),
  });
  return toOrganization(org);
}

export async function updateOrganization(id: string, changes: OrganizationChanges): Promise<Organization> {
  const body: Record<string, unknown> = {};
  if (changes.status !== undefined) body.status = changes.status;
  if (changes.verified !== undefined) body.verified = changes.verified;
  if (changes.membersCanInvite !== undefined) body.members_can_invite = changes.membersCanInvite;
  if (changes.mode !== undefined) body.mode = changes.mode;
  return toOrganization(await apiFetch<ApiOrganization>(`/admin/organizations/${id}`, { method: "PATCH", body: JSON.stringify(body) }));
}

export async function inviteToOrganization(
  id: string,
  input: { email: string; fullName?: string; role: InvitedRole },
): Promise<CreatedInvitation> {
  const created = await apiFetch<ApiCreated>(`/admin/organizations/${id}/invitations`, {
    method: "POST",
    body: JSON.stringify({ email: input.email.trim(), full_name: input.fullName?.trim() || null, role: input.role }),
  });
  return toCreated(created);
}

export async function revokeInvitation(id: string): Promise<Invitation> {
  return toInvitation(await apiFetch<ApiInvitation>(`/admin/invitations/${id}/revoke`, { method: "POST" }));
}

export async function setMemberDisabled(userId: string, disabled: boolean): Promise<Member> {
  return toMember(await apiFetch<ApiMember>(`/admin/members/${userId}`, { method: "PATCH", body: JSON.stringify({ disabled }) }));
}

export async function auditTrail(limit = 100): Promise<AuditEntry[]> {
  return (await apiFetch<ApiAuditEntry[]>(`/admin/audit?limit=${limit}`)).map((entry) => ({
    id: entry.id,
    action: entry.action,
    actor: entry.actor,
    actorRole: entry.actor_role,
    entityType: entry.entity_type,
    entityId: entry.entity_id,
    organization: entry.organization,
    details: entry.details,
    createdAt: entry.created_at,
  }));
}
