"use client";

import { MessageSquareText } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Bullets, GeneratorNote, PanelError, PanelLoading, SectionTitle } from "@/components/copilot/parts";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useRequest } from "@/hooks/useRequest";
import { interviewPrep, practiceFeedback } from "@/services/career";
import type { JobOrigin } from "@/types/careers";

const STAGES = [
  { value: "", label: "Any stage" },
  { value: "screening", label: "Screening call" },
  { value: "technical", label: "Technical interview" },
  { value: "behavioral", label: "Behavioural interview" },
  { value: "final", label: "Final round" },
];

/** Module F: practice questions from the posting and the résumé, and coaching on practice answers. */
export function InterviewPanel({ jobId, origin, resumeId }: { jobId: string; origin: JobOrigin; resumeId: string }) {
  const id = useId();
  const [stage, setStage] = useState("");
  const [question, setQuestion] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const prep = useRequest(interviewPrep);
  const coaching = useRequest(practiceFeedback);
  const { run } = prep;
  useEffect(() => {
    void run({ jobId, origin, resumeId, stage: stage || null });
  }, [run, jobId, origin, resumeId, stage]);

  function practise(text: string) {
    setQuestion(text);
    setAnswer("");
    coaching.reset();
  }

  const groups = prep.data
    ? [
        { title: "About the role", items: prep.data.technical },
        { title: "About how you work", items: prep.data.behavioral },
        { title: "About your projects and roles", items: prep.data.projectDiscussion },
      ]
    : [];

  return (
    <div className="flex flex-col gap-5">
      <Field label="Interview stage" htmlFor={`${id}-stage`} className="max-w-xs">
        <Select id={`${id}-stage`} value={stage} onChange={(event) => setStage(event.target.value)}>
          {STAGES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      {prep.loading && !prep.data && <PanelLoading label="Preparing interview questions" />}
      {prep.error && <PanelError message={prep.error} onRetry={() => void run({ jobId, origin, resumeId, stage: stage || null })} />}
      {prep.data && (
        <>
          <p className="rounded-[12px] bg-accent-soft/70 px-4 py-3 text-[13px] text-ink ring-1 ring-brand-ink/10">{prep.data.note}</p>
          {groups.map((group) =>
            group.items.length ? (
              <section key={group.title} className="flex flex-col gap-2">
                <SectionTitle>{group.title}</SectionTitle>
                <ul className="flex flex-col gap-2">
                  {group.items.map((item) => (
                    <li key={item} className="flex flex-col gap-2 rounded-[12px] bg-overlay/70 px-3.5 py-3 ring-1 ring-ink/[0.06] sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-[13px] text-ink">{item}</span>
                      <Button size="sm" variant="ghost" onClick={() => practise(item)} aria-label={`Practise: ${item}`}>
                        <MessageSquareText aria-hidden /> Practise
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null,
          )}
          <section className="flex flex-col gap-2">
            <SectionTitle>Questions you could ask them</SectionTitle>
            <Bullets items={prep.data.questionsToAsk} />
          </section>
          <GeneratorNote generator={prep.data.generator} />
        </>
      )}

      {question && (
        <section aria-label="Practice answer" className="flex flex-col gap-3 rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
          <p className="text-sm font-medium text-ink">{question}</p>
          <Field label="Your answer (not saved or shared)" htmlFor={`${id}-answer`}>
            <Textarea id={`${id}-answer`} rows={6} maxLength={4000} value={answer} onChange={(event) => setAnswer(event.target.value)} />
          </Field>
          <div>
            <Button
              size="sm"
              disabled={!answer.trim() || coaching.loading}
              onClick={() => void coaching.run({ jobId, origin, resumeId, question, answer })}
            >
              {coaching.loading ? "Reading your answer…" : "Get coaching"}
            </Button>
          </div>
          {coaching.error && <PanelError message={coaching.error} />}
          {coaching.data && (
            <div aria-live="polite" className="flex flex-col gap-2">
              <Bullets items={coaching.data.points} />
              <GeneratorNote generator={coaching.data.generator}>There&apos;s no score: just ways to make it stronger.</GeneratorNote>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
