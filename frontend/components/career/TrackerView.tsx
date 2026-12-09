"use client";

import { BellRing, BriefcaseBusiness, ClipboardList, ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId, useState, type FormEvent } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { EXTERNAL_LINK_PROPS, safeExternalUrl } from "@/lib/external-url";
import { formatDate, formatDateTime } from "@/lib/format";
import { errorMessage } from "@/services/api";
import { getTracker, trackApplication, untrack, updateTracked } from "@/services/career";
import type { TrackedInput, TrackedItem, TrackedStatus } from "@/types/career";

export const TRACKED_STATUSES: { value: TrackedStatus; label: string }[] = [
  { value: "planning", label: "Planning to apply" },
  { value: "applied", label: "Applied" },
  { value: "interviewing", label: "Interviewing" },
  { value: "offer", label: "Offer" },
  { value: "closed", label: "Closed" },
];

const EMPTY: TrackedInput = { company: "", title: "", url: "", status: "applied", appliedOn: "", nextAction: "", nextActionOn: "", followUpOn: "", interviewAt: "", notes: "" };

/** Applications made on Hirvello (the employer's own stage) next to the ones the candidate records (their notes). */
export function TrackerView() {
  const toast = useToast();
  const query = useLiveQuery(getTracker, { intervalMs: 60_000 });
  const [editing, setEditing] = useState<TrackedItem | "new" | null>(null);

  async function remove(item: TrackedItem) {
    try {
      await untrack(item.id);
      await query.refresh();
    } catch (error) {
      toast({ title: "Couldn't remove it", description: errorMessage(error), tone: "error" });
    }
  }

  const tracker = query.data;
  return (
    <>
      <CandidateHeader title="Application tracker" subtitle="Every application in one place, with reminders you set." />
      <div className="mb-5 flex justify-end">
        <Button onClick={() => setEditing("new")}>
          <Plus aria-hidden /> Record an application
        </Button>
      </div>
      {!tracker && (query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading your tracker" />)}
      {tracker && (
        <div className="flex flex-col gap-6">
          {tracker.reminders.length > 0 && (
            <section aria-label="Reminders" className="rounded-[14px] bg-highlight/[0.08] p-4 ring-1 ring-highlight/20">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink"><BellRing aria-hidden className="size-4 text-highlight" /> Reminders</p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-6 text-[13px] text-charcoal">
                {tracker.reminders.map((reminder) => <li key={reminder}>{reminder}</li>)}
              </ul>
            </section>
          )}

          <section>
            <h2 className="text-[0.9375rem] font-semibold text-ink">On Hirvello</h2>
            <p className="mb-3 text-[13px] text-stone">The status here is the employer&apos;s, updated by their hiring team.</p>
            {tracker.hirvello.length === 0 ? (
              <EmptyState icon={BriefcaseBusiness} title="No applications on Hirvello yet" action={<Link href="/jobs" className="text-sm font-medium text-brand-ink">Find jobs</Link>} />
            ) : (
              <ul className="flex flex-col gap-2">
                {tracker.hirvello.map((item) => (
                  <li key={item.applicationId} className="flex flex-col gap-1 rounded-[14px] bg-overlay/70 px-4 py-3 ring-1 ring-ink/[0.06] sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <Link href={`/candidate/application/${item.applicationId}`} className="text-sm font-semibold text-ink hover:text-brand-ink">{item.title}</Link>
                      <p className="text-[12.5px] text-stone">{item.company} · Applied {formatDate(item.appliedAt)}</p>
                    </div>
                    <p className="text-[13px] text-charcoal">
                      <span className="font-medium text-ink">{item.stageLabel}</span>
                      <span className="text-stone"> · from the employer</span>
                      {item.nextInterviewAt && <span className="block text-[12px] text-stone">Interview {formatDateTime(item.nextInterviewAt)}</span>}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="text-[0.9375rem] font-semibold text-ink">Recorded by you</h2>
            <p className="mb-3 text-[13px] text-stone">Applications made elsewhere. Their status is your own note; employers don&apos;t update it.</p>
            {tracker.recorded.length === 0 ? (
              <EmptyState icon={ClipboardList} title="Nothing recorded yet" description="Record applications you make on other sites to keep them all in one place." />
            ) : (
              <ul className="flex flex-col gap-2">
                {tracker.recorded.map((item) => {
                  const url = safeExternalUrl(item.url);
                  return (
                    <li key={item.id} className="rounded-[14px] bg-overlay/70 px-4 py-3 ring-1 ring-ink/[0.06]">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">{item.title}</p>
                          <p className="text-[12.5px] text-stone">
                            {[item.company, item.appliedOn && `Applied ${formatDate(item.appliedOn)}`].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <p className="text-[13px] text-charcoal">
                          <span className="font-medium text-ink">{TRACKED_STATUSES.find((status) => status.value === item.status)?.label}</span>
                          <span className="text-stone"> · your note</span>
                        </p>
                      </div>
                      {(item.nextAction || item.notes) && (
                        <p className="mt-2 text-[13px] text-charcoal">
                          {item.nextAction && <>Next: {item.nextAction}{item.nextActionOn && ` (by ${formatDate(item.nextActionOn)})`}. </>}
                          {item.notes}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1">
                        {url && (
                          <a href={url} {...EXTERNAL_LINK_PROPS} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-stone hover:bg-muted hover:text-ink">
                            <ExternalLink aria-hidden className="size-3.5" /> Job page<span className="sr-only"> (opens in a new tab)</span>
                          </a>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => setEditing(item)} aria-label={`Edit ${item.title} at ${item.company}`}><Pencil aria-hidden /> Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => void remove(item)} aria-label={`Stop tracking ${item.title} at ${item.company}`}><Trash2 aria-hidden /> Remove</Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
      {editing && (
        <TrackedForm
          item={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await query.refresh();
          }}
        />
      )}
    </>
  );
}

function TrackedForm({ item, onClose, onSaved }: { item: TrackedItem | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const id = useId();
  const [form, setForm] = useState<TrackedInput>(
    item
      ? { ...EMPTY, ...Object.fromEntries(Object.entries(item).map(([key, value]) => [key, value ?? ""])), interviewAt: item.interviewAt?.slice(0, 16) ?? "" }
      : EMPTY,
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (key: keyof TrackedInput) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const input: TrackedInput = {
      company: form.company.trim(),
      title: form.title.trim(),
      url: form.url?.trim() || null,
      status: form.status,
      appliedOn: form.appliedOn || null,
      interviewAt: form.interviewAt ? new Date(form.interviewAt).toISOString() : null,
      nextAction: form.nextAction?.trim() || null,
      nextActionOn: form.nextActionOn || null,
      followUpOn: form.followUpOn || null,
      notes: form.notes?.trim() || null,
    };
    try {
      if (item) await updateTracked(item.id, input);
      else await trackApplication(input);
      await onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={item ? "Edit application" : "Record an application"} description="Only you see this. The status is your own note.">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company" htmlFor={`${id}-company`} required><Input id={`${id}-company`} required maxLength={200} value={form.company} onChange={set("company")} /></Field>
          <Field label="Role" htmlFor={`${id}-title`} required><Input id={`${id}-title`} required maxLength={200} value={form.title} onChange={set("title")} /></Field>
        </div>
        <Field label="Job page (https://)" htmlFor={`${id}-url`}><Input id={`${id}-url`} type="url" pattern="https://.*" value={form.url ?? ""} onChange={set("url")} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Where it stands" htmlFor={`${id}-status`}>
            <Select id={`${id}-status`} value={form.status} onChange={set("status")}>
              {TRACKED_STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
            </Select>
          </Field>
          <Field label="Applied on" htmlFor={`${id}-applied`}><Input id={`${id}-applied`} type="date" value={form.appliedOn ?? ""} onChange={set("appliedOn")} /></Field>
          <Field label="Next step" htmlFor={`${id}-next`}><Input id={`${id}-next`} maxLength={300} placeholder="e.g. Send portfolio" value={form.nextAction ?? ""} onChange={set("nextAction")} /></Field>
          <Field label="Next step by" htmlFor={`${id}-next-on`}><Input id={`${id}-next-on`} type="date" value={form.nextActionOn ?? ""} onChange={set("nextActionOn")} /></Field>
          <Field label="Follow up on" htmlFor={`${id}-follow`}><Input id={`${id}-follow`} type="date" value={form.followUpOn ?? ""} onChange={set("followUpOn")} /></Field>
          <Field label="Interview" htmlFor={`${id}-interview`}><Input id={`${id}-interview`} type="datetime-local" value={form.interviewAt ?? ""} onChange={set("interviewAt")} /></Field>
        </div>
        <Field label="Notes" htmlFor={`${id}-notes`}><Textarea id={`${id}-notes`} rows={3} maxLength={4000} value={form.notes ?? ""} onChange={set("notes")} /></Field>
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </form>
    </Modal>
  );
}
