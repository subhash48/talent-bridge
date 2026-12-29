"use client";

import { Plus } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { ExampleCard, type ExampleEdit } from "@/components/apply/ExampleCard";
import { AuthAlert } from "@/components/auth/AuthAlert";
import { AvailabilityFieldset, asSentence, linkedInUrl, LINKEDIN_PROBLEM, NO_ZOOM, phoneProblem } from "@/components/careers/applyFields";
import { PhoneConsent } from "@/components/careers/PhoneConsent";
import { ResumeInput, readResume, resumeProblem } from "@/components/careers/ResumeInput";
import { Button } from "@/components/ui/Button";
import { Field, fieldErrorId } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { WEEKDAYS, type Weekday } from "@/lib/days";
import { changeFor, FIELD_LABELS, listOf } from "@/lib/intake";
import { clock } from "@/lib/recording";
import { useSaveOnHide } from "@/hooks/useSaveOnHide";
import { ApiError, errorMessage } from "@/services/api";
import { submitDraft } from "@/services/intake";
import { STATEMENT_FIELDS, type Draft, type DraftChanges, type SaveOptions, type StatementChange, type StatementField, type SubmitResult } from "@/types/intake";

type Props = {
  draft: Draft;
  company: string | null;
  workDays: readonly Weekday[];
  applicant: { fullName: string; email: string; phone: string | null };
  save: (changes: DraftChanges, options?: SaveOptions) => Promise<Draft | null>;
  /** Read the draft again from the API (after it refused something, its state may have moved on). */
  refresh: () => Promise<void>;
  onSubmitted: (result: SubmitResult) => void;
  /** Go back and change the answer itself (a written one), or record again. */
  onChangeAnswer: () => void;
  /** Have the answer read again, after a failure on our side. */
  onReadAgain: () => Promise<void>;
};

type Errors = Partial<Record<"phone" | "linkedin" | "availability" | "resume" | "confirm", string>>;

/**
 * The last step: what was understood from the answer, every detail editable, then contact details, an optional
 * résumé and Submit. Changes save by themselves; nothing reaches the employer until Submit.
 */
export function Review({ draft, company, workDays, applicant, save, refresh, onSubmitted, onChangeAnswer, onReadAgain }: Props) {
  const id = useId();
  const [edits, setEdits] = useState<Record<string, ExampleEdit>>({});
  const [skills, setSkills] = useState<string | null>(null);
  const [phone, setPhone] = useState(draft.contact.phone ?? applicant.phone ?? "");
  const [phoneConsent, setPhoneConsent] = useState(draft.contact.phoneConsent);
  const [linkedin, setLinkedin] = useState(draft.contact.linkedinUrl ?? "");
  const [days, setDays] = useState<Weekday[]>(draft.contact.availability);
  const [resume, setResume] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [status, setStatus] = useState<"" | "saving" | "saved">("");
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [rereading, setRereading] = useState(false);
  const version = useRef(0);
  const savedVersion = useRef(0);
  const saving = useRef<Promise<boolean> | null>(null);
  const submitting = useRef(false);
  const state = useRef({ edits, skills, phone, phoneConsent, linkedin, days, draft });
  const summary = useRef<HTMLDivElement>(null);

  useEffect(() => {
    state.current = { edits, skills, phone, phoneConsent, linkedin, days, draft };
  });

  const touch = () => {
    version.current += 1;
    setStatus("");
  };

  /** Everything changed on this page as one request. Contact details go only when they are valid. */
  function changes(): DraftChanges {
    const current = state.current;
    const byId = new Map(current.draft.statements.map((statement) => [statement.id, statement]));
    const statements: StatementChange[] = [];
    for (const [statementId, edit] of Object.entries(current.edits)) {
      const statement = byId.get(statementId);
      if (!statement) continue;
      const fields = edit.fields ? Object.fromEntries(Object.entries(edit.fields).map(([name, value]) => [name, value.trim() || null])) : undefined;
      statements.push(changeFor(statement, { include: edit.include, fields, tools: edit.tools === undefined ? undefined : listOf(edit.tools, 12) }));
    }
    const out: DraftChanges = {};
    if (statements.length) out.statements = statements;
    if (current.skills !== null) out.skills = listOf(current.skills);
    if (!phoneProblem(current.phone, false) && (!current.linkedin.trim() || linkedInUrl(current.linkedin))) {
      out.contact = {
        phone: current.phone.trim() || null,
        phoneConsent: Boolean(current.phone.trim()) && current.phoneConsent,
        linkedinUrl: linkedInUrl(current.linkedin),
        availability: WEEKDAYS.filter((day) => current.days.includes(day)),
      };
    }
    return out;
  }

  /** Save what changed. One save at a time; a change made meanwhile is saved by the next one. */
  function flush(options?: SaveOptions): Promise<boolean> {
    if (saving.current) return saving.current.then(() => flush(options));
    if (savedVersion.current === version.current) return Promise.resolve(true);
    const sending = version.current;
    setStatus("saving");
    const work = save(changes(), options).then((next) => {
      saving.current = null;
      if (!next) {
        setStatus("");
        return false;
      }
      savedVersion.current = sending;
      setStatus(version.current === sending ? "saved" : "");
      return true;
    });
    saving.current = work;
    return work;
  }

  // So does the page being hidden or closed: nothing typed just before it is lost.
  useSaveOnHide(() => void flush({ leaving: true }));

  // A pause after a change saves it.
  useEffect(() => {
    if (savedVersion.current === version.current) return;
    const timer = window.setTimeout(() => void flush(), 1200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flush reads refs
  }, [edits, skills, phone, phoneConsent, linkedin, days]);

  function editExample(statementId: string, edit: ExampleEdit) {
    touch();
    setEdits((current) => ({ ...current, [statementId]: edit }));
  }

  async function removeExample(statementId: string) {
    await flush();
    const statement = state.current.draft.statements.find((item) => item.id === statementId);
    if (!statement) return;
    setEdits((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== statementId)));
    await save({ statements: [changeFor(statement, { remove: true })] });
  }

  async function submit() {
    if (submitting.current) return;
    const invalid: Errors = {};
    const phoneError = phoneProblem(phone, false);
    if (phoneError) invalid.phone = phoneError;
    if (linkedin.trim() && !linkedInUrl(linkedin)) invalid.linkedin = LINKEDIN_PROBLEM;
    if (workDays.length && !days.length) invalid.availability = "Choose the days you can work.";
    const resumeError = resume ? resumeProblem(resume) : undefined;
    if (resumeError) invalid.resume = resumeError;
    if (!confirmed) invalid.confirm = "Tick the box to say you've checked these details.";
    setErrors(invalid);
    setProblem(null);
    if (Object.keys(invalid).length) return summary.current?.focus();
    submitting.current = true;
    setPending(true);
    try {
      if (!(await flush())) return;
      const latest = state.current.draft;
      if (!latest.canSubmit) return summary.current?.focus();
      let upload = null;
      if (resume) {
        try {
          upload = await readResume(resume);
        } catch {
          return setErrors({ resume: "We couldn't read that file. Choose it again." });
        }
      }
      onSubmitted(await submitDraft(latest.id, latest.revision, upload));
    } catch (error) {
      if (error instanceof ApiError && error.code === "invalid_resume") setErrors({ resume: asSentence(error.message) });
      else if (error instanceof ApiError && error.code === "availability_required") setErrors({ availability: asSentence(error.message) });
      else {
        setProblem(errorMessage(error));
        await refresh(); // what the API refused may have moved on (another tab submitted, the job closed)
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const source = draft.transcript?.text || draft.answerText || "";
  const skillsText = skills ?? draft.skills.join(", ");
  const failed = draft.processing === "failed" || draft.processingCode === "extraction_failed";
  const problems = Object.values(errors).filter(Boolean) as string[];

  return (
    <div className="flex flex-col gap-7">
      {draft.processingMessage && (
        <AuthAlert tone="info">
          {draft.processingMessage}
          {failed && source && (
            <>
              {" "}
              <button type="button" disabled={rereading} onClick={async () => { setRereading(true); await onReadAgain(); setRereading(false); }} className="font-medium text-brand-ink underline underline-offset-4">
                {rereading ? "Starting…" : "Try again"}
              </button>
            </>
          )}
        </AuthAlert>
      )}

      {source && (
        <details className="rounded-[14px] border border-border p-4">
          <summary className="cursor-pointer text-sm font-medium text-ink">
            {draft.transcript?.text ? "What you said, as text" : "What you wrote"}
            {draft.transcript?.durationMs ? <span className="font-normal text-stone"> ({clock(draft.transcript.durationMs)})</span> : null}
          </summary>
          <p className="mt-3 text-[13px] leading-relaxed whitespace-pre-wrap text-charcoal">{source}</p>
          <p className="mt-3 text-xs leading-relaxed text-stone">
            {draft.transcript?.text
              ? "This is kept exactly as it was heard. If a word is wrong, correct the detail it led to below: your correction is what counts."
              : "This is kept exactly as you wrote it."}{" "}
            <button type="button" onClick={onChangeAnswer} className="font-medium text-brand-ink underline-offset-4 hover:underline">
              {draft.transcript?.text ? "Record again or answer another way" : "Change my answer"}
            </button>
          </p>
        </details>
      )}

      <section aria-labelledby={`${id}-examples`}>
        <h2 id={`${id}-examples`} className="text-base font-semibold text-ink">Your work examples</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-charcoal">
          {draft.statements.length
            ? "Check each detail and correct anything that isn't right. Leave blank what you don't know or can't share: a blank is shown as not stated, never filled in for you."
            : "Add the pieces of work you want this employer to know about. One good example is enough."}
        </p>
        {draft.unsupported > 0 && (
          <p className="mt-2 text-xs leading-relaxed text-stone">
            {draft.unsupported === 1 ? "One detail was" : `${draft.unsupported} details were`} suggested by the reader but couldn&apos;t be found in your answer, so {draft.unsupported === 1 ? "it was" : "they were"} left out.
          </p>
        )}
        {draft.fixture && (
          <p className="mt-2 text-xs text-stone">
            {draft.statements.some((statement) => statement.origin === "extracted")
              ? "Demonstration: these details were read by a local stand-in, not a hosted AI service."
              : "Demonstration: a local stand-in is in place of a hosted AI service, and it read no examples out of this answer."}
          </p>
        )}
        {draft.statements.length > 0 && (
          <ul className="mt-4 flex flex-col gap-4">
            {draft.statements.map((statement, index) => (
              <ExampleCard
                key={statement.id}
                statement={statement}
                number={index + 1}
                edit={edits[statement.id]}
                onEdit={(edit) => editExample(statement.id, edit)}
                onRemove={statement.origin === "candidate" ? () => void removeExample(statement.id) : undefined}
              />
            ))}
          </ul>
        )}
        {adding ? (
          <NewExample
            onCancel={() => setAdding(false)}
            onAdd={async (fields, tools) => {
              if (!(await flush())) return false;
              const next = await save({ statements: [{ fields, tools }] });
              if (next) setAdding(false);
              return Boolean(next);
            }}
          />
        ) : (
          <Button variant="secondary" size="md" onClick={() => setAdding(true)} className="mt-4 min-h-11 sm:min-h-9">
            <Plus aria-hidden /> Add an example
          </Button>
        )}
      </section>

      <section aria-labelledby={`${id}-skills-title`}>
        <h2 id={`${id}-skills-title`} className="text-base font-semibold text-ink">Skills</h2>
        <Field htmlFor={`${id}-skills`} label="Skills you want listed (optional)" className="mt-3">
          <Input id={`${id}-skills`} value={skillsText} maxLength={1800} className={NO_ZOOM} aria-describedby={`${id}-skills-hint`} onChange={(event) => { touch(); setSkills(event.target.value); }} />
        </Field>
        <p id={`${id}-skills-hint`} className="mt-1.5 text-xs leading-relaxed text-stone">Separate them with commas. A skill listed here is shown as mentioned; the examples above are what show how you used it.</p>
      </section>

      <section aria-labelledby={`${id}-contact`}>
        <h2 id={`${id}-contact`} className="text-base font-semibold text-ink">Contact details</h2>
        <p className="mt-1 text-[13px] text-charcoal">
          Applying as {applicant.fullName} <span className="break-all">({applicant.email})</span>.
        </p>
        <div className="mt-4 flex flex-col gap-5">
          <Field htmlFor={`${id}-phone`} label="Phone number (optional)" error={errors.phone}>
            <Input id={`${id}-phone`} type="tel" autoComplete="tel" maxLength={40} value={phone} aria-invalid={errors.phone ? true : undefined} aria-describedby={errors.phone ? fieldErrorId(`${id}-phone`) : undefined} className={NO_ZOOM} onChange={(event) => { touch(); setPhone(event.target.value); }} />
            {phone.trim() && <PhoneConsent id={`${id}-phone-consent`} employer={company} checked={phoneConsent} onChange={(value) => { touch(); setPhoneConsent(value); }} />}
          </Field>
          <Field htmlFor={`${id}-linkedin`} label="LinkedIn URL (optional)" error={errors.linkedin}>
            <Input id={`${id}-linkedin`} type="url" maxLength={300} placeholder="linkedin.com/in/your-name" value={linkedin} aria-invalid={errors.linkedin ? true : undefined} aria-describedby={errors.linkedin ? fieldErrorId(`${id}-linkedin`) : undefined} className={NO_ZOOM} onChange={(event) => { touch(); setLinkedin(event.target.value); }} />
          </Field>
          {workDays.length > 0 && (
            <AvailabilityFieldset
              id={`${id}-availability`}
              days={workDays}
              chosen={days}
              error={errors.availability}
              onToggle={(day) => { touch(); setDays((current) => (current.includes(day) ? current.filter((value) => value !== day) : [...current, day])); }}
            />
          )}
          <Field htmlFor={`${id}-resume`} label="Résumé (optional)" error={errors.resume}>
            <ResumeInput id={`${id}-resume`} file={resume} onChange={setResume} error={errors.resume} disabled={pending} optional />
          </Field>
        </div>
      </section>

      <section aria-labelledby={`${id}-send`} className="border-t border-border pt-6">
        <h2 id={`${id}-send`} className="text-base font-semibold text-ink">Send your application</h2>
        <div ref={summary} tabIndex={-1} className="mt-3 flex flex-col gap-3 focus:outline-none">
          {!draft.canSubmit && draft.missing.length > 0 && (
            <div role="status" className="rounded-[12px] border border-border bg-ink/[0.03] px-3.5 py-3 text-[13px] text-charcoal">
              <p className="font-medium text-ink">Before you can send it</p>
              <ul className="mt-1 list-disc pl-5 leading-relaxed">{draft.missing.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          )}
          {problems.length > 0 && (
            <div role="alert" className="rounded-[12px] border border-danger/25 bg-danger/[0.07] px-3.5 py-3 text-[13px] text-danger">
              <ul className="list-disc pl-5 leading-relaxed">{problems.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          )}
          {problem && <AuthAlert>{problem}</AuthAlert>}
        </div>
        <label htmlFor={`${id}-confirm`} className="mt-4 flex items-start gap-2.5 text-[13px] leading-relaxed text-charcoal">
          <input id={`${id}-confirm`} type="checkbox" checked={confirmed} aria-invalid={errors.confirm ? true : undefined} onChange={(event) => { setConfirmed(event.target.checked); setErrors((current) => ({ ...current, confirm: undefined })); }} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
          <span>
            I&apos;ve checked these details and they are accurate. I understand that {company ?? "the employer"}&apos;s hiring team will read them, along with what I {draft.transcript?.text ? "said" : "wrote"}
            {draft.method !== "text" && draft.transcript?.text ? ", and that my recording stays private unless I agree to share it" : ""}.
          </span>
        </label>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button size="lg" loading={pending} onClick={() => void submit()} className="w-full sm:w-auto">
            {pending ? "Sending…" : "Submit application"}
          </Button>
          <p role="status" aria-live="polite" className="text-xs text-stone">{status === "saving" ? "Saving your changes…" : status === "saved" ? "All changes saved" : ""}</p>
        </div>
      </section>
    </div>
  );
}

function NewExample({ onAdd, onCancel }: { onAdd: (fields: Partial<Record<StatementField, string>>, tools: string[]) => Promise<boolean>; onCancel: () => void }) {
  const id = useId();
  const [fields, setFields] = useState<Partial<Record<StatementField, string>>>({});
  const [tools, setTools] = useState("");
  const [empty, setEmpty] = useState(false);
  const [pending, setPending] = useState(false);

  async function add() {
    if (pending) return;
    const filled = Object.fromEntries(Object.entries(fields).filter(([, value]) => value.trim()).map(([name, value]) => [name, value.trim()]));
    if (!Object.keys(filled).length) return setEmpty(true);
    setPending(true);
    await onAdd(filled, listOf(tools, 12));
    setPending(false);
  }

  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); void add(); }} className="mt-4 rounded-[16px] border border-border bg-surface-raised p-4 sm:p-5">
      <h3 className="text-[0.9375rem] font-semibold text-ink">A new example</h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {STATEMENT_FIELDS.map((name) => {
          const meta = FIELD_LABELS[name];
          const control = { id: `${id}-${name}`, value: fields[name] ?? "", "aria-describedby": `${id}-${name}-hint`, onChange: (event: { target: { value: string } }) => { setEmpty(false); setFields((current) => ({ ...current, [name]: event.target.value })); } };
          return (
            <div key={name} className={`flex min-w-0 flex-col gap-1.5 ${meta.long ? "sm:col-span-2" : ""}`}>
              <label htmlFor={control.id} className="text-[13px] font-medium text-ink">{meta.label}</label>
              {meta.long ? <Textarea rows={3} {...control} className={`${NO_ZOOM} resize-y`} /> : <Input type={name === "artifactUrl" ? "url" : "text"} {...control} className={NO_ZOOM} />}
              <p id={`${id}-${name}-hint`} className="text-xs leading-relaxed text-stone">{meta.hint}</p>
            </div>
          );
        })}
        <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
          <label htmlFor={`${id}-tools`} className="text-[13px] font-medium text-ink">Tools and methods you used</label>
          <Input id={`${id}-tools`} value={tools} maxLength={600} className={NO_ZOOM} onChange={(event) => setTools(event.target.value)} />
        </div>
      </div>
      {empty && <p role="alert" className="mt-3 text-[13px] text-danger">Fill in at least one detail.</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="submit" size="md" loading={pending} className="min-h-11 sm:min-h-9">Add example</Button>
        <Button variant="secondary" size="md" onClick={onCancel} disabled={pending} className="min-h-11 sm:min-h-9">Cancel</Button>
      </div>
    </form>
  );
}
