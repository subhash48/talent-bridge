"use client";

import { CheckCircle2, CircleCheck, Circle as CircleIcon, Clock, HandHelping, ListChecks } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";

import { QuestionRecorder } from "@/components/apply/QuestionRecorder";
import { VideoReview } from "@/components/apply/VideoReview";
import { AuthAlert } from "@/components/auth/AuthAlert";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Textarea";
import { dayLabel, type Weekday } from "@/lib/days";
import { cn } from "@/lib/utils";
import {
  ACCOMMODATION_LABELS,
  ANSWER_STATE_LABELS,
  answerState,
  forgetToken,
  keepToken,
  nextQuestion,
  phoneProblem,
  progressLabel,
  savedToken,
  stepOf,
  stillReading,
  type VideoStep,
} from "@/lib/video-apply";
import { ApiError, errorMessage } from "@/services/api";
import {
  readVideoDraft,
  saveVideoDraft,
  startAsGuest,
  startSignedIn,
  submitVideoDraft,
  type Applicant,
} from "@/services/video-applications";
import type { AccommodationType, VideoChanges, VideoDraft, VideoState, VideoSubmitResult } from "@/types/video-application";

type Props = {
  state: VideoState;
  /** Signed in to the candidate portal, or applying as a guest. */
  signedIn: boolean;
};

const session = () => (typeof window === "undefined" ? null : window.sessionStorage);

/**
 * Applying to a job on video, by answering the employer's questions one at a time: contact details and consent, then
 * each question recorded live (up to a minute each), then the whole application to check and correct, then send.
 * No résumé, no LinkedIn and no typed essay: the answers are the application. An applicant who can't record asks
 * for an adjustment (more time, voice only, or written answers), which the employer sees with the application.
 */
export function VideoApply({ state, signedIn }: Props) {
  const [who, setWho] = useState<Applicant | null>(signedIn ? { kind: "candidate" } : null);
  const [draft, setDraft] = useState<VideoDraft | null>(state.draft?.status === "open" ? state.draft : null);
  const [step, setStep] = useState<VideoStep>(stepOf(state.draft?.status === "open" ? state.draft : null));
  const [index, setIndex] = useState(() => (state.draft ? nextQuestion(state.draft) : 0));
  const [sent, setSent] = useState<VideoSubmitResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  // A guest who refreshes carries on from this tab's copy of their token.
  useEffect(() => {
    if (signedIn) return;
    const saved = savedToken(session(), state.jobId);
    if (!saved) return;
    const guest: Applicant = { kind: "guest", token: saved.token };
    readVideoDraft(guest, saved.draftId)
      .then((found) => {
        if (found.status !== "open") return forgetToken(session(), state.jobId);
        setWho(guest);
        setDraft(found);
        setStep(stepOf(found));
        setIndex(nextQuestion(found));
      })
      .catch(() => forgetToken(session(), state.jobId));
  }, [signedIn, state.jobId]);

  // While an answer is being read, look again every couple of seconds.
  const reading = draft ? stillReading(draft) : false;
  useEffect(() => {
    if (!reading || !draft || !who) return;
    const timer = window.setTimeout(() => {
      readVideoDraft(who, draft.id).then(setDraft).catch(() => undefined);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [reading, draft, who]);

  const save = useCallback(
    async (changes: VideoChanges): Promise<VideoDraft | null> => {
      if (!who || !draft) return null;
      try {
        const next = await saveVideoDraft(who, draft.id, draft.revision, changes);
        setDraft(next);
        return next;
      } catch (error) {
        if (error instanceof ApiError && error.code === "stale_draft") {
          const fresh = await readVideoDraft(who, draft.id);
          setDraft(fresh);
          throw new Error("This application changed in another tab. We've loaded the latest version: try that again.");
        }
        throw error;
      }
    },
    [who, draft],
  );

  if (state.applied && state.applicationId) {
    return <Applied title="You've applied for this job" body={`Your application for ${state.jobTitle} at ${state.company} is in your candidate portal.`} applicationId={state.applicationId} />;
  }

  if (sent) {
    const guest = who?.kind === "guest";
    return (
      <Applied
        title={sent.status === "already_submitted" ? "You've already applied" : "Application sent"}
        body={
          guest
            ? sent.portalLink && sent.portalLink !== "unavailable"
              ? `We've emailed ${sent.email ?? "you"} a link to your candidate portal, where you can follow your application to ${sent.jobTitle}.`
              : `${sent.company ?? "The employer"} has your answers for ${sent.jobTitle}. They'll contact you on the details you gave.`
            : `Your application for ${sent.jobTitle} is in your candidate portal.`
        }
        applicationId={guest ? null : sent.applicationId}
      />
    );
  }

  if (!draft || !who || step === "details") {
    return (
      <Details
        state={state}
        signedIn={signedIn}
        draft={draft}
        onStarted={(next, applicant) => {
          setWho(applicant);
          setDraft(next);
          setStep(stepOf(next) === "review" ? "review" : "record");
          setIndex(nextQuestion(next));
        }}
      />
    );
  }

  const current = draft.questions[Math.min(index, draft.questions.length - 1)];
  const allRequired = draft.questions.every((answer) => !answer.required || answer.answered);

  return (
    <div className="flex flex-col gap-6">
      <div className="sky-card rounded-[20px] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-medium text-ink" aria-live="polite">{progressLabel(draft)}</p>
          <Button variant="ghost" size="sm" onClick={() => setAdjusting(true)}><HandHelping aria-hidden /> Need an adjustment?</Button>
        </div>
        {draft.accommodation && (
          <p className="mt-2 text-[13px] text-charcoal">
            Adjustment: {draft.accommodation.types.map((type) => ACCOMMODATION_LABELS[type]).join(", ")}. The employer sees this with your application.
          </p>
        )}
        <ol className="mt-4 flex flex-col gap-1.5" aria-label="Questions">
          {draft.questions.map((answer, at) => {
            const status = answerState(answer, draft.method);
            const done = status !== "empty" && status !== "uploading";
            return (
              <li key={answer.id}>
                <button
                  type="button"
                  onClick={() => { setIndex(at); setStep("record"); }}
                  aria-current={step === "record" && at === index ? "step" : undefined}
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted",
                    step === "record" && at === index && "bg-brand-soft",
                  )}
                >
                  {done ? <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-faint" />}
                  <span className="min-w-0 flex-1">
                    <span className="text-ink">{at + 1}. {answer.prompt}</span>
                    <span className="block text-xs text-stone">{answer.required ? "" : "Optional · "}{ANSWER_STATE_LABELS[status]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          {step === "record" ? (
            <Button variant={allRequired ? "primary" : "secondary"} onClick={() => setStep("review")} disabled={!allRequired}>
              <ListChecks aria-hidden /> Review my application
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setStep("record")}>Back to the questions</Button>
          )}
        </div>
      </div>

      {notice && <AuthAlert>{notice}</AuthAlert>}

      {step === "record" && current && (
        <section aria-labelledby="question-heading" className="sky-card rounded-[20px] p-5 sm:p-7">
          <p className="text-sm font-medium text-brand-ink">Question {index + 1} of {draft.questions.length}{current.required ? "" : " · optional"}</p>
          <h2 id="question-heading" className="mt-2 text-xl font-semibold text-ink sm:text-2xl">{current.prompt}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-stone">
            <Clock aria-hidden className="size-3.5" /> {draft.method === "text" ? "Write your answer" : `Up to ${draft.limits.answerSeconds} seconds`}
          </p>
          <div className="mt-5">
            {draft.method === "text" ? (
              <WrittenAnswer key={current.id} answer={current.written ?? ""} save={(written) => save({ answers: [{ id: current.id, written }] })} onDone={() => setIndex(nextAfter(draft, index))} />
            ) : (
              <QuestionRecorder
                key={`${current.id}-${draft.method}-${draft.limits.answerSeconds}`}
                who={who}
                draft={draft}
                answer={current}
                number={index + 1}
                onDraft={setDraft}
                onDone={() => {
                  const after = nextAfter(draft, index);
                  if (after === index) setStep("review");
                  else setIndex(after);
                }}
              />
            )}
          </div>
          {!current.required && !current.answered && (
            <div className="mt-4">
              <button type="button" onClick={() => { const after = nextAfter(draft, index); if (after === index) setStep("review"); else setIndex(after); }} className="text-[13px] font-medium text-brand-ink underline-offset-4 hover:underline">
                Skip this question
              </button>
            </div>
          )}
        </section>
      )}

      {step === "review" && (
        <section aria-labelledby="review-heading" className="flex flex-col gap-5">
          <div>
            <h2 id="review-heading" className="text-xl font-semibold text-ink">Check your application</h2>
            <p className="mt-1 text-sm text-charcoal">This is what {state.company} will read. Correct anything that was read wrongly, leave out any detail, or record an answer again.</p>
          </div>
          <VideoReview who={who} draft={draft} onDraft={setDraft} save={save} onRetake={(at) => { setIndex(at); setStep("record"); }} />
          <Send
            draft={draft}
            company={state.company}
            onSend={async () => {
              setNotice(null);
              try {
                const result = await submitVideoDraft(who, draft.id, draft.revision);
                if (who.kind === "guest") forgetToken(session(), state.jobId);
                setSent(result);
              } catch (error) {
                if (error instanceof ApiError && error.code === "stale_draft") setDraft(await readVideoDraft(who, draft.id));
                setNotice(errorMessage(error));
              }
            }}
          />
        </section>
      )}

      <Adjustment
        open={adjusting}
        draft={draft}
        onClose={() => setAdjusting(false)}
        save={async (types, note, recordingConsent) => {
          const next = await save({ accommodation: { types, note }, ...(recordingConsent ? { recordingConsent: true } : {}) });
          if (next) setAdjusting(false);
        }}
      />
    </div>
  );
}

/** The next question to go to after `index`: the next unanswered one, else the same index (all done). */
function nextAfter(draft: VideoDraft, index: number): number {
  for (let at = index + 1; at < draft.questions.length; at += 1) if (!draft.questions[at].answered) return at;
  for (let at = 0; at < index; at += 1) if (!draft.questions[at].answered && draft.questions[at].required) return at;
  return index;
}

function Applied({ title, body, applicationId }: { title: string; body: string; applicationId: string | null }) {
  return (
    <div className="sky-card rounded-[20px] p-6 sm:p-8" role="status">
      <CheckCircle2 aria-hidden className="size-8 text-brand-ink" />
      <h2 className="mt-4 text-2xl font-semibold text-ink">{title}</h2>
      <p className="mt-3 text-charcoal">{body}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {applicationId && <Link href={`/candidate/application/${applicationId}`} className={buttonStyles({ size: "lg" })}>View your application</Link>}
        <Link href="/jobs" className={buttonStyles({ variant: "secondary", size: "lg" })}>Browse more jobs</Link>
      </div>
    </div>
  );
}

function Details({ state, signedIn, draft, onStarted }: { state: VideoState; signedIn: boolean; draft: VideoDraft | null; onStarted: (draft: VideoDraft, who: Applicant) => void }) {
  const id = useId();
  const [fullName, setFullName] = useState(draft?.contact.fullName ?? state.applicant?.fullName ?? "");
  const [email, setEmail] = useState(draft?.contact.email ?? state.applicant?.email ?? "");
  const [phone, setPhone] = useState(draft?.contact.phone ?? state.applicant?.phone ?? "");
  const [days, setDays] = useState<Weekday[]>(draft?.contact.availability ?? []);
  const [processing, setProcessing] = useState(draft?.processingConsent ?? false);
  const [recording, setRecording] = useState(draft?.recordingConsent ?? false);
  const [writeInstead, setWriteInstead] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const minutes = Math.max(1, Math.round((state.questions.length * state.limits.answerSeconds) / 60));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!signedIn && !fullName.trim()) found.fullName = "Enter your full name.";
    if (!signedIn && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) found.email = "Enter your email address.";
    const phoneIssue = phoneProblem(phone);
    if (phoneIssue) found.phone = phoneIssue;
    if (state.workDays.length && !days.length) found.days = "Choose the days you can work.";
    if (!processing) found.processing = "Tick this box to carry on.";
    if (!recording && !writeInstead) found.recording = "Tick this box to carry on, or choose to write your answers instead.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setPending(true);
    setError(null);
    const input = {
      processingConsent: true,
      recordingConsent: recording && !writeInstead,
      phone: phone.trim(),
      availability: days,
      ...(writeInstead ? { accommodation: { types: ["written" as const], note: null } } : {}),
    };
    try {
      if (signedIn) {
        onStarted(await startSignedIn(state.jobId, input), { kind: "candidate" });
      } else {
        const { draft: started, token } = await startAsGuest(state.jobId, { ...input, fullName: fullName.trim(), email: email.trim() });
        keepToken(session(), state.jobId, started.id, token);
        onStarted(started, { kind: "guest", token });
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === "sign_in_required"
          ? `${cause.message} Use the sign-in above, and your application carries on in your candidate portal.`
          : errorMessage(cause),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <section aria-labelledby={`${id}-questions`} className="sky-card rounded-[20px] p-5 sm:p-7">
        <h2 id={`${id}-questions`} className="text-lg font-semibold text-ink">{state.company} asks {state.questions.length === 1 ? "one question" : `${state.questions.length} questions`}</h2>
        <p className="mt-1 text-sm text-charcoal">
          You answer each one in a short video, one at a time: up to {state.limits.answerSeconds} seconds each, about {minutes} {minutes === 1 ? "minute" : "minutes"} in all. You can watch every answer back and record it again before you send anything.
        </p>
        <ol className="mt-4 flex list-decimal flex-col gap-1.5 pl-5 text-[0.9375rem] text-ink">
          {state.questions.map((question) => (
            <li key={question.id}>{question.prompt}{question.required ? "" : <span className="text-stone"> (optional)</span>}</li>
          ))}
        </ol>
      </section>

      <section aria-labelledby={`${id}-you`} className="sky-card rounded-[20px] p-5 sm:p-7">
        <h2 id={`${id}-you`} className="text-lg font-semibold text-ink">Your details</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor={`${id}-name`} error={errors.fullName} required>
            <Input id={`${id}-name`} autoComplete="name" value={fullName} disabled={signedIn} onChange={(event) => setFullName(event.target.value)} aria-invalid={Boolean(errors.fullName) || undefined} />
          </Field>
          <Field label="Email" htmlFor={`${id}-email`} error={errors.email} required>
            <Input id={`${id}-email`} type="email" autoComplete="email" value={email} disabled={signedIn} onChange={(event) => setEmail(event.target.value)} aria-invalid={Boolean(errors.email) || undefined} />
          </Field>
          <Field label="Phone" htmlFor={`${id}-phone`} error={errors.phone} required>
            <Input id={`${id}-phone`} type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} aria-invalid={Boolean(errors.phone) || undefined} placeholder="+1 512 555 0142" />
          </Field>
        </div>
        {signedIn && <p className="mt-2 text-xs text-stone">Your name and email come from your Hirvello account.</p>}
        {!signedIn && <p className="mt-2 text-xs text-stone">{state.company} uses your phone number and email only about this application.</p>}
        {state.workDays.length > 0 && (
          <fieldset className="mt-4">
            <legend className="text-[13px] font-medium text-charcoal">Which of these days can you work?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {state.workDays.map((day) => {
                const on = days.includes(day);
                return (
                  <label key={day} className={cn("cursor-pointer rounded-full border px-3.5 py-2 text-sm has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand/55", on ? "border-brand-ink bg-brand-soft text-ink" : "border-border text-charcoal")}>
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => setDays(on ? days.filter((each) => each !== day) : state.workDays.filter((each) => each === day || days.includes(each)))} />
                    {dayLabel(day)}
                  </label>
                );
              })}
            </div>
            {errors.days && <p role="alert" className="mt-1.5 text-[13px] text-danger">{errors.days}</p>}
          </fieldset>
        )}
      </section>

      <section aria-labelledby={`${id}-consent`} className="sky-card rounded-[20px] p-5 sm:p-7">
        <h2 id={`${id}-consent`} className="text-lg font-semibold text-ink">Before you record</h2>
        <div className="mt-4 flex flex-col gap-3">
          <Consent id={`${id}-processing`} checked={processing} error={errors.processing} onChange={setProcessing}>
            I agree that Hirvello turns my answers into text and reads what they say, with the help of an AI service, so that I can check and correct it before I apply.
          </Consent>
          {!writeInstead && (
            <Consent id={`${id}-recording`} checked={recording} error={errors.recording} onChange={setRecording}>
              I agree to be recorded. My recordings are stored privately. {state.company} reads my answers, not the recordings, and can watch them only if they shortlist me, ask me, and I say yes.
            </Consent>
          )}
          <Consent id={`${id}-written`} checked={writeInstead} onChange={(value) => { setWriteInstead(value); setErrors({ ...errors, recording: "" }); }}>
            I can&apos;t be recorded, and would like to write my answers instead. {state.company} sees that I asked for this adjustment, and it never counts against me.
          </Consent>
        </div>
        <details className="mt-3 text-[13px] text-charcoal">
          <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-ink underline-offset-4 hover:underline sm:min-h-0 sm:py-1">What happens to my answers</summary>
          <ul className="mt-1 flex list-disc flex-col gap-1.5 pl-5 leading-relaxed">
            <li>Only what you say is read. Nothing rates how you look, speak or sound, your accent or your face.</li>
            <li>You see everything that was read from your answers, and can correct it, before you send it.</li>
            <li>Your recordings are deleted {state.limits.recordingDays} days after you apply, and sooner if you withdraw. An application you don&apos;t finish is deleted after {state.limits.draftDays} days.</li>
            <li>If recording is hard for you, ask for an adjustment after you continue: more time, voice only, or written answers. The employer sees what you asked for, and it never counts against you.</li>
            <li>Applying is free.</li>
          </ul>
        </details>
      </section>

      {error && <AuthAlert>{error}</AuthAlert>}
      <div>
        <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">{pending ? "One moment…" : "Continue to the questions"}</Button>
      </div>
    </form>
  );
}

function Consent({ id, checked, error, onChange, children }: { id: string; checked: boolean; error?: string; onChange: (value: boolean) => void; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className={cn("flex items-start gap-2.5 rounded-[12px] border p-3 text-[13px] leading-relaxed text-charcoal", error ? "border-danger/60" : "border-border")}>
        <input id={id} type="checkbox" checked={checked} aria-invalid={Boolean(error) || undefined} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
        <span>{children}</span>
      </label>
      {error && <p role="alert" className="mt-1 text-[13px] text-danger">{error}</p>}
    </div>
  );
}

function WrittenAnswer({ answer, save, onDone }: { answer: string; save: (written: string) => Promise<VideoDraft | null>; onDone: () => void }) {
  const id = useId();
  const [text, setText] = useState(answer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium text-charcoal">Your answer</label>
      <Textarea id={id} rows={5} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} />
      {error && <AuthAlert>{error}</AuthAlert>}
      <div>
        <Button
          loading={busy}
          disabled={text.trim().length < 2}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              if (await save(text)) onDone();
            } catch (cause) {
              setError(errorMessage(cause));
            } finally {
              setBusy(false);
            }
          }}
        >
          Save and continue
        </Button>
      </div>
    </div>
  );
}

function Send({ draft, company, onSend }: { draft: VideoDraft; company: string; onSend: () => Promise<void> }) {
  const id = useId();
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <div className="sky-card rounded-[20px] p-5 sm:p-6">
      {draft.missing.length > 0 && (
        <div className="mb-4">
          <p className="text-sm font-medium text-ink">Before you can send it:</p>
          <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5 text-sm text-charcoal">{draft.missing.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}
      <label htmlFor={id} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-charcoal">
        <input id={id} type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
        <span>I&apos;ve checked my answers. Send them to {company} as they are shown above.</span>
      </label>
      <div className="mt-4">
        <Button
          size="lg"
          loading={pending}
          disabled={!draft.canSubmit || !confirmed}
          onClick={async () => {
            setPending(true);
            try {
              await onSend();
            } finally {
              setPending(false);
            }
          }}
          className="w-full sm:w-auto"
        >
          {pending ? "Sending…" : "Send my application"}
        </Button>
      </div>
    </div>
  );
}

const TYPES: AccommodationType[] = ["more_time", "camera_off", "written", "other"];

// What a change of the way of answering does to answers already given (services/video_apply/submit.py keeps only
// what the new way includes).
const METHOD_CHANGE = {
  voice: "Answers you've already recorded on camera are sent as sound only.",
  text: "Write each answer instead. Recordings you've already made aren't sent.",
  video: "Answers you gave another way need to be recorded again on camera.",
} as const;

function Adjustment({ open, draft, onClose, save }: { open: boolean; draft: VideoDraft; onClose: () => void; save: (types: AccommodationType[], note: string | null, recordingConsent: boolean) => Promise<void> }) {
  const id = useId();
  const [types, setTypes] = useState<AccommodationType[]>(draft.accommodation?.types ?? []);
  const [note, setNote] = useState(draft.accommodation?.note ?? "");
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsConsent = !draft.recordingConsent && !types.includes("written");
  const target = types.includes("written") ? "text" : types.includes("camera_off") ? "voice" : "video";
  const changesMethod = target !== draft.method;
  return (
    <Modal open={open} onClose={onClose} title="Ask for an adjustment" description="Choose what would help. The employer sees what you asked for with your application, and it never counts against you.">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Adjustments</legend>
        {TYPES.map((type) => (
          <label key={type} htmlFor={`${id}-${type}`} className="flex items-start gap-2.5 rounded-[12px] border border-border p-3 text-sm text-ink">
            <input
              id={`${id}-${type}`}
              type="checkbox"
              checked={types.includes(type)}
              onChange={(event) => setTypes(event.target.checked ? [...types.filter((each) => !(type === "written" && each === "camera_off") && !(type === "camera_off" && each === "written")), type] : types.filter((each) => each !== type))}
              className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]"
            />
            <span>{ACCOMMODATION_LABELS[type]}{type === "more_time" ? ` (${draft.limits.moreTimeSeconds / 60} minutes per answer)` : ""}</span>
          </label>
        ))}
      </fieldset>
      <label htmlFor={`${id}-note`} className="mt-4 block text-[13px] font-medium text-charcoal">Anything you&apos;d like the employer to know (optional)</label>
      <Textarea id={`${id}-note`} rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} className="mt-1.5" />
      {needsConsent && (
        <label htmlFor={`${id}-consent`} className="mt-3 flex items-start gap-2.5 rounded-[12px] border border-border p-3 text-[13px] leading-relaxed text-charcoal">
          <input id={`${id}-consent`} type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
          <span>I agree to be recorded. My recordings are stored privately, and the employer can watch them only if they shortlist me, ask me, and I say yes.</span>
        </label>
      )}
      {changesMethod && <p className="mt-2 text-xs text-stone">{METHOD_CHANGE[target]}</p>}
      {error && <div className="mt-3"><AuthAlert>{error}</AuthAlert></div>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button
          loading={pending}
          disabled={needsConsent && !consent}
          onClick={async () => {
            setPending(true);
            setError(null);
            try {
              await save(types, note.trim() || null, needsConsent && consent);
            } catch (cause) {
              setError(errorMessage(cause));
            } finally {
              setPending(false);
            }
          }}
        >
          Save
        </Button>
      </div>
    </Modal>
  );
}
