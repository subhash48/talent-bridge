"use client";

import { FileText, Mic, PenLine, Video } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { Button } from "@/components/ui/Button";
import { METHODS } from "@/lib/intake";
import { cn } from "@/lib/utils";
import { ApiError, errorMessage } from "@/services/api";
import { saveDraft, startDraft } from "@/services/intake";
import type { Draft, IntakeState, Method } from "@/types/intake";

type Way = Method | "resume";

const ICONS = { video: Video, voice: Mic, text: PenLine, resume: FileText } as const;

type Props = {
  intake: IntakeState;
  /** The application in progress, when the person is changing how they answer. */
  draft: Draft | null;
  onDraft: (draft: Draft) => void;
  /** They chose to apply with a résumé instead. */
  onResume: () => void;
  onCancel?: () => void;
};

/**
 * How to apply: a short video, a voice recording, a written answer, or a résumé as before. Recording is never
 * required, and nothing is switched on until the person agrees to it here.
 */
export function MethodChoice({ intake, draft, onDraft, onResume, onCancel }: Props) {
  const id = useId();
  const [way, setWay] = useState<Way>(draft?.method ?? "video");
  const [processing, setProcessing] = useState(Boolean(draft?.processingConsent));
  const [recording, setRecording] = useState(Boolean(draft?.recordingConsent));
  const [useProfile, setUseProfile] = useState(true);
  const [missing, setMissing] = useState<"processing" | "recording" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const minutes = Math.max(1, Math.round(intake.limits.maxSeconds / 60));
  const recorded = way === "video" || way === "voice";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (way === "resume") return onResume();
    setError(null);
    if (!processing) return setMissing("processing");
    if (recorded && !recording) return setMissing("recording");
    setMissing(null);
    setPending(true);
    try {
      onDraft(
        draft
          ? await saveDraft(draft.id, draft.revision, { method: way, recordingConsent: recorded })
          : await startDraft(intake.jobId, { method: way, processingConsent: true, recordingConsent: recorded, useProfile }),
      );
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "guided_not_available") {
        setError("This job has stopped taking applications this way. You can still apply with your résumé.");
        setWay("resume");
      } else setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  const options: { value: Way; label: string; detail: string }[] = [
    ...METHODS.map((item) => ({ value: item.value, label: item.label, detail: item.detail(minutes) })),
    { value: "resume", label: "Apply with your résumé", detail: "Upload a PDF or Word file, as usual." },
  ];

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="sky-card rounded-[20px] p-5 sm:p-7">
      <fieldset disabled={pending} className="min-w-0">
        <legend className="text-lg font-semibold text-ink">How would you like to apply?</legend>
        <p className="mt-1 text-sm text-charcoal">
          Describe work you&apos;ve done, in your own words. You&apos;ll see what was understood and can correct it before anything is sent. A résumé is optional.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {options.map((option) => {
            const Icon = ICONS[option.value];
            const chosen = way === option.value;
            return (
              <label
                key={option.value}
                className={cn(
                  "flex min-h-11 cursor-pointer items-start gap-3 rounded-[14px] border p-3.5 transition-colors duration-150 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand/40",
                  chosen ? "border-brand-ink bg-brand-soft" : "border-border bg-surface-raised hover:border-border-strong",
                )}
              >
                <input type="radio" name={`${id}-way`} value={option.value} checked={chosen} onChange={() => { setWay(option.value); setMissing(null); }} className="mt-1 size-4 shrink-0 accent-[var(--color-brand)]" />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Icon aria-hidden className="size-4 shrink-0 text-brand-ink" /> {option.label}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-charcoal">{option.detail}</span>
                </span>
              </label>
            );
          })}
        </div>

        {way !== "resume" && (
          <div className="mt-6 flex flex-col gap-3">
            {recorded && !intake.ai.transcription && (
              <AuthAlert tone="info">Recordings can&apos;t be turned into text right now. You can still record, and you&apos;ll be asked to type what you said. Or choose &ldquo;Write your answer&rdquo;.</AuthAlert>
            )}
            {!intake.ai.extraction && (
              <AuthAlert tone="info">Details can&apos;t be read out of answers automatically right now, so you&apos;ll add your work examples yourself. Your answer is kept exactly as you give it.</AuthAlert>
            )}
            <Consent id={`${id}-processing`} checked={processing} invalid={missing === "processing"} onChange={(value) => { setProcessing(value); setMissing(null); }}>
              I agree that Hirvello turns my answer into text and reads the work examples out of it, with the help of an AI service, so that I can check and correct them before I apply.
            </Consent>
            {recorded && (
              <Consent id={`${id}-recording`} checked={recording} invalid={missing === "recording"} onChange={(value) => { setRecording(value); setMissing(null); }}>
                I agree to be recorded. My recording is stored privately. {intake.company ?? "The employer"} reads the text and the details I approve, not the recording, and can open it only if they shortlist me, ask me, and I say yes.
              </Consent>
            )}
            {!draft && intake.profileExamples > 0 && (
              <Consent id={`${id}-profile`} checked={useProfile} onChange={setUseProfile}>
                Start from the {intake.profileExamples === 1 ? "example" : `${intake.profileExamples} examples`} in my career profile. I can leave any of them out.
              </Consent>
            )}
            {missing && (
              <p role="alert" className="text-[13px] text-danger">
                {missing === "processing" ? "Tick the first box to carry on, or apply with your résumé instead." : "Tick the box about being recorded to carry on, or choose to write your answer."}
              </p>
            )}
            <details className="text-[13px] text-charcoal">
              <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-ink underline-offset-4 hover:underline sm:min-h-0 sm:py-1">What happens to my answer</summary>
              <ul className="mt-1 flex list-disc flex-col gap-1.5 pl-5 leading-relaxed">
                <li>Nothing rates how you speak, look or sound. Only what you say about your work is read.</li>
                <li>You decide what is sent: every detail can be corrected, and any example left out.</li>
                {recorded && <li>Your recording is deleted {intake.limits.recordingDays} days after you apply, and sooner if you delete it or withdraw your application.</li>}
                <li>An application you don&apos;t finish is deleted after {intake.limits.draftDays} days.</li>
                <li>Applying is free, however you apply.</li>
              </ul>
            </details>
          </div>
        )}
      </fieldset>
      {error && <div className="mt-5"><AuthAlert>{error}</AuthAlert></div>}
      <div className="mt-6 flex flex-wrap gap-3">
        <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
          {pending ? "One moment…" : "Continue"}
        </Button>
        {onCancel && (
          <Button variant="secondary" size="lg" onClick={onCancel} disabled={pending} className="w-full sm:w-auto">
            Back
          </Button>
        )}
      </div>
    </form>
  );
}

function Consent({ id, checked, invalid, onChange, children }: { id: string; checked: boolean; invalid?: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label htmlFor={id} className={cn("flex items-start gap-2.5 rounded-[12px] border p-3 text-[13px] leading-relaxed text-charcoal", invalid ? "border-danger/60" : "border-border")}>
      <input id={id} type="checkbox" checked={checked} aria-invalid={invalid || undefined} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
      <span>{children}</span>
    </label>
  );
}
