"use client";

import { Building2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { SUPPORT_EMAIL } from "@/components/site/contact";
import { errorMessage } from "@/services/api";
import { updateWorkspace } from "@/services/workspace";
import type { Workspace } from "@/types/workspace";

const HOW_IT_HIRES = {
  full: { title: "Full Recruiting Workspace", text: "Pipelines, interviews, scorecards and your recruiting team." },
  simple: { title: "Simple Hire", text: "Post a job, review applicants and hire, with Bobby's help." },
} as const;

/**
 * The company's workspace: its name and where it is, which its admins change, and how it hires, which only
 * Hirvello changes (a small business doesn't turn itself into a recruiting team). A small business Hirvello hasn't
 * verified yet is told about its limit on open jobs.
 */
export function WorkspaceSettingsCard({ workspace }: { workspace: Workspace }) {
  const [name, setName] = useState(workspace.name);
  const [location, setLocation] = useState(workspace.location ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const can = workspace.canManage;
  const hires = HOW_IT_HIRES[workspace.mode];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) return;
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      await updateWorkspace({ name: name.trim(), location: location.trim() || null });
      setSaved(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card>
      <h2 className="flex items-center gap-2 text-sm font-medium text-stone">
        <Building2 aria-hidden className="size-4" /> Your company
      </h2>
      <form onSubmit={(event) => void save(event)} className="mt-4 flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor="workspace-name">
            <Input id="workspace-name" value={name} disabled={!can} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Where it is" htmlFor="workspace-location">
            <Input
              id="workspace-location"
              value={location}
              disabled={!can}
              placeholder="City, State"
              onChange={(event) => setLocation(event.target.value)}
            />
          </Field>
        </div>
        <div className="rounded-[12px] border border-border p-3.5" data-testid="workspace-mode">
          <p className="text-xs font-medium text-charcoal">How your company hires</p>
          <p className="mt-1 text-sm font-semibold text-ink">{hires.title}</p>
          <p className="text-xs leading-snug text-stone">{hires.text}</p>
          <p className="mt-2 text-xs text-faint">
            To change how your company hires, contact{" "}
            <a className="font-medium text-brand-ink underline-offset-2 hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        </div>
        {workspace.mode === "simple" && !workspace.verified && (
          <p className="rounded-[12px] bg-brand-soft/60 p-3.5 text-xs leading-relaxed text-charcoal" data-testid="unverified-note">
            Your business is new to Hirvello, so up to three jobs can be open on the job board at a time. Hirvello
            lifts the limit once we&apos;ve verified your business.
          </p>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
        {saved && !error && <p className="text-sm text-success">Saved.</p>}
        {can ? (
          <div>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-faint">Only your company&apos;s admin can change these.</p>
        )}
      </form>
    </Card>
  );
}
