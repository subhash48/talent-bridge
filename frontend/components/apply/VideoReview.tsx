"use client";

import { Pencil, RotateCcw, Undo2, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { RecordingLoader } from "@/components/media/RecordingLoader";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { clock } from "@/lib/recording";
import { NO_TRANSCRIPT, readyMedia } from "@/lib/video-apply";
import { errorMessage } from "@/services/api";
import { answerRecording, readAnswerAgain, type Applicant } from "@/services/video-applications";
import type { VideoAnswer, VideoChanges, VideoDraft } from "@/types/video-application";

type Props = {
  who: Applicant;
  draft: VideoDraft;
  onDraft: (draft: VideoDraft) => void;
  save: (changes: VideoChanges) => Promise<VideoDraft | null>;
  /** Record one answer again. */
  onRetake: (index: number) => void;
};

/**
 * The whole application before it is sent, question by question: the recording, what they said word for word, what
 * was read from it, and their own wording where they changed it. The three are always shown apart and labelled, and
 * wording that adds to what they said is marked as their clarification, never as something they said.
 */
export function VideoReview({ who, draft, onDraft, save, onRetake }: Props) {
  return (
    <ol className="flex flex-col gap-4">
      {draft.questions.map((answer, index) => (
        <ReviewAnswer key={answer.id} who={who} draft={draft} answer={answer} number={index + 1} onDraft={onDraft} save={save} onRetake={() => onRetake(index)} />
      ))}
    </ol>
  );
}

function ReviewAnswer({ who, draft, answer, number, onDraft, save, onRetake }: { who: Applicant; draft: VideoDraft; answer: VideoAnswer; number: number; onDraft: (draft: VideoDraft) => void; save: Props["save"]; onRetake: () => void }) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [wording, setWording] = useState(answer.edited?.text ?? answer.extracted?.answer ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const media = readyMedia(answer);
  const written = draft.method === "text";
  const reading = answer.processing === "transcribing" || answer.processing === "extracting";
  const read = answer.extracted;
  const facts = read?.facts ?? [];

  async function run(action: () => Promise<VideoDraft | null>) {
    setBusy(true);
    setNotice(null);
    try {
      const next = await action();
      if (next) onDraft(next);
      return next;
    } catch (error) {
      setNotice(errorMessage(error));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function keepWording() {
    if (await run(() => save({ answers: [{ id: answer.id, editedText: wording }] }))) setEditing(false);
  }

  return (
    <li className="rounded-[16px] border border-border bg-surface-raised p-5">
      <p className="text-xs font-medium text-stone">Question {number}{answer.required ? "" : " (optional)"}</p>
      <h3 className="mt-1 text-[1.0625rem] font-semibold text-ink">{answer.prompt}</h3>

      {!answer.answered ? (
        <div className="mt-3 flex flex-col gap-3">
          <p className="text-sm text-charcoal">{answer.required ? "Not answered yet. This question needs an answer." : "Not answered. You can leave it, or answer it now."}</p>
          <div><Button variant="secondary" onClick={onRetake}>{written ? "Write an answer" : "Record an answer"}</Button></div>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-4">
          {media && !written && (
            <RecordingLoader
              {...answerRecording(who, draft.id, media.id)}
              kind={media.kind}
              action={`Watch your answer${answer.durationMs ? ` (${clock(answer.durationMs)})` : ""}`}
              label={`Your answer to question ${number}`}
            />
          )}
          {reading && <p role="status" className="text-sm text-charcoal">Reading this answer… it takes a few seconds.</p>}
          {answer.processingMessage && !reading && <AuthAlert tone="info">{answer.processingMessage}</AuthAlert>}

          <section aria-labelledby={`${id}-said`}>
            <h4 id={`${id}-said`} className="text-[13px] font-semibold text-charcoal">{written ? "What you wrote" : "What you said, word for word"}</h4>
            <p className="mt-1 text-[0.9375rem] leading-relaxed text-ink whitespace-pre-line">
              {written ? answer.written : answer.transcript?.text ?? (reading ? "…" : "We don't have the words of this answer yet.")}
            </p>
          </section>

          {read && (
            <section aria-labelledby={`${id}-read`} className="rounded-[12px] bg-muted/60 p-3.5">
              <h4 id={`${id}-read`} className="text-[13px] font-semibold text-charcoal">What we read from it</h4>
              {read.answer ? (
                <p className="mt-1 text-[0.9375rem] text-ink">{read.answer}</p>
              ) : (
                <p className="mt-1 text-sm text-charcoal">We couldn&apos;t find an answer to this question in what you said. The employer sees your words as they are.</p>
              )}
              {read.missing.length > 0 && (
                <ul className="mt-2 flex list-disc flex-col gap-0.5 pl-5 text-[13px] text-charcoal">
                  {read.missing.map((note) => <li key={note}>{note}</li>)}
                </ul>
              )}
              {facts.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Details read from your answer">
                  {facts.map((fact) => (
                    <li key={fact.id} className={fact.removed ? "opacity-60" : undefined}>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised py-1 pr-1 pl-3 text-[13px] text-ink">
                        <span className={fact.removed ? "line-through" : undefined}>{fact.value}</span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void run(() => save({ answers: [{ id: answer.id, ...(fact.removed ? { restoreFacts: [fact.id] } : { removeFacts: [fact.id] }) }] }))}
                          className="inline-flex size-7 items-center justify-center rounded-full text-stone hover:bg-muted hover:text-ink"
                          aria-label={fact.removed ? `Put back “${fact.value}”` : `Leave out “${fact.value}”`}
                        >
                          {fact.removed ? <Undo2 aria-hidden className="size-3.5" /> : <X aria-hidden className="size-3.5" />}
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-stone">Everything here is in your own words above. The employer sees it as what you said about yourself, not as checked facts.</p>
            </section>
          )}

          {answer.edited && !editing && (
            <section aria-labelledby={`${id}-mine`} className="rounded-[12px] border border-brand-ink/25 bg-brand-soft p-3.5">
              <h4 id={`${id}-mine`} className="text-[13px] font-semibold text-ink">{answer.edited.material ? "Your clarification" : "Your wording"}</h4>
              <p className="mt-1 text-[0.9375rem] text-ink">{answer.edited.text}</p>
              <p className="mt-2 text-xs text-charcoal">
                {answer.edited.material
                  ? "It says something your recording doesn't, so the employer sees it as a clarification you added, next to what you said. It is never shown as a quote."
                  : "The employer sees it as your wording, next to what you said."}
              </p>
            </section>
          )}

          {editing ? (
            <div className="flex flex-col gap-2">
              <label htmlFor={`${id}-edit`} className="text-[13px] font-medium text-charcoal">Your answer, in your own words</label>
              <Textarea id={`${id}-edit`} rows={3} maxLength={1200} value={wording} onChange={(event) => setWording(event.target.value)} />
              <p className="text-xs text-stone">What you said stays as you said it. Anything you add here is shown as your clarification.</p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void keepWording()} loading={busy} disabled={!wording.trim()}>Keep this wording</Button>
                <Button variant="secondary" onClick={() => { setEditing(false); setWording(answer.edited?.text ?? read?.answer ?? ""); }}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {(answer.transcript || written || NO_TRANSCRIPT.has(answer.processingCode ?? "")) && !reading && (
                <LinkButton onClick={() => setEditing(true)}><Pencil aria-hidden className="size-3.5" /> {answer.edited ? "Change your wording" : "Correct or add to how it reads"}</LinkButton>
              )}
              {answer.edited && !reading && (
                <LinkButton onClick={() => void run(() => save({ answers: [{ id: answer.id, clearEdit: true }] }))}>Go back to what was read</LinkButton>
              )}
              {(answer.processing === "failed" || (answer.processing === "needs_input" && answer.processingCode !== "too_many_attempts")) && (
                <LinkButton onClick={() => void run(() => readAnswerAgain(who, draft.id, answer.id))}>Try reading it again</LinkButton>
              )}
              <LinkButton onClick={onRetake}><RotateCcw aria-hidden className="size-3.5" /> {written ? "Rewrite the answer" : "Record it again"}</LinkButton>
            </div>
          )}
          {notice && <AuthAlert>{notice}</AuthAlert>}
        </div>
      )}
    </li>
  );
}

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-brand-ink underline-offset-4 hover:underline sm:min-h-8">
      {children}
    </button>
  );
}
