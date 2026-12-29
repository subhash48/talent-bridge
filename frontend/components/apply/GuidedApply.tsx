"use client";

import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { AnswerRecorder } from "@/components/apply/AnswerRecorder";
import { AnswerText } from "@/components/apply/AnswerText";
import { FollowUp } from "@/components/apply/FollowUp";
import { MethodChoice } from "@/components/apply/MethodChoice";
import { Reading } from "@/components/apply/Reading";
import { Review } from "@/components/apply/Review";
import { AuthAlert } from "@/components/auth/AuthAlert";
import { buttonStyles } from "@/components/ui/Button";
import type { Weekday } from "@/lib/days";
import { methodLabel, stepOf, type Step } from "@/lib/intake";
import { cn } from "@/lib/utils";
import { ApiError, errorMessage } from "@/services/api";
import { answerFollowUp, processDraft, readDraft, saveDraft } from "@/services/intake";
import type { Draft, DraftChanges, IntakeState, SaveOptions, SubmitResult } from "@/types/intake";

type Props = {
  intake: IntakeState;
  draft: Draft;
  applicant: { fullName: string; email: string; phone: string | null };
  workDays: readonly Weekday[];
  /** Apply with a résumé instead: the application in progress stays saved. */
  onResume: () => void;
};

const STEPS: { key: "answer" | "check" | "send"; label: string }[] = [
  { key: "answer", label: "Your answer" },
  { key: "check", label: "Follow-up" },
  { key: "send", label: "Check and send" },
];

const HEADINGS: Record<Step, string> = {
  answer: "Describe work you've done",
  reading: "Reading your answer",
  question: "One thing your answer didn't say",
  review: "Check what will be sent",
  done: "Application sent",
};

function position(step: Step): number {
  return step === "answer" || step === "reading" ? 0 : step === "question" ? 1 : 2;
}

/**
 * An application made by describing your experience, from the answer to Submit. The draft lives on the server, so
 * the page always shows the step the draft is at: after a refresh, in another tab or on another day.
 */
export function GuidedApply({ intake, draft: initial, applicant, workDays, onResume }: Props) {
  const [draft, setDraft] = useState(initial);
  const [manual, setManual] = useState(false);
  const [editing, setEditing] = useState(false);
  const [changing, setChanging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [epoch, setEpoch] = useState(0);
  const current = useRef(draft);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const heading = useRef<HTMLHeadingElement>(null);
  const natural = stepOf(draft, manual);
  // Changing an answer that has been read shows the answer step again, until it is read again or kept.
  if (editing && natural !== "review") setEditing(false);
  const step: Step = result ? "done" : editing && natural === "review" ? "answer" : natural;
  const reading = step === "reading";

  useEffect(() => {
    current.current = draft;
  });

  // The step changed: move to its heading, so a keyboard or a screen reader starts where the new content does.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus();
  }, [step]);

  // While the answer is being read, ask how far it has got.
  useEffect(() => {
    if (!reading) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const next = await readDraft(current.current.id).catch(() => null);
      if (next && !stopped) setDraft(next);
    }, 1500);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [reading]);

  /** One change at a time, each with the revision the last one returned. */
  const apply = useCallback((work: (latest: Draft) => Promise<Draft>): Promise<Draft | null> => {
    const run = queue.current.then(async () => {
      try {
        const next = await work(current.current);
        current.current = next;
        setDraft(next);
        setProblem(null);
        return next;
      } catch (error) {
        const code = error instanceof ApiError ? error.code : "";
        if (code === "stale_draft" || code === "still_reading") {
          const fresh = await readDraft(current.current.id).catch(() => null);
          if (fresh) {
            current.current = fresh;
            setDraft(fresh);
            if (code === "stale_draft") setEpoch((value) => value + 1);
          }
          setProblem(
            code === "stale_draft"
              ? "This application was changed in another tab, so the latest version is shown here now. Check it, then carry on."
              : "Your answer is still being read. This takes a moment.",
          );
        } else setProblem(errorMessage(error));
        return null;
      }
    });
    queue.current = run;
    return run;
  }, []);

  const save = useCallback((changes: DraftChanges, options?: SaveOptions) => apply((latest) => saveDraft(latest.id, latest.revision, changes, options)), [apply]);
  const read = useCallback(async () => {
    await apply((latest) => processDraft(latest.id));
  }, [apply]);
  const refresh = useCallback(async () => {
    await apply((latest) => readDraft(latest.id));
  }, [apply]);

  if (changing) {
    return <MethodChoice intake={intake} draft={draft} onDraft={(next) => { current.current = next; setDraft(next); setChanging(false); setManual(false); setEditing(false); setEpoch((value) => value + 1); }} onResume={onResume} onCancel={() => setChanging(false)} />;
  }

  if (result) {
    return (
      <div className="sky-card rounded-[20px] p-6 sm:p-8" role="status">
        <CheckCircle2 aria-hidden className="size-8 text-brand-ink" />
        <h2 ref={heading} tabIndex={-1} className="mt-4 text-2xl font-semibold text-ink focus:outline-none">
          {result.status === "submitted" ? "Application sent" : "You've already applied"}
        </h2>
        <p className="mt-3 text-charcoal">
          Your application for {result.jobTitle}
          {result.company ? ` at ${result.company}` : ""} is in your candidate portal, with exactly what you sent. You can withdraw it there, and you decide there whether a recording is ever shared.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={`/candidate/application/${result.applicationId}`} className={buttonStyles({ size: "lg" })}>View your application</Link>
          <Link href="/jobs" className={buttonStyles({ variant: "secondary", size: "lg" })}>Browse more jobs</Link>
        </div>
      </div>
    );
  }

  const at = position(step);
  return (
    <section className="sky-card rounded-[20px] p-5 sm:p-7">
      <ol className="flex flex-wrap gap-x-5 gap-y-1 text-xs" aria-label="Steps">
        {STEPS.map((item, index) => (
          <li key={item.key} aria-current={index === at ? "step" : undefined} className={cn("flex items-center gap-1.5", index === at ? "font-medium text-ink" : "text-stone")}>
            <span aria-hidden className={cn("flex size-5 items-center justify-center rounded-full text-[0.6875rem]", index <= at ? "bg-brand text-on-brand" : "border border-border-strong")}>{index + 1}</span>
            {item.label}
            {index < at && <span className="sr-only"> (done)</span>}
          </li>
        ))}
      </ol>
      <h2 ref={heading} tabIndex={-1} className="mt-5 text-lg font-semibold text-ink focus:outline-none">{HEADINGS[step]}</h2>
      <p className="mt-1 text-[13px] text-stone">
        {methodLabel(draft.method)}
        {step === "answer" && (
          <>
            {" · "}
            <button type="button" onClick={() => setChanging(true)} className="font-medium text-brand-ink underline-offset-4 hover:underline">Change</button>
          </>
        )}
      </p>
      {problem && <div className="mt-4"><AuthAlert>{problem}</AuthAlert></div>}
      <div className="mt-5">
        {step === "answer" && draft.method === "text" && (
          <>
            {draft.processingMessage && <div className="mb-4"><AuthAlert tone="info">{draft.processingMessage}</AuthAlert></div>}
            <AnswerText key={epoch} draft={draft} limits={intake.limits} save={save} onContinue={async () => { await read(); setEditing(false); }} />
          </>
        )}
        {step === "answer" && draft.method !== "text" && (
          <AnswerRecorder key={epoch} draft={draft} limits={intake.limits} save={save} onDraft={(next) => { current.current = next; setDraft(next); }} onSwitch={() => setChanging(true)} onKeep={editing ? () => setEditing(false) : undefined} />
        )}
        {step === "answer" && (
          <p className="mt-5 border-t border-border pt-4 text-[13px] text-charcoal">
            Prefer to fill the details in yourself?{" "}
            <button type="button" onClick={() => setManual(true)} className="font-medium text-brand-ink underline-offset-4 hover:underline">Skip the answer and add your examples by hand</button>
          </p>
        )}
        {step === "reading" && <Reading draft={draft} />}
        {step === "question" && draft.question && (
          <FollowUp
            key={draft.question.id}
            question={draft.question}
            onReply={async (choice, answer) => Boolean(await apply((latest) => answerFollowUp(latest.id, draft.question!.id, { choice, answer })))}
          />
        )}
        {step === "review" && (
          <Review
            key={epoch}
            draft={draft}
            company={intake.company}
            workDays={workDays}
            applicant={applicant}
            save={save}
            refresh={refresh}
            onSubmitted={setResult}
            onChangeAnswer={() => { setManual(false); setEditing(true); }}
            onReadAgain={read}
          />
        )}
      </div>
    </section>
  );
}
