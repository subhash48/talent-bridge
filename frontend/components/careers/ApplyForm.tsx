"use client";

import { LoaderCircle, Lock } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { ApplyProblemAlert, type ApplyProblem } from "@/components/careers/ApplyProblemAlert";
import { ApplyResultCard } from "@/components/careers/ApplyResultCard";
import {
  AvailabilityFieldset,
  LINKEDIN_PROBLEM,
  NO_ZOOM,
  fieldErrorsFrom,
  linkedInUrl,
  phoneProblem,
  problemFrom,
} from "@/components/careers/applyFields";
import { PhoneConsent } from "@/components/careers/PhoneConsent";
import { ResumeInput, readResume, resumeProblem } from "@/components/careers/ResumeInput";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, fieldErrorId } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { WEEKDAYS, type Weekday } from "@/lib/days";
import { applyToJob } from "@/services/careers";
import type { ApplyInput, ApplyResult, CareersSite } from "@/types/careers";

type Values = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  linkedinUrl: string;
  experienceNote: string;
};
type FieldName = keyof Values | "resume" | "availability";
type Errors = Partial<Record<FieldName, string>>;

const EMPTY: Values = { firstName: "", lastName: "", email: "", phone: "", linkedinUrl: "", experienceNote: "" };

const IDS: Record<FieldName, string> = {
  firstName: "apply-first-name",
  lastName: "apply-last-name",
  email: "apply-email",
  phone: "apply-phone",
  linkedinUrl: "apply-linkedin",
  experienceNote: "apply-experience",
  availability: "apply-availability",
  resume: "apply-resume",
};
const EMAIL_HINT_ID = "apply-email-hint";

// The API's field paths by their first part ("phone", "resume.data"), and the form's fields.
const API_FIELDS: Partial<Record<string, FieldName>> = {
  first_name: "firstName",
  last_name: "lastName",
  email: "email",
  phone: "phone",
  linkedin_url: "linkedinUrl",
  availability: "availability",
  experience_note: "experienceNote",
  resume: "resume",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(values: Values, resume: File | null, phoneRequired: boolean, days: DaysAsked): Errors {
  const errors: Errors = {};
  if (!values.firstName.trim()) errors.firstName = "Enter your first name.";
  if (!values.lastName.trim()) errors.lastName = "Enter your last name.";
  const email = values.email.trim();
  if (!email) errors.email = "Enter your email address.";
  else if (!EMAIL_PATTERN.test(email)) errors.email = "Enter a valid email address, like name@example.com.";
  const phone = phoneProblem(values.phone, phoneRequired);
  if (phone) errors.phone = phone;
  if (values.linkedinUrl.trim() && !linkedInUrl(values.linkedinUrl)) errors.linkedinUrl = LINKEDIN_PROBLEM;
  if (days.offered.length > 0 && days.chosen.length === 0) errors.availability = "Choose the days you can work.";
  const resumeError = resume ? resumeProblem(resume) : "Attach your résumé.";
  if (resumeError) errors.resume = resumeError;
  return errors;
}

/** The job's work days, and the ones the applicant ticked. */
type DaysAsked = { offered: readonly Weekday[]; chosen: readonly Weekday[] };

/**
 * The application form, then what happened to it. Nothing reaches the hiring team from here: the API
 * keeps the application pending until the applicant activates their candidate portal account or signs
 * in, and the result says which of those to do.
 */
export function ApplyForm({
  jobId,
  site = "demo",
  workDays = [],
}: {
  jobId: string;
  site?: CareersSite;
  /** The days the job needs: the form asks which of them they can work. */
  workDays?: readonly Weekday[];
}) {
  const native = site === "native";
  const [days, setDays] = useState<Weekday[]>([]);
  const [phoneConsent, setPhoneConsent] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // What was sent last, so "Try again" can send exactly the same.
  const sent = useRef<ApplyInput | null>(null);
  const [values, setValues] = useState<Values>(EMPTY);
  const [resume, setResume] = useState<File | null>(null);
  // Problems show from the first submit on, updating as they type; a chosen file is checked at once.
  const [checkAll, setCheckAll] = useState(false);
  const [resumeChosen, setResumeChosen] = useState(false);
  // Field errors only a submit finds: the API's, or a file that couldn't be read. Editing the field clears it.
  const [submitErrors, setSubmitErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<ApplyProblem | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [focusRequest, setFocusRequest] = useState<{ target: "invalid" | "submit" } | null>(null);

  // On Hirvello's own board a phone number is optional, and passed on only with their consent. The demo asks for one.
  const problems = validate(values, resume, !native, { offered: workDays, chosen: days });
  const errors: Errors = { ...submitErrors };
  for (const [field, message] of Object.entries(problems) as [FieldName, string][]) {
    if (checkAll || (field === "resume" && resumeChosen)) errors[field] = message;
  }

  // After a failed submit, once its problems have rendered: the first field with one, or the submit
  // button again (it was disabled while sending).
  useEffect(() => {
    if (!focusRequest) return;
    const selector = focusRequest.target === "invalid" ? '[aria-invalid="true"]' : 'button[type="submit"]';
    formRef.current?.querySelector<HTMLElement>(selector)?.focus();
  }, [focusRequest]);

  function toggleDay(day: Weekday) {
    setDays((current) => (current.includes(day) ? current.filter((each) => each !== day) : [...current, day]));
    setSubmitErrors((current) => ({ ...current, availability: undefined }));
  }

  function update(field: keyof Values) {
    return (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const { value } = event.target;
      setValues((current) => ({ ...current, [field]: value }));
      setSubmitErrors((current) => ({ ...current, [field]: undefined }));
    };
  }

  function chooseResume(file: File | null) {
    setResume(file);
    setResumeChosen(Boolean(file));
    setSubmitErrors((current) => ({ ...current, resume: undefined }));
  }

  const control = (field: Exclude<keyof Values, "experienceNote">, hintId?: string) => ({
    id: IDS[field],
    value: values[field],
    onChange: update(field),
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": [hintId, errors[field] && fieldErrorId(IDS[field])].filter(Boolean).join(" ") || undefined,
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setCheckAll(true);
    setProblem(null);
    if (!resume || Object.keys(problems).length > 0) {
      setFocusRequest({ target: "invalid" });
      return;
    }
    setPending(true);
    let upload: ApplyInput["resume"];
    try {
      upload = await readResume(resume);
    } catch {
      setSubmitErrors((current) => ({ ...current, resume: "We couldn't read that file. Choose it again." }));
      setPending(false);
      setFocusRequest({ target: "invalid" });
      return;
    }
    await send({
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      email: values.email.trim(),
      phone: values.phone.trim(),
      phoneConsent,
      linkedinUrl: linkedInUrl(values.linkedinUrl),
      resume: upload,
      availability: WEEKDAYS.filter((day) => days.includes(day)),
      experienceNote: values.experienceNote.trim() || null,
    });
  }

  async function send(input: ApplyInput) {
    setPending(true);
    setProblem(null);
    try {
      const outcome = await applyToJob(jobId, input, site);
      sent.current = input;
      setSubmitErrors({});
      setAttempts((count) => count + 1);
      setResult(outcome);
    } catch (error) {
      const { fields, complete } = fieldErrorsFrom(error, API_FIELDS, (field) => field !== "availability" || (native && workDays.length > 0));
      setSubmitErrors(fields);
      if (!complete) setProblem(problemFrom(error, site));
      if (Object.keys(fields).length > 0) {
        setResult(null); // from "Try again": back to the form, where the fields are
        setFocusRequest({ target: "invalid" });
      } else if (!result) {
        setFocusRequest({ target: "submit" });
      }
    } finally {
      setPending(false);
    }
  }

  function retry() {
    if (sent.current) void send(sent.current);
  }

  if (result) {
    return (
      <ApplyResultCard
        site={site}
        result={result}
        problem={problem}
        retrying={pending}
        stillFailing={attempts > 1 && result.status === "invitation_failed"}
        onRetry={retry}
      />
    );
  }

  return (
    <form ref={formRef} noValidate onSubmit={(event) => void submit(event)}>
      <Card className="p-5 sm:p-7">
        <h2 className="font-semibold tracking-tight text-ink">Your details</h2>
        <p className="mt-1 text-sm text-stone">Fields marked * are required.</p>
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor={IDS.firstName} error={errors.firstName} required>
            <Input {...control("firstName")} required autoComplete="given-name" maxLength={100} className={NO_ZOOM} />
          </Field>
          <Field label="Last name" htmlFor={IDS.lastName} error={errors.lastName} required>
            <Input {...control("lastName")} required autoComplete="family-name" maxLength={100} className={NO_ZOOM} />
          </Field>
          <Field label="Email" htmlFor={IDS.email} error={errors.email} required>
            <Input
              {...control("email", EMAIL_HINT_ID)}
              type="email"
              inputMode="email"
              required
              autoComplete="email"
              maxLength={254}
              placeholder="name@example.com"
              className={NO_ZOOM}
            />
            <p id={EMAIL_HINT_ID} className="text-xs text-faint">
              {native ? "Your candidate portal link is sent here." : "Your activation link is sent here."}
            </p>
          </Field>
          <Field label={native ? "Phone number (optional)" : "Phone number"} htmlFor={IDS.phone} error={errors.phone} required={!native}>
            <Input {...control("phone")} type="tel" required={!native} autoComplete="tel" maxLength={40} placeholder="+1 415 555 0100" className={NO_ZOOM} />
            {native && values.phone.trim() && <PhoneConsent id="apply-phone-consent" employer={null} checked={phoneConsent} onChange={setPhoneConsent} />}
          </Field>
          <Field label="LinkedIn URL (optional)" htmlFor={IDS.linkedinUrl} error={errors.linkedinUrl} className="sm:col-span-2">
            <Input
              {...control("linkedinUrl")}
              type="url"
              inputMode="url"
              autoComplete="url"
              maxLength={2000}
              placeholder="linkedin.com/in/your-name"
              className={NO_ZOOM}
            />
          </Field>
        </div>

        {native && workDays.length > 0 && (
          <AvailabilityFieldset
            id={IDS.availability}
            days={workDays}
            chosen={days}
            onToggle={toggleDay}
            error={errors.availability}
            disabled={pending}
            className="mt-6 border-t border-border pt-6"
          />
        )}

        {native && (
          <div className="mt-6 border-t border-border pt-6">
            <Field label="Your relevant experience (optional)" htmlFor={IDS.experienceNote} error={errors.experienceNote}>
              <Textarea
                id={IDS.experienceNote}
                value={values.experienceNote}
                onChange={update("experienceNote")}
                rows={3}
                maxLength={2000}
                placeholder="For example: two years on the till at a grocery store."
                className={NO_ZOOM}
              />
            </Field>
            <p className="mt-2 text-xs text-faint">In your own words. The hiring team sees it with your application.</p>
          </div>
        )}

        <div className="mt-6 border-t border-border pt-6">
          <Field label="Résumé" htmlFor={IDS.resume} error={errors.resume} required>
            <ResumeInput id={IDS.resume} file={resume} onChange={chooseResume} error={errors.resume} disabled={pending} />
          </Field>
          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-faint">
            <Lock aria-hidden className="mt-px size-3.5 shrink-0" />
            Your résumé is stored privately and shared only with the hiring team.
          </p>
        </div>

        {problem && (
          <div className="mt-6">
            <ApplyProblemAlert problem={problem} site={site} />
          </div>
        )}

        <div className="mt-6 flex justify-end border-t border-border pt-6">
          <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto">
            {pending && <LoaderCircle className="animate-spin" aria-hidden />}
            {pending ? "Sending…" : "Submit application"}
          </Button>
        </div>
        <p className="sr-only" aria-live="polite">
          {pending ? "Sending your application…" : ""}
        </p>
      </Card>
    </form>
  );
}
