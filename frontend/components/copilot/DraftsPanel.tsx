"use client";

import { Check, Copy, PenLine, RotateCw, Save } from "lucide-react";
import { useId, useState } from "react";

import { GeneratorNote, PanelError } from "@/components/copilot/parts";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toaster";
import { useRequest } from "@/hooks/useRequest";
import { quoteText } from "@/lib/evidence";
import { errorMessage } from "@/services/api";
import { draftDocument, saveDocument } from "@/services/career";
import { DOCUMENT_KINDS, type DocumentKind, type Draft } from "@/types/career";
import type { JobOrigin } from "@/types/careers";

type Props = { jobId: string; origin: JobOrigin; resumeId: string };

/** Module C: drafts the candidate edits, copies and sends themselves. Hirvello never sends them. */
export function DraftsPanel({ jobId, origin, resumeId }: Props) {
  const id = useId();
  const toast = useToast();
  const [kind, setKind] = useState<DocumentKind>("outreach_email");
  const [recipient, setRecipient] = useState("");
  const [instructions, setInstructions] = useState("");
  const [edited, setEdited] = useState<{ subject: string; body: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRequest(async () => {
    const draft = await draftDocument({ jobId, origin, resumeId, kind, recipient: recipient.trim() || null, instructions: instructions.trim() || null });
    setEdited({ subject: draft.subject ?? "", body: draft.body });
    setCopied(false);
    return draft;
  });
  const draft: Draft | undefined = request.data;

  async function copy() {
    if (!edited) return;
    try {
      await navigator.clipboard.writeText(edited.subject ? `Subject: ${edited.subject}\n\n${edited.body}` : edited.body);
      setCopied(true);
    } catch {
      toast({ title: "Couldn't copy", description: "Your browser didn't allow it. Select the text and copy it instead.", tone: "error" });
    }
  }

  async function save() {
    if (!draft || !edited) return;
    setSaving(true);
    try {
      await saveDocument({ kind: draft.kind, title: draft.title, body: edited.subject ? `Subject: ${edited.subject}\n\n${edited.body}` : edited.body, job: { jobId, origin } });
      toast({ title: "Saved to your drafts", description: "Find it under Drafts in your portal.", tone: "success" });
    } catch (error) {
      toast({ title: "Couldn't save the draft", description: errorMessage(error), tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className="text-[13px] font-medium text-ink">What would you like to write?</legend>
        <div role="radiogroup" className="mt-2 flex flex-wrap gap-2">
          {DOCUMENT_KINDS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={kind === option.value}
              onClick={() => setKind(option.value)}
              className={
                kind === option.value
                  ? "min-h-9 rounded-full bg-brand px-3.5 text-[13px] font-medium text-on-brand"
                  : "min-h-9 rounded-full bg-overlay px-3.5 text-[13px] font-medium text-charcoal ring-1 ring-ink/10 hover:text-ink"
              }
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="To (optional)" htmlFor={`${id}-to`}>
          <Input id={`${id}-to`} value={recipient} maxLength={100} placeholder="A name you know, e.g. Dana" onChange={(event) => setRecipient(event.target.value)} />
        </Field>
        <Field label="Anything to include (optional)" htmlFor={`${id}-notes`}>
          <Input
            id={`${id}-notes`}
            value={instructions}
            maxLength={500}
            placeholder="e.g. mention I'm relocating to Austin"
            onChange={(event) => setInstructions(event.target.value)}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void request.run()} disabled={request.loading}>
          {draft ? <RotateCw aria-hidden /> : <PenLine aria-hidden />}
          {request.loading ? "Writing…" : draft ? "Write another" : "Write a draft"}
        </Button>
        <p className="text-[12.5px] text-stone">Hirvello never sends anything. You copy it and send it yourself.</p>
      </div>

      {request.error && <PanelError message={request.error} />}

      {draft && edited && (
        <div className="flex flex-col gap-3 rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]" aria-live="polite">
          {draft.subject !== null && (
            <Field label="Subject" htmlFor={`${id}-subject`}>
              <Input id={`${id}-subject`} value={edited.subject} onChange={(event) => setEdited({ ...edited, subject: event.target.value })} />
            </Field>
          )}
          <Field label="Message" htmlFor={`${id}-body`}>
            <Textarea id={`${id}-body`} rows={10} value={edited.body} onChange={(event) => setEdited({ ...edited, body: event.target.value })} />
          </Field>
          {draft.kind === "linkedin_note" && (
            <p className={edited.body.length > 300 ? "text-[12px] text-danger" : "text-[12px] text-stone"}>{edited.body.length} / 300 characters</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void copy()}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void save()} disabled={saving}>
              <Save aria-hidden />
              {saving ? "Saving…" : "Save to my drafts"}
            </Button>
          </div>
          <GeneratorNote generator={draft.generator} />
          {draft.notes.map((note) => (
            <p key={note} className="text-[12px] text-stone">{note}</p>
          ))}
          {draft.groundedOn.length > 0 && (
            <details className="text-[13px]">
              <summary className="cursor-pointer font-medium text-ink">Based on these lines of your résumé</summary>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-charcoal">
                {draft.groundedOn.map((line) => (
                  <li key={line}>{quoteText(line)}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
