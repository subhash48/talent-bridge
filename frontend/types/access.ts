import type { WorkspaceMode, WorkspaceStatus } from "@/types/workspace";

// Invitations to a workspace and Hirvello's admin portal (backend app/schemas/invitations.py), as services/access.ts
// maps them. Recruiting workspaces are only ever joined by invitation.

export type InvitationState = "open" | "accepted" | "expired" | "revoked";
export type InvitedRole = "recruiter" | "admin";
/** How an invitation reached its person: emailed by Hirvello, sent by Supabase Auth, or not sent (pass the link on). */
export type InvitationDelivery = "email" | "supabase" | "not_sent";

/** What an invitation link is for, shown on /invite/<token> before anyone signs in. */
export type InvitationPreview = {
  organization: string;
  email: string;
  role: "recruiter" | "admin" | "candidate";
  state: InvitationState;
  expiresAt: string;
  organizationStatus: WorkspaceStatus;
};

export type Invitation = {
  id: string;
  email: string;
  fullName: string;
  role: InvitedRole;
  state: InvitationState;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
};

/** A new invitation, with its secret shown this once so whoever made it can pass the link on. */
export type CreatedInvitation = { invitation: Invitation; token: string; link: string; delivery: InvitationDelivery };

export type Member = { id: string; email: string; fullName: string; role: string; signedIn: boolean; disabled: boolean };

export type Organization = {
  id: string;
  name: string;
  slug: string;
  mode: WorkspaceMode;
  status: WorkspaceStatus;
  verified: boolean;
  membersCanInvite: boolean;
  location: string | null;
  website: string | null;
  members: number;
  openInvitations: number;
  createdAt: string;
};

export type OrganizationDetail = Organization & { people: Member[]; invitations: Invitation[] };

export type OrganizationChanges = Partial<{
  status: WorkspaceStatus;
  verified: boolean;
  membersCanInvite: boolean;
  mode: WorkspaceMode;
}>;

export type AuditEntry = {
  id: string;
  action: string;
  actor: string | null;
  actorRole: string;
  entityType: string;
  entityId: string | null;
  organization: string | null;
  details: Record<string, unknown>;
  createdAt: string;
};
