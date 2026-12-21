"use client";

import { UserPlus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { InvitationLink } from "@/components/shared/InvitationLink";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { formatDateTime } from "@/lib/format";
import { errorMessage } from "@/services/api";
import { inviteTeammate, listTeamInvitations, revokeTeamInvitation } from "@/services/access";
import type { CreatedInvitation, Invitation } from "@/types/access";

/**
 * Inviting recruiters to the team, for a workspace admin whose organization Hirvello lets invite its own team
 * (workspace.canInvite). Everyone invited joins this workspace as a recruiter, by the email it was sent to; the API
 * refuses anyone else, and anything else.
 */
export function TeamInvitationsCard() {
  const [invitations, setInvitations] = useState<Invitation[] | null>(null);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    listTeamInvitations()
      .then((list) => live && setInvitations(list))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [refresh]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) return;
    setPending(true);
    setError(null);
    try {
      setCreated(await inviteTeammate(email, fullName));
      setEmail("");
      setFullName("");
      setRefresh((count) => count + 1);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  async function revoke(id: string) {
    setError(null);
    try {
      await revokeTeamInvitation(id);
      setRefresh((count) => count + 1);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <Card data-testid="team-invitations">
      <h2 className="flex items-center gap-2 text-sm font-medium text-stone">
        <UserPlus aria-hidden className="size-4" /> Invite your team
      </h2>
      <form onSubmit={(event) => void invite(event)} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Work email" htmlFor="team-email">
          <Input id="team-email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <Field label="Name (optional)" htmlFor="team-name">
          <Input id="team-name" maxLength={100} value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </Field>
        <Button type="submit" disabled={pending || !email.trim()}>
          {pending ? "Inviting…" : "Invite"}
        </Button>
      </form>
      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      {created && (
        <div className="mt-4">
          <InvitationLink created={created} />
        </div>
      )}
      {invitations && invitations.length > 0 && (
        <ul className="mt-4 divide-y divide-border/70 border-t border-border/70 text-sm">
          {invitations.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span>
                <span className="font-medium text-ink">{item.email}</span>
                <span className="text-stone"> · {item.state}</span>
                <span className="block text-xs text-faint">Expires {formatDateTime(item.expiresAt)}</span>
              </span>
              {item.state === "open" && (
                <Button size="sm" variant="ghost" onClick={() => void revoke(item.id)}>
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-faint">Each invitation works once, only for the address it was sent to, for a limited time.</p>
    </Card>
  );
}
