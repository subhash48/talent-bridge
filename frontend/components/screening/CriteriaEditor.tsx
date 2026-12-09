"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { errorMessage } from "@/services/api";
import { approveCriteria } from "@/services/screening";
import type { CriteriaState, ScreeningCriterion, ScreeningSettings } from "@/types/screening";

type Props = { state: CriteriaState; onClose: () => void; onApproved: (state: CriteriaState) => void };

const SETTINGS: { key: keyof ScreeningSettings; label: string; help: string }[] = [
  { key: "equivalents", label: "Show related skills", help: "Rule 2: e.g. Flask for a Django requirement, shown as related, never as the same." },
  { key: "projects", label: "Count projects, internships and open source", help: "Rule 3: labelled with their context." },
  { key: "listedCounts", label: "Count skills that are only listed", help: "Rule 5: shown as partly evidenced." },
  { key: "candidateVisibility", label: "Let candidates see what was read and correct it", help: "Rule 14." },
];

const BLANK: ScreeningCriterion = { id: "", label: "", importance: "required", terms: [], minYears: null, category: "skill", alternatives: false, legal: false, notes: "" };

/** Approving a job's criteria: a new version with a reason. Earlier versions and results are never changed. */
export function CriteriaEditor({ state, onClose, onApproved }: Props) {
  const id = useId();
  const [criteria, setCriteria] = useState<ScreeningCriterion[]>(state.current?.criteria ?? state.draft);
  const [settings, setSettings] = useState<ScreeningSettings>(
    state.current?.settings ?? { equivalents: true, projects: true, listedCounts: true, candidateVisibility: true },
  );
  const [reason, setReason] = useState(state.current ? "" : "First version, from the job's requirements");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const update = (index: number, change: Partial<ScreeningCriterion>) => setCriteria(criteria.map((item, at) => (at === index ? { ...item, ...change } : item)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const kept = criteria.filter((item) => item.label.trim());
      onApproved(
        await approveCriteria(state.jobId, {
          criteria: kept.map(({ id: criterionId, ...item }) => ({ ...item, id: criterionId || undefined, label: item.label.trim() })),
          settings,
          reason: reason.trim(),
        }),
      );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Screening criteria: ${state.jobTitle}`} description="Every applicant is screened against the same approved criteria. Changes make a new version." className="max-w-3xl">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        {state.refused.length > 0 && (
          <div className="rounded-[12px] bg-caution/[0.08] p-3 text-[12.5px] text-ink ring-1 ring-caution/20">
            <p className="font-medium">Left out of the draft</p>
            <ul className="mt-1 list-disc pl-4">{state.refused.map((item) => <li key={item.text}>{item.text}: {item.reason}</li>)}</ul>
          </div>
        )}
        <ul className="flex flex-col gap-3">
          {criteria.map((item, index) => (
            <li key={item.id || `new-${index}`} className="rounded-[12px] bg-surface p-3 ring-1 ring-ink/[0.06]">
              <div className="grid gap-2 sm:grid-cols-[1fr_9rem_7rem_auto] sm:items-end">
                <Field label="Criterion" htmlFor={`${id}-label-${index}`}>
                  <Input id={`${id}-label-${index}`} value={item.label} maxLength={200} onChange={(event) => update(index, { label: event.target.value })} />
                </Field>
                <Field label="Importance" htmlFor={`${id}-importance-${index}`}>
                  <Select id={`${id}-importance-${index}`} value={item.importance} onChange={(event) => update(index, { importance: event.target.value as ScreeningCriterion["importance"] })}>
                    <option value="required">Required</option>
                    <option value="preferred">Preferred</option>
                  </Select>
                </Field>
                <Field label="Min. years" htmlFor={`${id}-years-${index}`}>
                  <Input id={`${id}-years-${index}`} type="number" min={0} max={40} value={item.minYears ?? ""} onChange={(event) => update(index, { minYears: event.target.value === "" ? null : Number(event.target.value) })} />
                </Field>
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${item.label || "this criterion"}`} onClick={() => setCriteria(criteria.filter((_, at) => at !== index))}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-center">
                <Field label="Words that show it (comma-separated)" htmlFor={`${id}-terms-${index}`}>
                  <Input
                    id={`${id}-terms-${index}`}
                    value={item.terms.join(", ")}
                    onChange={(event) => update(index, { terms: event.target.value.split(",").map((term) => term.trim()).filter(Boolean).slice(0, 8) })}
                  />
                </Field>
                <label className="flex items-center gap-2 text-[12.5px] text-charcoal">
                  <input type="checkbox" checked={item.alternatives} disabled={item.legal} onChange={(event) => update(index, { alternatives: event.target.checked })} />
                  Accept equivalent experience
                </label>
                <label className="flex items-center gap-2 text-[12.5px] text-charcoal">
                  <input type="checkbox" checked={item.legal} onChange={(event) => update(index, { legal: event.target.checked, alternatives: event.target.checked ? false : item.alternatives })} />
                  Legally required credential
                </label>
              </div>
            </li>
          ))}
        </ul>
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setCriteria([...criteria, { ...BLANK }])}>
          <Plus aria-hidden /> Add a criterion
        </Button>
        <fieldset className="flex flex-col gap-2 rounded-[12px] bg-surface p-3 ring-1 ring-ink/[0.06]">
          <legend className="px-1 text-[12.5px] font-medium text-ink">Rules for this job</legend>
          {SETTINGS.map((setting) => (
            <label key={setting.key} className="flex items-start gap-2 text-[12.5px] text-charcoal">
              <input type="checkbox" className="mt-0.5" checked={settings[setting.key]} onChange={(event) => setSettings({ ...settings, [setting.key]: event.target.checked })} />
              <span><span className="font-medium text-ink">{setting.label}.</span> {setting.help}</span>
            </label>
          ))}
        </fieldset>
        <Field label="Reason for this version" htmlFor={`${id}-reason`} required>
          <Input id={`${id}-reason`} required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Added Kubernetes after the team review" />
        </Field>
        <p className="text-[12px] text-stone">Criteria must be about the job: skills, experience and qualifications. Hirvello refuses criteria about a person&apos;s characteristics.</p>
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving || !reason.trim() || !criteria.some((item) => item.label.trim())}>
            {saving ? "Approving…" : state.current ? `Approve version ${state.current.version + 1}` : "Approve criteria"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
