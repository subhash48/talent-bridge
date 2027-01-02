"use client";

import { Camera, CheckCircle2, CircleCheck, Circle as CircleIcon, Clock, HandHelping, Mic, PenLine } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";

import { QuestionRecorder } from "@/components/apply/QuestionRecorder";
import { AnswerReview } from "@/components/apply/VideoReview";
import { AuthAlert } from "@/components/auth/AuthAlert";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Field, fieldErrorId } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { cn } from "@/lib/utils";
import {
  ACCOMMODATION_LABELS,
  ANSWER_STATE_LABELS,
  answerState,
  detailsProblems,
  ETHNICITY_OPTIONS,
  forgetToken,
  GENDER_OPTIONS,
  keepToken,
  phoneProblem,
  progressLabel,
  savedToken,
  selfIdentificationOf,
  stillReading,
  VETERAN_OPTIONS,
  type Details,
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
import type { Method } from "@/types/intake";
import type { AccommodationType, VideoAnswer, VideoChanges, VideoDraft, VideoState, VideoSubmitResult } from "@/types/video-application";

type Props = {
  state: VideoState;
  /** Signed in to the candidate portal, or applying as a guest. */
  signedIn: boolean;
};

type Asked = { types: AccommodationType[]; note: string | null };
type Identity = { gender: string; veteranStatus: string; raceEthnicity: string };

const session = () => (typeof window === "undefined" ? null : window.sessionStorage);
const NOBODY: Identity = { gender: "", veteranStatus: "", raceEthnicity: "" };
// The draft's own "what's missing" lines about contact details: the page saves its details just before sending.
const CONTACT_LINE = /^Enter your /;
const FIELD_ORDER = ["firstName", "lastName", "email", "phone", "processing", "recording"] as const;

function detailsFrom(draft: VideoDraft | null, state: VideoState): Details {
  const contact = draft?.contact;
  const account = state.applicant;
  return {
    firstName: contact?.firstName ?? account?.firstName ?? "",
    lastName: contact?.lastName ?? account?.lastName ?? "",
    email: contact?.email ?? account?.email ?? "",
    phone: contact?.phone ?? account?.phone ?? "",
  };
}

function methodOf(asked: Asked | null): Method {
  if (asked?.types.includes("written")) return "text";
  if (asked?.types.includes("camera_off")) return "voice";
  return "video";
}

/**
 * Applying to a job on video, on one page: first and last name, email and phone; a short video answer to each of the
 * employer's questions, shown back as soon as it is recorded, to watch, correct or record again as often as they
 * like; an optional, voluntary self-identification the employer never sees; and the terms, then Submit. No résumé,
 * no LinkedIn and no typed essay: the answers are the application. An applicant who can't record asks for an
 * adjustment (more time, voice only, or written answers), which the employer sees with the application.
 */
export function VideoApply({ state, signedIn }: Props) {
  const id = useId();
  const opened = state.draft?.status === "open" ? state.draft : null;
  const [who, setWho] = useState<Applicant | null>(signedIn ? { kind: "candidate" } : null);
  const [draft, setDraft] = useState<VideoDraft | null>(opened);
  const [details, setDetails] = useState<Details>(() => detailsFrom(opened, state));
  const [processing, setProcessing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [checked, setChecked] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState<{ question: string; message: string } | null>(null);
  const [detailsNotice, setDetailsNotice] = useState<string | null>(null);
  const [identity, setIdentity] = useState<Identity>(NOBODY);
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sent, setSent] = useState<VideoSubmitResult | null>(null);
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
        setDetails(detailsFrom(found, state));
      })
      .catch(() => forgetToken(session(), state.jobId));
  }, [signedIn, state]);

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

  const method = draft?.method ?? methodOf(asked);
  const accommodation = draft?.accommodation ?? (asked?.types.length ? { ...asked, requestedAt: null } : null);
  const limits = draft?.limits ?? state.limits;
  const count = state.questions.length;
  const minutes = Math.max(1, Math.round((count * limits.answerSeconds) / 60));

  // What stops the application from being started or sent, by field, shown once they've tried.
  const consentErrors: Record<string, string> = {};
  if (!draft) {
    if (!processing) consentErrors.processing = "Tick this box to answer the questions.";
    if (method !== "text" && !recording) consentErrors.recording = "Tick this box to record your answers.";
  }
  const found: Record<string, string> = { ...detailsProblems(details, signedIn), ...consentErrors };
  const errors = checked ? found : {};

  function focusFirst(problems: Record<string, string>) {
    const first = FIELD_ORDER.find((field) => problems[field]);
    if (first) document.getElementById(`${id}-${first}`)?.focus();
  }

  function waiting(): string[] {
    const list: string[] = [];
    if (Object.keys(detailsProblems(details, signedIn)).length) list.push("Check your details: first name, last name, email and phone.");
    if (!draft) list.push("Record your answers to the questions.");
    else list.push(...draft.missing.filter((line) => !CONTACT_LINE.test(line)));
    if (active) list.push("Finish the answer you're recording, or cancel it.");
    if (!agreed) list.push("Tick the box to agree to the Terms and Conditions.");
    return list;
  }

  /** Save a change to the name (a guest's) or phone once the application has started. */
  async function saveContact(): Promise<VideoDraft | null> {
    if (!draft || !who) return draft;
    const changes: VideoChanges = {};
    const phone = details.phone.trim();
    if (phone && phone !== (draft.contact.phone ?? "") && !phoneProblem(phone)) changes.phone = phone;
    if (draft.guest) {
      const first = details.firstName.trim();
      const last = details.lastName.trim();
      if (first && first !== (draft.contact.firstName ?? "")) changes.firstName = first;
      if (last && last !== (draft.contact.lastName ?? "")) changes.lastName = last;
    }
    if (!Object.keys(changes).length) return draft;
    return save(changes);
  }

  async function keepContact() {
    setDetailsNotice(null);
    try {
      await saveContact();
    } catch (error) {
      setDetailsNotice(errorMessage(error));
    }
  }

  /** Record (or write) one answer. The first one starts the application, with the details and agreements above. */
  async function answer(questionId: string) {
    setStartError(null);
    if (draft && who) return setActive(questionId);
    setChecked(true);
    if (Object.keys(found).length) {
      focusFirst(found);
      return setStartError({ question: questionId, message: "Fill in your details and tick the boxes above first." });
    }
    setStarting(questionId);
    const input = {
      processingConsent: true,
      recordingConsent: method !== "text" && recording,
      phone: details.phone.trim(),
      availability: [],
      ...(asked?.types.length ? { accommodation: asked } : {}),
    };
    try {
      if (signedIn) {
        setDraft(await startSignedIn(state.jobId, input));
        setWho({ kind: "candidate" });
      } else {
        const { draft: started, token } = await startAsGuest(state.jobId, {
          ...input,
          firstName: details.firstName.trim(),
          lastName: details.lastName.trim(),
          email: details.email.trim(),
        });
        keepToken(session(), state.jobId, started.id, token);
        setWho({ kind: "guest", token });
        setDraft(started);
      }
      setActive(questionId);
    } catch (cause) {
      setStartError({
        question: questionId,
        message:
          cause instanceof ApiError && cause.code === "sign_in_required"
            ? `${cause.message} Use the sign-in above, and your application carries on in your candidate portal.`
            : errorMessage(cause),
      });
    } finally {
      setStarting(null);
    }
  }

  async function submit() {
    setNotice(null);
    setTried(true);
    setChecked(true);
    const problems = detailsProblems(details, signedIn);
    if (waiting().length || !draft || !who) return focusFirst(problems);
    setSending(true);
    try {
      const latest = (await saveContact()) ?? draft;
      if (!latest.canSubmit) return;
      const result = await submitVideoDraft(who, latest.id, latest.revision, { agreed, selfIdentification: selfIdentificationOf(identity) });
      if (who.kind === "guest") forgetToken(session(), state.jobId);
      setSent(result);
    } catch (error) {
      if (error instanceof ApiError && error.code === "stale_draft") setDraft(await readVideoDraft(who, draft.id));
      setNotice(errorMessage(error));
    } finally {
      setSending(false);
    }
  }

  const questions: (VideoAnswer | (typeof state.questions)[number])[] = draft ? draft.questions : state.questions;
  const guestLocked = !signedIn && draft !== null;
  const blockers = tried ? waiting() : [];

  return (
    <div className="flex flex-col gap-6">
      {/* 1–3: who they are */}
      <section aria-labelledby={`${id}-you`} className="sky-card rounded-[20px] p-5 sm:p-7">
        <h2 id={`${id}-you`} className="text-lg font-semibold text-ink">Your details</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor={`${id}-firstName`} error={errors.firstName} required>
            <Input
              id={`${id}-firstName`}
              autoComplete="given-name"
              maxLength={100}
              value={details.firstName}
              disabled={signedIn}
              onChange={(event) => setDetails({ ...details, firstName: event.target.value })}
              onBlur={() => void keepContact()}
              aria-invalid={Boolean(errors.firstName) || undefined}
              aria-describedby={errors.firstName ? fieldErrorId(`${id}-firstName`) : undefined}
            />
          </Field>
          <Field label="Last name" htmlFor={`${id}-lastName`} error={errors.lastName} required={!signedIn}>
            <Input
              id={`${id}-lastName`}
              autoComplete="family-name"
              maxLength={100}
              value={details.lastName}
              disabled={signedIn}
              onChange={(event) => setDetails({ ...details, lastName: event.target.value })}
              onBlur={() => void keepContact()}
              aria-invalid={Boolean(errors.lastName) || undefined}
              aria-describedby={errors.lastName ? fieldErrorId(`${id}-lastName`) : undefined}
            />
          </Field>
          <Field label="Email" htmlFor={`${id}-email`} error={errors.email} required>
            <Input
              id={`${id}-email`}
              type="email"
              autoComplete="email"
              value={details.email}
              disabled={signedIn || guestLocked}
              onChange={(event) => setDetails({ ...details, email: event.target.value })}
              aria-invalid={Boolean(errors.email) || undefined}
              aria-describedby={errors.email ? fieldErrorId(`${id}-email`) : undefined}
            />
          </Field>
          <Field label="Phone number" htmlFor={`${id}-phone`} error={errors.phone} required>
            <Input
              id={`${id}-phone`}
              type="tel"
              autoComplete="tel"
              value={details.phone}
              onChange={(event) => setDetails({ ...details, phone: event.target.value })}
              onBlur={() => void keepContact()}
              aria-invalid={Boolean(errors.phone) || undefined}
              aria-describedby={errors.phone ? fieldErrorId(`${id}-phone`) : undefined}
              placeholder="+1 512 555 0142"
            />
          </Field>
        </div>
        <p className="mt-3 text-xs text-stone">
          {signedIn
            ? "Your name and email come from your Hirvello account."
            : guestLocked
              ? `Your application is saved under this email. ${state.company} uses your email and phone number only about this application.`
              : `${state.company} uses your email and phone number only about this application.`}
        </p>
        {detailsNotice && <div className="mt-3"><AuthAlert>{detailsNotice}</AuthAlert></div>}
      </section>

      {/* 4: the answers */}
      <section aria-labelledby={`${id}-answers`} className="sky-card rounded-[20px] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 id={`${id}-answers`} className="text-lg font-semibold text-ink">Your video answers</h2>
          <Button variant="ghost" size="sm" onClick={() => setAdjusting(true)} className="-mx-2"><HandHelping aria-hidden /> Need an adjustment?</Button>
        </div>
        <p className="mt-1 text-sm text-charcoal">
          {state.company} asks {count === 1 ? "one question" : `${count} questions`}.{" "}
          {method === "text"
            ? "Write a short answer to each."
            : `Record a short ${method === "voice" ? "voice" : "video"} answer to each, up to ${limits.answerSeconds} seconds, about ${minutes} ${minutes === 1 ? "minute" : "minutes"} in all.`}{" "}
          After each one you can {method === "text" ? "read it back" : "watch it back"}, correct how it reads, or {method === "text" ? "rewrite" : "record"} it again as often as you like.
        </p>
        {accommodation && (
          <p className="mt-2 text-[13px] text-charcoal">
            Adjustment: {accommodation.types.map((type) => ACCOMMODATION_LABELS[type]).join(", ")}. The employer sees this with your application, and it never counts against you.
          </p>
        )}

        {!draft && (
          <div className="mt-4 flex flex-col gap-3">
            <Consent id={`${id}-processing`} checked={processing} error={errors.processing} onChange={setProcessing}>
              I agree that Hirvello turns my answers into text and reads what they say, with the help of an AI service, so that I can check and correct it before I apply.
            </Consent>
            {method !== "text" && (
              <Consent id={`${id}-recording`} checked={recording} error={errors.recording} onChange={setRecording}>
                I agree to be recorded. My recordings are stored privately. {state.company} reads my answers, not the recordings, and can watch them only if they shortlist me, ask me, and I say yes.
              </Consent>
            )}
            <details className="text-[13px] text-charcoal">
              <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-ink underline-offset-4 hover:underline sm:min-h-0 sm:py-1">What happens to my answers</summary>
              <ul className="mt-1 flex list-disc flex-col gap-1.5 pl-5 leading-relaxed">
                <li>Only what you say is read. Nothing rates how you look, speak or sound, your accent or your face.</li>
                <li>You see everything that was read from your answers, and can correct it, before you submit.</li>
                <li>Your recordings are deleted {limits.recordingDays} days after you apply, and sooner if you withdraw. An application you don&apos;t finish is deleted after {limits.draftDays} days.</li>
                <li>If recording is hard for you, choose &ldquo;Need an adjustment?&rdquo;: more time, voice only, or written answers.</li>
                <li>Applying is free.</li>
              </ul>
            </details>
          </div>
        )}

        <p className="mt-5 text-sm font-medium text-ink" aria-live="polite">{draft ? progressLabel(draft) : `0 of ${count} answered`}</p>
        <ol className="mt-3 flex flex-col gap-4" aria-label="Questions">
          {questions.map((question, index) => {
            const saved = draft ? draft.questions[index] : null;
            const status = saved && draft ? answerState(saved, draft.method) : "empty";
            const done = status !== "empty" && status !== "uploading";
            const here = active === question.id;
            const elsewhere = active !== null && !here;
            return (
              <li key={question.id} className={cn("rounded-[16px] border bg-surface-raised p-5 sm:p-6", here ? "border-brand-ink/40" : "border-border")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-brand-ink">Question {index + 1} of {count}{question.required ? "" : " · optional"}</p>
                  <p className="flex items-center gap-1.5 text-xs text-stone">
                    {done ? <CircleCheck aria-hidden className="size-3.5 text-success" /> : <CircleIcon aria-hidden className="size-3.5 text-faint" />}
                    {ANSWER_STATE_LABELS[status]}
                  </p>
                </div>
                <h3 className="mt-1.5 text-[1.0625rem] font-semibold text-ink">{question.prompt}</h3>
                <p className="mt-1 flex items-center gap-1.5 text-[13px] text-stone">
                  <Clock aria-hidden className="size-3.5" /> {method === "text" ? "Write your answer" : `Up to ${limits.answerSeconds} seconds`}
                </p>
                <div className="mt-4">
                  {here && draft && who && saved ? (
                    draft.method === "text" ? (
                      <WrittenAnswer
                        answer={saved.written ?? ""}
                        canCancel
                        save={(written) => save({ answers: [{ id: saved.id, written }] })}
                        onDone={() => setActive(null)}
                        onCancel={() => setActive(null)}
                      />
                    ) : (
                      <QuestionRecorder
                        key={`${saved.id}-${draft.method}-${draft.limits.answerSeconds}`}
                        who={who}
                        draft={draft}
                        answer={saved}
                        number={index + 1}
                        autoOpen
                        onDraft={setDraft}
                        onDone={() => setActive(null)}
                        onCancel={() => setActive(null)}
                      />
                    )
                  ) : saved && draft && who && saved.answered ? (
                    <AnswerReview
                      key={`${saved.id}-${saved.media.map((item) => item.id).join("-")}`}
                      who={who}
                      draft={draft}
                      answer={saved}
                      number={index + 1}
                      onDraft={setDraft}
                      save={save}
                      busyElsewhere={elsewhere}
                      onRetake={() => setActive(saved.id)}
                    />
                  ) : (
                    <div className="flex flex-col gap-2">
                      <div>
                        <Button
                          variant={question.required ? "primary" : "secondary"}
                          size="lg"
                          loading={starting === question.id}
                          disabled={elsewhere || (starting !== null && starting !== question.id)}
                          onClick={() => void answer(question.id)}
                          className="w-full sm:w-auto"
                        >
                          {method === "text" ? <PenLine aria-hidden /> : method === "voice" ? <Mic aria-hidden /> : <Camera aria-hidden />}
                          {method === "text" ? "Write your answer" : "Record your answer"}
                        </Button>
                      </div>
                      {elsewhere && <p className="text-xs text-stone">Finish the answer you&apos;re recording first.</p>}
                      {!question.required && !elsewhere && <p className="text-xs text-stone">Optional: you can leave this one.</p>}
                      {startError?.question === question.id && <AuthAlert>{startError.message}</AuthAlert>}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 5: voluntary self-identification */}
      <section aria-labelledby={`${id}-identity`} className="sky-card rounded-[20px] p-5 sm:p-7">
        <h2 id={`${id}-identity`} className="text-lg font-semibold text-ink">Voluntary self-identification <span className="font-normal text-stone">(optional)</span></h2>
        <p className="mt-1 text-sm text-charcoal">
          Answering is voluntary, and you can skip any question or choose &ldquo;I don&apos;t wish to answer&rdquo;. {state.company} never sees your answers. They&apos;re kept apart from your application and are never used in any decision about you.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Gender" htmlFor={`${id}-gender`}>
            <Select id={`${id}-gender`} value={identity.gender} onChange={(event) => setIdentity({ ...identity, gender: event.target.value })}>
              <option value="">Select…</option>
              {GENDER_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label="Veteran status" htmlFor={`${id}-veteran`}>
            <Select id={`${id}-veteran`} value={identity.veteranStatus} onChange={(event) => setIdentity({ ...identity, veteranStatus: event.target.value })}>
              <option value="">Select…</option>
              {VETERAN_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label="Race or ethnicity" htmlFor={`${id}-ethnicity`} className="sm:col-span-2">
            <Select id={`${id}-ethnicity`} value={identity.raceEthnicity} onChange={(event) => setIdentity({ ...identity, raceEthnicity: event.target.value })}>
              <option value="">Select…</option>
              {ETHNICITY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
        </div>
      </section>

      {/* 6: terms, then submit */}
      <section aria-labelledby={`${id}-terms`} className="sky-card rounded-[20px] p-5 sm:p-7">
        <h2 id={`${id}-terms`} className="text-lg font-semibold text-ink">Terms and conditions</h2>
        {blockers.length > 0 && (
          <div role="alert" className="mt-3 rounded-[12px] border border-caution/30 bg-caution/[0.07] px-3.5 py-3">
            <p className="text-sm font-medium text-ink">Before you can submit:</p>
            <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-5 text-sm text-charcoal">{blockers.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        )}
        <div className="mt-4">
          <Consent id={`${id}-agree`} checked={agreed} error={tried && !agreed ? "Tick this box to submit your application." : undefined} onChange={setAgreed}>
            I agree to the{" "}
            <Link href="/terms" target="_blank" rel="noopener noreferrer" className="font-medium text-brand-ink underline underline-offset-4">Terms and Conditions</Link>{" "}
            and the{" "}
            <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium text-brand-ink underline underline-offset-4">Privacy Policy</Link>, and I confirm that my answers are my own and accurate. {state.company} receives them as shown above.
          </Consent>
        </div>
        {notice && <div className="mt-3"><AuthAlert>{notice}</AuthAlert></div>}
        <div className="mt-5">
          <Button size="lg" loading={sending} onClick={() => void submit()} className="w-full sm:w-auto">
            {sending ? "Submitting…" : "Submit application"}
          </Button>
        </div>
      </section>

      <Adjustment
        key={adjusting ? "open" : "closed"}
        open={adjusting}
        current={accommodation}
        method={method}
        started={draft !== null}
        recordingConsent={draft ? draft.recordingConsent : true}
        moreTimeSeconds={limits.moreTimeSeconds}
        onClose={() => setAdjusting(false)}
        save={async (types, note, recordingConsent) => {
          if (!draft) {
            setAsked(types.length ? { types, note } : null);
            return setAdjusting(false);
          }
          const next = await save({ accommodation: { types, note }, ...(recordingConsent ? { recordingConsent: true } : {}) });
          if (next) {
            setActive(null);
            setAdjusting(false);
          }
        }}
      />
    </div>
  );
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

function Consent({ id, checked, error, onChange, children }: { id: string; checked: boolean; error?: string; onChange: (value: boolean) => void; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className={cn("flex items-start gap-2.5 rounded-[12px] border p-3 text-[13px] leading-relaxed text-charcoal", error ? "border-danger/60" : "border-border")}>
        <input
          id={id}
          type="checkbox"
          checked={checked}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]"
        />
        <span>{children}</span>
      </label>
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-[13px] text-danger">{error}</p>}
    </div>
  );
}

function WrittenAnswer({ answer, canCancel, save, onDone, onCancel }: { answer: string; canCancel: boolean; save: (written: string) => Promise<VideoDraft | null>; onDone: () => void; onCancel: () => void }) {
  const id = useId();
  const [text, setText] = useState(answer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium text-charcoal">Your answer</label>
      <Textarea id={id} rows={5} maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} />
      {error && <AuthAlert>{error}</AuthAlert>}
      <div className="flex flex-wrap gap-2">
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
          Save this answer
        </Button>
        {canCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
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

type AdjustmentProps = {
  open: boolean;
  current: Asked | null;
  method: Method;
  /** The application has started: answers already given may change with the way of answering. */
  started: boolean;
  /** Whether they've already agreed to be recorded (before the application starts, the page asks for it). */
  recordingConsent: boolean;
  moreTimeSeconds: number;
  onClose: () => void;
  save: (types: AccommodationType[], note: string | null, recordingConsent: boolean) => Promise<void>;
};

function Adjustment({ open, current, method, started, recordingConsent, moreTimeSeconds, onClose, save }: AdjustmentProps) {
  const id = useId();
  const [types, setTypes] = useState<AccommodationType[]>(current?.types ?? []);
  const [note, setNote] = useState(current?.note ?? "");
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsConsent = !recordingConsent && !types.includes("written");
  const target = methodOf({ types, note: null });
  const changesMethod = started && target !== method;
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
            <span>{ACCOMMODATION_LABELS[type]}{type === "more_time" ? ` (${moreTimeSeconds / 60} minutes per answer)` : ""}</span>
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
