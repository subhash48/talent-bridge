"use client";

import { Clock, Info, Lock, Star } from "lucide-react";
import { useEffect, useState } from "react";

import { RecordingLoader } from "@/components/media/RecordingLoader";
import { Button } from "@/components/ui/Button";
import { clock } from "@/lib/recording";
import { cn } from "@/lib/utils";
import { ACCOMMODATION_LABELS, ANSWER_SOURCE_LABELS, EVIDENCE_LABELS, EVIDENCE_TONES, seekFor } from "@/lib/video-apply";
import { ApiError, errorMessage } from "@/services/api";
import { questionRecordingPath, videoAnswers } from "@/services/application-questions";
import { requestRecording, shortlist } from "@/services/evidence";
import type { EvidenceStatus, QuestionEvidence, VideoAnswers as Answers } from "@/types/video-application";

type Loaded = { phase: "loading" } | { phase: "none" } | { phase: "failed"; message: string } | { phase: "ready"; answers: Answers };

/**
 * A video application as the employer reads it, without watching anything: each question with the answer, the
 * passage it rests on and when it was said, and a status in words; each requirement likewise. What the candidate
 * says is shown as theirs, never as checked, and nothing is scored or ranked. The recordings open only after a
 * shortlist, a request and the candidate's yes, and then at the moment of the passage.
 */
export function VideoAnswers({ applicationId, name }: { applicationId: string; name: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ phase: "loading" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [seek, setSeek] = useState<Record<string, { ms: number } | null>>({});

  const [version, setVersion] = useState(0);

  // Read again after anything here changes (a shortlist, a request).
  useEffect(() => {
    let live = true;
    videoAnswers(applicationId)
      .then((answers) => live && setLoaded({ phase: "ready", answers }))
      .catch((error) => {
        if (!live) return;
        if (error instanceof ApiError && error.status === 404) setLoaded({ phase: "none" });
        else setLoaded({ phase: "failed", message: errorMessage(error) });
      });
    return () => {
      live = false;
    };
  }, [applicationId, version]);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setVersion((value) => value + 1);
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (loaded.phase === "loading") return <p role="status" className="text-sm text-stone">Loading their answers…</p>;
  if (loaded.phase === "none") return <p className="text-sm text-stone">{name} applied without answering your questions.</p>;
  if (loaded.phase === "failed") return <p role="alert" className="text-sm text-danger">{loaded.message}</p>;
  const { answers } = loaded;
  const { recording } = answers;

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 rounded-[12px] bg-muted/70 p-3 text-[13px] text-charcoal">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" />
        <span>{answers.notice}</span>
      </p>
      {answers.accommodation && (
        <p className="text-[13px] text-charcoal">
          <span className="font-medium text-ink">Adjustment asked for:</span> {answers.accommodation.types.map((type) => ACCOMMODATION_LABELS[type]).join(", ")}
          {answers.accommodation.note ? `. “${answers.accommodation.note}”` : ""}
        </p>
      )}

      <ol className="flex flex-col gap-3">
        {answers.questions.map((question, index) => (
          <Question
            key={question.id}
            applicationId={applicationId}
            question={question}
            number={index + 1}
            canPlay={recording.canPlay}
            seek={seek[question.id] ?? null}
            onSeek={(ms) => setSeek({ ...seek, [question.id]: ms })}
          />
        ))}
      </ol>

      {answers.requirements.length > 0 && (
        <section aria-label="Your requirements">
          <h4 className="text-[13px] font-semibold text-charcoal">Your requirements</h4>
          <ul className="mt-2 flex flex-col gap-2">
            {answers.requirements.map((item) => (
              <li key={item.requirement} className="rounded-[10px] border border-border p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-ink">{item.requirement}</span>
                  <StatusChip status={item.status} />
                </div>
                <p className="mt-0.5 text-xs text-stone">{item.statusReason}</p>
                {item.excerpt && <p className="mt-1 text-[13px] text-charcoal">&ldquo;{item.excerpt.text}&rdquo;{item.excerpt.startMs !== null && <span className="text-stone"> · at {clock(item.excerpt.startMs)}</span>}</p>}
                {item.clarification && <p className="mt-1 text-[13px] text-charcoal"><span className="font-medium">Candidate-provided clarification:</span> {item.clarification}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Recordings" className="rounded-[12px] border border-border p-3">
        <p className="flex items-start gap-2 text-[13px] text-charcoal">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-stone" />
          <span>{recording.why}</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {!answers.shortlisted && (
            <Button variant="secondary" size="md" loading={busy} onClick={() => void act(() => shortlist(applicationId))}>
              <Star aria-hidden /> Shortlist
            </Button>
          )}
          {recording.canRequest && (
            <Button variant="secondary" size="md" loading={busy} onClick={() => void act(() => requestRecording(applicationId, null))}>
              Ask {name} to share their recordings
            </Button>
          )}
        </div>
        {notice && <p role="alert" className="mt-2 text-[13px] text-danger">{notice}</p>}
      </section>
    </div>
  );
}

function StatusChip({ status }: { status: EvidenceStatus }) {
  return <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", EVIDENCE_TONES[status])}>{EVIDENCE_LABELS[status]}</span>;
}

function Question({
  applicationId,
  question,
  number,
  canPlay,
  seek,
  onSeek,
}: {
  applicationId: string;
  question: QuestionEvidence;
  number: number;
  canPlay: boolean;
  seek: { ms: number } | null;
  onSeek: (seek: { ms: number } | null) => void;
}) {
  const excerptSeek = seekFor(question.excerpt);
  return (
    <li className="rounded-[12px] border border-border bg-surface-raised p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-semibold text-ink">{number}. {question.prompt}{question.required ? "" : <span className="font-normal text-stone"> (optional)</span>}</p>
        <StatusChip status={question.status} />
      </div>
      <p className="mt-0.5 text-xs text-stone">{question.statusReason}</p>

      {question.answer && (
        <div className="mt-2">
          <p className="text-[11px] font-medium tracking-wide text-faint uppercase">{ANSWER_SOURCE_LABELS[question.answerSource]}</p>
          <p className="text-[0.9375rem] text-ink">{question.answer}</p>
        </div>
      )}
      {question.excerpt && (
        <blockquote className="mt-2 border-l-2 border-brand-ink/40 pl-3 text-[13px] text-charcoal">
          &ldquo;{question.excerpt.text}&rdquo;
          {question.excerpt.startMs !== null && (
            canPlay && question.mediaId ? (
              <button type="button" onClick={() => onSeek(excerptSeek)} className="ml-1.5 inline-flex items-center gap-1 text-brand-ink underline-offset-4 hover:underline">
                <Clock aria-hidden className="size-3" /> at {clock(question.excerpt.startMs)}
              </button>
            ) : (
              <span className="ml-1.5 text-stone">at {clock(question.excerpt.startMs)}</span>
            )
          )}
        </blockquote>
      )}
      {question.facts.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="What they say about themselves">
          {question.facts.map((fact) => (
            <li key={fact.id} className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-charcoal">Says: {fact.value}</li>
          ))}
        </ul>
      )}
      {question.missing.length > 0 && (
        <ul className="mt-2 flex list-disc flex-col gap-0.5 pl-5 text-xs text-stone">
          {question.missing.map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}
      {question.clarification && (
        <div className="mt-2 rounded-[10px] bg-brand-soft/70 p-2.5">
          <p className="text-[11px] font-medium tracking-wide text-brand-ink uppercase">{question.clarificationMaterial ? "Candidate-provided clarification" : "Their own wording"}</p>
          <p className="text-[13px] text-ink">{question.clarification}</p>
          {question.clarificationMaterial && <p className="mt-0.5 text-xs text-stone">Added after recording. It isn&apos;t in what they said.</p>}
        </div>
      )}
      {question.transcript && (
        <details className="mt-2 text-[13px] text-charcoal">
          <summary className="min-h-8 cursor-pointer font-medium text-brand-ink">Everything they said{question.durationMs ? ` (${clock(question.durationMs)})` : ""}</summary>
          <p className="mt-1 leading-relaxed">{question.transcript.text}</p>
        </details>
      )}
      {canPlay && question.mediaId && question.mediaKind && (
        <div className="mt-3">
          <RecordingLoader
            path={questionRecordingPath(applicationId, question.mediaId)}
            kind={question.mediaKind}
            action="Watch this answer"
            label={`Their answer to question ${number}`}
            seek={seek}
          />
        </div>
      )}
    </li>
  );
}
