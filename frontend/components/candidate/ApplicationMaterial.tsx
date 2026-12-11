"use client";

import { CircleCheck, CircleMinus, MessageCircleQuestion, Send } from "lucide-react";
import { useCallback, useId, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { quoteText } from "@/lib/evidence";
import { errorMessage } from "@/services/api";
import { answerQuestion, myScreening, submitEvidence } from "@/services/screening";
import type { CandidateScreening } from "@/types/screening";

/**
 * The candidate's side of the employer's screening: questions from the hiring team, what was read from their material
 * (when the employer shares it), and a way to correct it or add material. Nothing here changes the résumé they sent.
 */
export function ApplicationMaterial({ applicationId }: { applicationId: string }) {
  const fetcher = useCallback(() => myScreening(applicationId), [applicationId]);
  const query = useLiveQuery(fetcher, { intervalMs: 60_000 });
  const data = query.data;
  if (!data) return null;
  const hasQuestions = data.clarifications.length > 0;
  if (!hasQuestions && !data.visible && data.submissions.length === 0) return null;
  return (
    <Card className="p-5 sm:p-5">
      <h2 className="text-base font-semibold tracking-tight text-ink">Your application material</h2>
      <p className="mt-1 text-[13px] text-stone">What the hiring team read from what you sent, and their questions. Your résumé is never changed.</p>
      {data.clarifications.map((question) => (
        <Question key={question.id} question={question} onAnswered={(next) => query.setData(() => next)} />
      ))}
      {data.visible && data.criteria.length > 0 && (
        <ul className="mt-4 flex flex-col gap-2">
          {data.criteria.map((item) => (
            <li key={item.criterionId} className="text-[13px]">
              <p className="flex items-center gap-1.5 font-medium text-ink">
                {item.shown ? <CircleCheck aria-hidden className="size-4 text-success" /> : <CircleMinus aria-hidden className="size-4 text-stone" />}
                {item.label}
                <span className="sr-only">{item.shown ? ": found in your material" : ": not found in your material"}</span>
              </p>
              {item.found.map((quote) => <p key={quote} className="mt-0.5 ml-5.5 border-l-2 border-brand/30 pl-2 text-charcoal">{quoteText(quote)}</p>)}
              {!item.shown && <p className="mt-0.5 ml-5.5 text-stone">Not found in what you sent. If you have this experience, you can add it below.</p>}
            </li>
          ))}
        </ul>
      )}
      <AddMaterial applicationId={applicationId} data={data} onSent={(next) => query.setData(() => next)} />
    </Card>
  );
}

function Question({ question, onAnswered }: { question: CandidateScreening["clarifications"][number]; onAnswered: (next: CandidateScreening) => void }) {
  const id = useId();
  const toast = useToast();
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  return (
    <div className="mt-4 rounded-[12px] bg-accent-soft/60 p-3 ring-1 ring-brand-ink/10">
      <p className="flex items-start gap-2 text-[13px] font-medium text-ink"><MessageCircleQuestion aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" /> {question.question}</p>
      {question.status === "answered" ? (
        <p className="mt-1.5 ml-6 text-[13px] text-charcoal">Your answer: {question.answer}</p>
      ) : (
        <form
          className="mt-2 ml-6 flex flex-col gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            setSending(true);
            try {
              onAnswered(await answerQuestion(question.id, answer.trim()));
              toast({ title: "Answer sent", tone: "success" });
            } catch (error) {
              toast({ title: "Couldn't send your answer", description: errorMessage(error), tone: "error" });
            } finally {
              setSending(false);
            }
          }}
        >
          <label htmlFor={`${id}-answer`} className="sr-only">Your answer</label>
          <Textarea id={`${id}-answer`} rows={3} maxLength={4000} value={answer} onChange={(event) => setAnswer(event.target.value)} />
          <Button type="submit" size="sm" className="self-start" disabled={!answer.trim() || sending}><Send aria-hidden /> Send answer</Button>
        </form>
      )}
    </div>
  );
}

function AddMaterial({ applicationId, data, onSent }: { applicationId: string; data: CandidateScreening; onSent: (next: CandidateScreening) => void }) {
  const id = useId();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"correction" | "additional">("additional");
  const [criterionId, setCriterionId] = useState("");
  const [content, setContent] = useState("");
  return (
    <div className="mt-4 border-t border-ink/[0.08] pt-4">
      {data.submissions.length > 0 && (
        <ul className="mb-3 flex flex-col gap-1 text-[12.5px] text-charcoal">
          {data.submissions.map((item) => (
            <li key={item.id}>{item.kind === "correction" ? "Correction" : "Extra material"} sent {new Date(item.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}: {item.status === "pending" ? "waiting for the hiring team" : item.status}</li>
          ))}
        </ul>
      )}
      {open ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              onSent(await submitEvidence(applicationId, { kind, criterionId: criterionId || null, content: content.trim() }));
              setOpen(false);
              setContent("");
              toast({ title: "Sent to the hiring team", description: "They'll review it. Your résumé stays as you sent it.", tone: "success" });
            } catch (error) {
              toast({ title: "Couldn't send it", description: errorMessage(error), tone: "error" });
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="What is it?" htmlFor={`${id}-kind`}>
              <Select id={`${id}-kind`} value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
                <option value="additional">Extra material</option>
                <option value="correction">A correction</option>
              </Select>
            </Field>
            {data.criteria.length > 0 && (
              <Field label="About (optional)" htmlFor={`${id}-criterion`}>
                <Select id={`${id}-criterion`} value={criterionId} onChange={(event) => setCriterionId(event.target.value)}>
                  <option value="">Anything</option>
                  {data.criteria.map((item) => <option key={item.criterionId} value={item.criterionId}>{item.label}</option>)}
                </Select>
              </Field>
            )}
          </div>
          <Field label="Details" htmlFor={`${id}-content`}>
            <Textarea id={`${id}-content`} rows={4} minLength={10} maxLength={4000} value={content} onChange={(event) => setContent(event.target.value)} placeholder="e.g. I ran Kubernetes clusters at Acme from 2022 to 2024." />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={content.trim().length < 10}>Send to the hiring team</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Correct or add material</Button>
      )}
    </div>
  );
}
