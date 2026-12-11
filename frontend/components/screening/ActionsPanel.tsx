"use client";

import { Check, Flag, MessageCircleQuestion, PenLine, X } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { StatusBadge } from "@/components/copilot/parts";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { quoteText } from "@/lib/evidence";
import { STATUS_LABELS, type EvidenceStatus } from "@/types/career";
import type { Decision, ScreeningDetail, ScreeningResult, Teammate } from "@/types/screening";

type Run = (action: () => Promise<ScreeningDetail | unknown>) => Promise<void>;

type Props = {
  detail: ScreeningDetail;
  team: Teammate[];
  act: Run;
  api: {
    review: (input: { kind: "override" | "note" | "decision"; criterionId?: string; status?: EvidenceStatus; decision?: Decision; note: string }) => Promise<unknown>;
    ask: (question: string, criterionId?: string | null) => Promise<unknown>;
    withdraw: (questionId: string) => Promise<unknown>;
    reviewSubmission: (submissionId: string, accept: boolean, note?: string) => Promise<unknown>;
    assign: (userId: string | null) => Promise<unknown>;
    flag: (value: string | null) => Promise<unknown>;
  };
};

const DECISIONS: { value: Decision; label: string }[] = [
  { value: "advance", label: "Advance" },
  { value: "hold", label: "Hold" },
  { value: "decline", label: "Decline" },
];

/** Right panel: the job's criteria with their evidence, and everything a person does about them. */
export function ActionsPanel({ detail, team, act, api }: Props) {
  const id = useId();
  const [note, setNote] = useState("");
  const [decision, setDecision] = useState<Decision | "">("");
  const [question, setQuestion] = useState("");
  const [flagText, setFlagText] = useState("");
  const latestDecision = [...detail.reviews].reverse().find((review) => review.kind === "decision");

  async function record(event: FormEvent) {
    event.preventDefault();
    if (!note.trim()) return;
    await act(() => api.review(decision ? { kind: "decision", decision, note: note.trim() } : { kind: "note", note: note.trim() }));
    setNote("");
    setDecision("");
  }

  async function askQuestion(event: FormEvent) {
    event.preventDefault();
    if (question.trim().length < 5) return;
    await act(() => api.ask(question.trim()));
    setQuestion("");
  }

  return (
    <section aria-label="Criteria and actions" className="flex min-w-0 flex-col gap-4">
      <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
        <h3 className="text-[13px] font-semibold text-ink">Criteria (version {detail.criteriaVersion ?? "–"})</h3>
        <ul className="mt-2 flex flex-col gap-3">
          {detail.results.map((result) => (
            <CriterionRow key={result.criterionId} result={result} onOverride={(status, reason) => act(() => api.review({ kind: "override", criterionId: result.criterionId, status, note: reason }))} />
          ))}
        </ul>
        {detail.results.length === 0 && <p className="mt-2 text-[12.5px] text-stone">Screen this application to see its evidence.</p>}
      </div>

      <form onSubmit={(event) => void record(event)} className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
        <h3 className="text-[13px] font-semibold text-ink">Your decision</h3>
        <p className="mt-0.5 text-[12px] text-stone">Recorded with your name. It doesn&apos;t move the application: change its stage yourself when you&apos;re ready.</p>
        {latestDecision && (
          <p className="mt-2 text-[12.5px] text-charcoal">
            Latest: <span className="font-medium text-ink">{DECISIONS.find((item) => item.value === latestDecision.decision)?.label}</span> by {latestDecision.reviewer ?? "a teammate"}: &ldquo;{latestDecision.note}&rdquo;
          </p>
        )}
        <fieldset className="mt-3">
          <legend className="sr-only">Decision</legend>
          <div className="flex flex-wrap gap-1.5">
            {DECISIONS.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={decision === item.value}
                onClick={() => setDecision(decision === item.value ? "" : item.value)}
                className={decision === item.value ? "min-h-8 rounded-full bg-brand px-3 text-[12.5px] font-medium text-on-brand" : "min-h-8 rounded-full bg-overlay px-3 text-[12.5px] font-medium text-charcoal ring-1 ring-ink/10"}
              >
                {item.label}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label={decision ? "Why (job-related reasons only)" : "Note"} htmlFor={`${id}-note`} className="mt-3">
          <Textarea id={`${id}-note`} rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <Button type="submit" size="sm" className="mt-3" disabled={!note.trim()}>
          <PenLine aria-hidden /> {decision ? "Record decision" : "Add note"}
        </Button>
        {detail.reviews.filter((review) => review.kind === "note").length > 0 && (
          <ul className="mt-3 flex flex-col gap-1.5 border-t border-ink/[0.08] pt-3">
            {detail.reviews.filter((review) => review.kind === "note").map((review) => (
              <li key={review.id} className="text-[12.5px] text-charcoal"><span className="font-medium text-ink">{review.reviewer ?? "A teammate"}:</span> {review.note}</li>
            ))}
          </ul>
        )}
      </form>

      <form onSubmit={(event) => void askQuestion(event)} className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-ink"><MessageCircleQuestion aria-hidden className="size-4 text-stone" /> Ask the candidate</h3>
        <p className="mt-0.5 text-[12px] text-stone">A job-related question, shown in their portal. Their résumé and answer are both kept.</p>
        <Field label="Question" htmlFor={`${id}-question`} className="mt-2">
          <Textarea id={`${id}-question`} rows={2} maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} />
        </Field>
        <Button type="submit" size="sm" variant="secondary" className="mt-2" disabled={question.trim().length < 5}>Send question</Button>
        {detail.clarifications.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2 border-t border-ink/[0.08] pt-3">
            {detail.clarifications.map((item) => (
              <li key={item.id} className="text-[12.5px]">
                <p className="font-medium text-ink">{item.question}</p>
                {item.status === "answered" && <p className="mt-0.5 text-charcoal">&ldquo;{item.answer}&rdquo;</p>}
                {item.status === "open" && (
                  <p className="mt-0.5 flex items-center gap-2 text-stone">
                    Waiting for an answer
                    <button type="button" className="text-brand-ink underline" onClick={() => void act(() => api.withdraw(item.id))}>Withdraw</button>
                  </p>
                )}
                {item.status === "withdrawn" && <p className="mt-0.5 text-stone">Withdrawn</p>}
              </li>
            ))}
          </ul>
        )}
      </form>

      {detail.submissions.length > 0 && (
        <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
          <h3 className="text-[13px] font-semibold text-ink">From the candidate</h3>
          <p className="mt-0.5 text-[12px] text-stone">Corrections and extra material. Accepted material counts the next time you screen.</p>
          <ul className="mt-2 flex flex-col gap-2">
            {detail.submissions.map((item) => (
              <li key={item.id} className="rounded-[10px] bg-surface p-3 text-[12.5px]">
                <p className="text-stone">{item.kind === "correction" ? "Correction" : "Extra material"} · {item.status}</p>
                <p className="mt-1 text-charcoal">{item.content}</p>
                {item.status === "pending" && (
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => void act(() => api.reviewSubmission(item.id, true))}><Check aria-hidden /> Accept</Button>
                    <Button size="sm" variant="ghost" onClick={() => void act(() => api.reviewSubmission(item.id, false))}><X aria-hidden /> Decline</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
        <Field label="Assigned to" htmlFor={`${id}-assign`}>
          <Select id={`${id}-assign`} value={detail.assignedTo ?? ""} onChange={(event) => void act(() => api.assign(event.target.value || null))}>
            <option value="">No one</option>
            {team.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </Select>
        </Field>
        <div className="mt-3">
          {detail.reviewFlag ? (
            <p className="flex items-center justify-between gap-2 text-[12.5px] text-charcoal">
              <span className="flex items-center gap-1.5"><Flag aria-hidden className="size-3.5 text-highlight" /> {detail.reviewFlag}</span>
              <button type="button" className="text-brand-ink underline" onClick={() => void act(() => api.flag(null))}>Clear</button>
            </p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (flagText.trim()) void act(() => api.flag(flagText.trim())).then(() => setFlagText(""));
              }}
              className="flex items-end gap-2"
            >
              <Field label="Flag for review" htmlFor={`${id}-flag`} className="flex-1">
                <Input id={`${id}-flag`} value={flagText} maxLength={300} placeholder="e.g. check portfolio link" onChange={(event) => setFlagText(event.target.value)} />
              </Field>
              <Button type="submit" size="sm" variant="secondary" disabled={!flagText.trim()}><Flag aria-hidden /> Flag</Button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

function CriterionRow({ result, onOverride }: { result: ScreeningResult; onOverride: (status: EvidenceStatus, reason: string) => Promise<void> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<EvidenceStatus>(result.override ?? result.status);
  const [reason, setReason] = useState("");
  return (
    <li className="text-[12.5px]">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 font-medium text-ink">{result.label}{result.importance === "preferred" && <span className="font-normal text-stone"> · preferred</span>}</p>
        <StatusBadge status={result.override ?? result.status} />
      </div>
      <p className="mt-0.5 text-charcoal">{result.explanation}</p>
      {result.override && (
        <p className="mt-0.5 text-stone">Changed from &ldquo;{STATUS_LABELS[result.status]}&rdquo; by a reviewer: {result.overrideNote}</p>
      )}
      {result.evidence.slice(0, 2).map((item) => (
        <p key={item.quote} className="mt-1 border-l-2 border-brand/40 pl-2 text-charcoal">
          {quoteText(item.quote)} <span className="text-stone">({item.match === "related" ? `related: ${item.term}` : item.contextLabel}{item.entry ? `, ${item.entry}` : ""})</span>
        </p>
      ))}
      {open ? (
        <form
          className="mt-2 flex flex-col gap-2 rounded-[10px] bg-surface p-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim()) void onOverride(status, reason.trim()).then(() => setOpen(false));
          }}
        >
          <label htmlFor={`${id}-status`} className="font-medium text-ink">Your reading</label>
          <Select id={`${id}-status`} value={status} onChange={(event) => setStatus(event.target.value as EvidenceStatus)} className="h-9">
            {(Object.keys(STATUS_LABELS) as EvidenceStatus[]).map((value) => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}
          </Select>
          <label htmlFor={`${id}-reason`} className="font-medium text-ink">Why</label>
          <Input id={`${id}-reason`} value={reason} required maxLength={2000} onChange={(event) => setReason(event.target.value)} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!reason.trim()}>Save</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 text-brand-ink underline">Change reading</button>
      )}
    </li>
  );
}
