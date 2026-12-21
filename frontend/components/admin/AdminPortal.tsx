"use client";

import { Building2, History, Plus, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

import { InvitationLink } from "@/components/shared/InvitationLink";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api";
import {
  auditTrail,
  createOrganization,
  getOrganization,
  inviteToOrganization,
  listOrganizations,
  revokeInvitation,
  setMemberDisabled,
  updateOrganization,
} from "@/services/access";
import type { AuditEntry, CreatedInvitation, InvitedRole, Organization, OrganizationChanges, OrganizationDetail } from "@/types/access";
import type { WorkspaceStatus } from "@/types/workspace";

const STATUS_STYLES: Record<WorkspaceStatus, string> = {
  pending: "bg-caution/[0.1] text-caution ring-caution/20",
  active: "bg-success/[0.08] text-success ring-success/20",
  suspended: "bg-danger/[0.07] text-danger ring-danger/20",
  rejected: "bg-ink/[0.05] text-stone ring-ink/10",
};

function StatusBadge({ status }: { status: WorkspaceStatus }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1", STATUS_STYLES[status])}>{status}</span>;
}

function Section({ title, icon, children, action }: { title: string; icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

/**
 * Hirvello's admin portal: every organization, newest waiting for approval first. Onboarding a recruiting team after
 * its demo: create the organization (pending while it's verified), approve it, invite its first admin, and decide
 * whether its admins may invite their own team. Small businesses appear here too, to verify (which lifts their limit
 * on open jobs) or suspend. Every change goes to the audit trail. The API enforces all of it.
 */
export function AdminPortal() {
  const [organizations, setOrganizations] = useState<Organization[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    listOrganizations()
      .then((list) => live && setOrganizations(list))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [refresh]);

  const reload = useCallback(() => setRefresh((count) => count + 1), []);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[1.75rem] leading-tight font-normal tracking-[-0.03em] text-ink">Organizations</h1>
          <p className="mt-1 text-sm text-stone">Approve recruiting teams after their demo, invite them, and verify small businesses.</p>
        </div>
        <Button onClick={() => setCreating((open) => !open)}>
          <Plus aria-hidden className="size-4" /> New organization
        </Button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {creating && (
        <CreateOrganization
          onCreated={(org) => {
            setCreating(false);
            setSelected(org.id);
            reload();
          }}
        />
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card className="p-0 sm:p-0">
          {organizations === null ? (
            <p className="p-5 text-sm text-stone">Loading…</p>
          ) : organizations.length === 0 ? (
            <p className="p-5 text-sm text-stone">No organizations yet.</p>
          ) : (
            <ul className="divide-y divide-border/70" data-testid="organizations">
              {organizations.map((org) => (
                <li key={org.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(org.id)}
                    aria-current={selected === org.id || undefined}
                    className="flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted aria-[current]:bg-brand-soft/60 sm:px-5"
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-semibold text-ink">{org.name}</span>
                      <StatusBadge status={org.status} />
                    </span>
                    <span className="text-xs text-stone">
                      {org.mode === "simple" ? "Simple Hire" : "Recruiting"} · {org.members} {org.members === 1 ? "person" : "people"}
                      {org.openInvitations > 0 && ` · ${org.openInvitations} invited`}
                      {!org.verified && " · not verified"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {selected ? (
          <OrganizationPanel key={`${selected}-${refresh}`} id={selected} onChanged={reload} />
        ) : (
          <Card className="flex items-center justify-center p-10 text-sm text-stone">Choose an organization to manage it.</Card>
        )}
      </div>
      <AuditTrail refresh={refresh} />
    </div>
  );
}

function CreateOrganization({ onCreated }: { onCreated: (org: Organization) => void }) {
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<"pending" | "active">("pending");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    setPending(true);
    setError(null);
    try {
      onCreated(await createOrganization({ name, location, website, status }));
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(false);
    }
  }

  return (
    <Section title="New recruiting organization" icon={<Building2 aria-hidden className="size-4" />}>
      <form onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="create-organization">
        <Field label="Name" htmlFor="org-name">
          <Input id="org-name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Status" htmlFor="org-status">
          <Select id="org-status" value={status} onChange={(event) => setStatus(event.target.value as "pending" | "active")}>
            <option value="pending">Pending (verifying)</option>
            <option value="active">Active (approved)</option>
          </Select>
        </Field>
        <Field label="Location (optional)" htmlFor="org-location">
          <Input id="org-location" maxLength={200} value={location} onChange={(event) => setLocation(event.target.value)} />
        </Field>
        <Field label="Website (optional)" htmlFor="org-website">
          <Input id="org-website" type="url" placeholder="https://" value={website} onChange={(event) => setWebsite(event.target.value)} />
        </Field>
        {error && <p className="text-sm text-danger sm:col-span-2">{error}</p>}
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending || !name.trim()}>
            {pending ? "Creating…" : "Create organization"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function OrganizationPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [org, setOrg] = useState<OrganizationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);

  useEffect(() => {
    let live = true;
    getOrganization(id)
      .then((detail) => live && setOrg(detail))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [id]);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  const change = (changes: OrganizationChanges) => act(() => updateOrganization(id, changes));

  if (!org) {
    return <Card className="p-6 text-sm text-stone">{error ?? "Loading…"}</Card>;
  }

  return (
    <div className="flex flex-col gap-6" data-testid="organization-panel">
      <Section
        title={org.name}
        icon={<Building2 aria-hidden className="size-4" />}
        action={<StatusBadge status={org.status} />}
      >
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs text-stone">How it hires</dt>
            <dd className="text-ink">{org.mode === "simple" ? "Simple Hire" : "Recruiting workspace"}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone">Verified</dt>
            <dd className="text-ink">{org.verified ? "Yes" : "Not yet"}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone">Admins may invite their team</dt>
            <dd className="text-ink">{org.membersCanInvite ? "Yes" : "No"}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone">Created</dt>
            <dd className="text-ink">{formatDateTime(org.createdAt)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2" data-testid="organization-actions">
          {org.status !== "active" && (
            <Button size="sm" disabled={busy} onClick={() => void change({ status: "active" })}>
              {org.status === "pending" ? "Approve" : "Reactivate"}
            </Button>
          )}
          {org.status === "active" && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change({ status: "suspended" })}>
              Suspend
            </Button>
          )}
          {org.status === "pending" && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change({ status: "rejected" })}>
              Reject
            </Button>
          )}
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change({ verified: !org.verified })}>
            {org.verified ? "Mark unverified" : "Verify"}
          </Button>
          {org.mode === "full" && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void change({ membersCanInvite: !org.membersCanInvite })}>
              {org.membersCanInvite ? "Stop team invitations" : "Allow team invitations"}
            </Button>
          )}
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
      </Section>

      <Section title="Invite someone" icon={<UserPlus aria-hidden className="size-4" />}>
        {org.status === "suspended" || org.status === "rejected" ? (
          <p className="text-sm text-stone">This organization is {org.status}: reactivate it before inviting anyone.</p>
        ) : (
          <InviteForm
            organizationId={org.id}
            simple={org.mode === "simple"}
            onCreated={(invitation) => {
              setCreated(invitation);
              void getOrganization(id).then(setOrg);
            }}
          />
        )}
        {created && <InvitationLink created={created} />}
      </Section>

      <Section title="Invitations" icon={<UserPlus aria-hidden className="size-4" />}>
        {org.invitations.length === 0 ? (
          <p className="text-sm text-stone">No invitations yet.</p>
        ) : (
          <ul className="divide-y divide-border/70" data-testid="invitations">
            {org.invitations.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span>
                  <span className="font-medium text-ink">{item.email}</span>
                  <span className="text-stone"> · {item.role} · {item.state}</span>
                  <span className="block text-xs text-faint">Expires {formatDateTime(item.expiresAt)}</span>
                </span>
                {item.state === "open" && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => revokeInvitation(item.id))}>
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="People" icon={<Building2 aria-hidden className="size-4" />}>
        {org.people.length === 0 ? (
          <p className="text-sm text-stone">Nobody has joined yet.</p>
        ) : (
          <ul className="divide-y divide-border/70" data-testid="people">
            {org.people.map((person) => (
              <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span>
                  <span className="font-medium text-ink">{person.fullName}</span>
                  <span className="text-stone"> · {person.email} · {person.role}</span>
                  {person.disabled && <span className="ml-1 text-danger">· suspended</span>}
                  {!person.signedIn && <span className="ml-1 text-faint">· never signed in</span>}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void act(() => setMemberDisabled(person.id, !person.disabled))}
                >
                  {person.disabled ? "Restore access" : "Suspend access"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function InviteForm({ organizationId, simple, onCreated }: { organizationId: string; simple: boolean; onCreated: (created: CreatedInvitation) => void }) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<InvitedRole>("admin");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) return;
    setPending(true);
    setError(null);
    try {
      onCreated(await inviteToOrganization(organizationId, { email, fullName, role }));
      setEmail("");
      setFullName("");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="invite-form">
      <Field label="Work email" htmlFor="invite-email">
        <Input id="invite-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
      </Field>
      <Field label="Name (optional)" htmlFor="invite-name">
        <Input id="invite-name" maxLength={100} value={fullName} onChange={(event) => setFullName(event.target.value)} />
      </Field>
      <Field label="Role" htmlFor="invite-role">
        <Select id="invite-role" value={role} onChange={(event) => setRole(event.target.value as InvitedRole)}>
          <option value="admin">Admin</option>
          <option value="recruiter">{simple ? "Team member" : "Recruiter"}</option>
        </Select>
      </Field>
      {error && <p className="text-sm text-danger sm:col-span-3">{error}</p>}
      <div className="sm:col-span-3">
        <Button type="submit" disabled={pending || !email.trim()}>
          {pending ? "Inviting…" : "Send invitation"}
        </Button>
      </div>
    </form>
  );
}

function AuditTrail({ refresh }: { refresh: number }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    auditTrail(100)
      .then((list) => live && setEntries(list))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [refresh]);

  return (
    <Section title="Audit trail" icon={<History aria-hidden className="size-4" />}>
      {error && <p className="text-sm text-danger">{error}</p>}
      {entries === null ? (
        <p className="text-sm text-stone">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-stone">Nothing yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="audit-trail">
            <thead className="text-xs text-stone">
              <tr>
                <th className="py-2 pr-3 font-medium">When</th>
                <th className="py-2 pr-3 font-medium">What</th>
                <th className="py-2 pr-3 font-medium">Organization</th>
                <th className="py-2 pr-3 font-medium">Who</th>
                <th className="py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="py-2 pr-3 whitespace-nowrap text-stone">{formatDateTime(entry.createdAt)}</td>
                  <td className="py-2 pr-3 font-medium text-ink">{entry.action}</td>
                  <td className="py-2 pr-3 text-charcoal">{entry.organization ?? "—"}</td>
                  <td className="py-2 pr-3 text-charcoal">{entry.actor ?? entry.actorRole}</td>
                  <td className="py-2 font-mono text-xs text-stone">
                    {Object.keys(entry.details).length ? JSON.stringify(entry.details) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
