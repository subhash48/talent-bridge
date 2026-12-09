"use client";

import { Sparkles, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { ApiError, errorMessage } from "@/services/api";
import { createGig, draftGig, publishGig, updateGig } from "@/services/gigs";
import { GIG_CATEGORIES, type GigDetail, type GigFields } from "@/types/gigs";

const BLANK: GigFields = {
  title: "", category: "tutoring", description: "", mode: "remote", location: null, budgetMin: null, budgetMax: null, currency: "USD",
  paymentUnit: "hour", recurrence: "one_time", sessionsPerWeek: null, duration: null, schedule: null, skills: [], contactPreference: "in_app", deadline: null,
};

/**
 * Post or edit a request. Describe it in your own words for a draft, review every field, save it as a draft, then
 * publish: nothing is listed until you choose to.
 */
export function GigRequestForm({ existing }: { existing?: GigDetail }) {
  const id = useId();
  const router = useRouter();
  const [text, setText] = useState("");
  const [fields, setFields] = useState<GigFields>(existing ? { ...BLANK, ...existing } : BLANK);
  const [problems, setProblems] = useState<string[]>([]);
  const [generator, setGenerator] = useState<"ai" | "rules" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "save" | "publish" | null>(null);
  const set = <K extends keyof GigFields>(key: K, value: GigFields[K]) => setFields((current) => ({ ...current, [key]: value }));
  const number = (value: string) => (value.trim() === "" ? null : Math.max(0, Math.min(100000, Math.round(Number(value)))));

  async function makeDraft() {
    setBusy("draft");
    setError(null);
    try {
      const draft = await draftGig(text.trim());
      if (draft.fields) setFields({ ...BLANK, ...draft.fields });
      setProblems(draft.problems);
      setGenerator(draft.generator);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  async function save(event: FormEvent, publish: boolean) {
    event.preventDefault();
    setBusy(publish ? "publish" : "save");
    setError(null);
    setProblems([]);
    try {
      const saved = existing ? await updateGig(existing.id, fields) : await createGig(fields);
      const result = publish && saved.status === "draft" ? await publishGig(saved.id) : saved;
      router.push(`/candidate/gigs/${result.id}`);
      router.refresh();
    } catch (failure) {
      const details = failure instanceof ApiError ? (failure.details as { problems?: string[] } | undefined) : undefined;
      if (details?.problems) setProblems(details.problems);
      else setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <CandidateHeader title={existing ? "Edit your request" : "Post a request"} subtitle="Hire someone for tutoring, coaching, design and more, with your Hirvello account." />
      {!existing && (
        <Card className="mb-5">
          <Field label="Describe what you need" htmlFor={`${id}-text`}>
            <Textarea id={`${id}-text`} rows={3} maxLength={1000} value={text} onChange={(event) => setText(event.target.value)}
              placeholder="e.g. I need a Python tutor twice a week, online, and my budget is $20 per hour." />
          </Field>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="ai" onClick={() => void makeDraft()} disabled={text.trim().length < 10 || busy !== null}>
              <Sparkles aria-hidden /> {busy === "draft" ? "Drafting…" : "Draft it for me"}
            </Button>
            {generator && <p className="text-[12.5px] text-stone">Drafted by {generator === "ai" ? "AI, from only what you said" : "Hirvello's rules"}. Check every field below.</p>}
          </div>
        </Card>
      )}

      {problems.length > 0 && (
        <div role="alert" className="mb-5 rounded-[14px] bg-caution/[0.08] p-4 text-[13px] text-ink ring-1 ring-caution/20">
          <p className="flex items-center gap-2 font-medium"><TriangleAlert aria-hidden className="size-4 text-caution" /> This can&apos;t be posted as it is</p>
          <ul className="mt-1 list-disc pl-6">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
        </div>
      )}

      <form onSubmit={(event) => void save(event, true)} className="flex flex-col gap-4">
        <Card className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" htmlFor={`${id}-title`} required className="sm:col-span-2">
            <Input id={`${id}-title`} required minLength={3} maxLength={120} value={fields.title} onChange={(event) => set("title", event.target.value)} />
          </Field>
          <Field label="Category" htmlFor={`${id}-category`}>
            <Select id={`${id}-category`} value={fields.category} onChange={(event) => set("category", event.target.value as GigFields["category"])}>
              {GIG_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </Select>
          </Field>
          <Field label="Where" htmlFor={`${id}-mode`}>
            <Select id={`${id}-mode`} value={fields.mode} onChange={(event) => set("mode", event.target.value as GigFields["mode"])}>
              <option value="remote">Remote</option>
              <option value="in_person">In person</option>
              <option value="either">Either</option>
            </Select>
          </Field>
          {fields.mode !== "remote" && (
            <Field label="Town or area (no street address)" htmlFor={`${id}-location`} required className="sm:col-span-2">
              <Input id={`${id}-location`} required maxLength={120} value={fields.location ?? ""} onChange={(event) => set("location", event.target.value || null)} />
            </Field>
          )}
          <Field label="What you need" htmlFor={`${id}-description`} required className="sm:col-span-2">
            <Textarea id={`${id}-description`} rows={5} required minLength={20} maxLength={4000} value={fields.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
            <Field label="Budget from" htmlFor={`${id}-min`}><Input id={`${id}-min`} type="number" min={0} value={fields.budgetMin ?? ""} onChange={(event) => set("budgetMin", number(event.target.value))} /></Field>
            <Field label="Budget up to" htmlFor={`${id}-max`}><Input id={`${id}-max`} type="number" min={0} value={fields.budgetMax ?? ""} onChange={(event) => set("budgetMax", number(event.target.value))} /></Field>
            <Field label="Per" htmlFor={`${id}-unit`}>
              <Select id={`${id}-unit`} value={fields.paymentUnit} onChange={(event) => set("paymentUnit", event.target.value as GigFields["paymentUnit"])}>
                <option value="hour">Hour</option><option value="session">Session</option><option value="week">Week</option><option value="month">Month</option><option value="fixed">In total</option>
              </Select>
            </Field>
            <Field label="Currency" htmlFor={`${id}-currency`}>
              <Select id={`${id}-currency`} value={fields.currency} onChange={(event) => set("currency", event.target.value)}>
                <option value="USD">USD</option><option value="GBP">GBP</option><option value="EUR">EUR</option><option value="CAD">CAD</option><option value="INR">INR</option>
              </Select>
            </Field>
          </div>
          <Field label="How often" htmlFor={`${id}-recurrence`}>
            <Select id={`${id}-recurrence`} value={fields.recurrence} onChange={(event) => set("recurrence", event.target.value as GigFields["recurrence"])}>
              <option value="one_time">One-time</option><option value="recurring">Recurring</option>
            </Select>
          </Field>
          {fields.recurrence === "recurring" && (
            <Field label="Times a week" htmlFor={`${id}-sessions`}>
              <Input id={`${id}-sessions`} type="number" min={1} max={14} value={fields.sessionsPerWeek ?? ""} onChange={(event) => set("sessionsPerWeek", event.target.value ? Math.min(14, Math.max(1, Number(event.target.value))) : null)} />
            </Field>
          )}
          <Field label="When (optional)" htmlFor={`${id}-schedule`}><Input id={`${id}-schedule`} maxLength={200} placeholder="e.g. weekday evenings" value={fields.schedule ?? ""} onChange={(event) => set("schedule", event.target.value || null)} /></Field>
          <Field label="For how long (optional)" htmlFor={`${id}-duration`}><Input id={`${id}-duration`} maxLength={120} placeholder="e.g. three months" value={fields.duration ?? ""} onChange={(event) => set("duration", event.target.value || null)} /></Field>
          <Field label="Skills (comma-separated)" htmlFor={`${id}-skills`}>
            <Input id={`${id}-skills`} value={fields.skills.join(", ")} onChange={(event) => set("skills", event.target.value.split(",").map((skill) => skill.trim()).filter(Boolean).slice(0, 10))} />
          </Field>
          <Field label="Respond by (optional)" htmlFor={`${id}-deadline`}><Input id={`${id}-deadline`} type="date" value={fields.deadline ?? ""} onChange={(event) => set("deadline", event.target.value || null)} /></Field>
          <Field label="How you'd like to talk" htmlFor={`${id}-contact`} className="sm:col-span-2">
            <Select id={`${id}-contact`} value={fields.contactPreference} onChange={(event) => set("contactPreference", event.target.value as GigFields["contactPreference"])}>
              <option value="in_app">Hirvello messages</option>
              <option value="video_call">A video call, arranged in messages</option>
              <option value="phone_after_agreement">Phone, once we&apos;ve agreed terms</option>
            </Select>
          </Field>
        </Card>
        <p className="text-[12.5px] text-stone">
          Others see your first name and last initial, never your email or phone. Hirvello doesn&apos;t handle payments or check backgrounds.
          Requests involving children aren&apos;t available yet.
        </p>
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {(!existing || existing.status === "draft") && <Button type="submit" size="lg" disabled={busy !== null}>{busy === "publish" ? "Publishing…" : "Publish request"}</Button>}
          <Button size="lg" variant="secondary" disabled={busy !== null} onClick={(event) => void save(event as unknown as FormEvent, false)}>
            {busy === "save" ? "Saving…" : existing && existing.status !== "draft" ? "Save changes" : "Save as draft"}
          </Button>
        </div>
      </form>
    </>
  );
}
