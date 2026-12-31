"use client";

import { Lock, ShieldCheck, Trash2, Undo2 } from "lucide-react";
import { useCallback, useId, useState } from "react";

import { RecordingLoader } from "@/components/media/RecordingLoader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { formatDate } from "@/lib/format";
import { exampleTitle, FIELD_LABELS, methodLabel } from "@/lib/intake";
import { clock } from "@/lib/recording";
import { errorMessage } from "@/services/api";
import { decideRecordingRequest, deleteMyRecording, myRecordingPath, mySubmission, revokeRecordingAccess, withdrawApplication } from "@/services/intake";
import { STATEMENT_FIELDS, type AccessRequest, type Submission } from "@/types/intake";

type Props = {
  applicationId: string;
  /** Something changed that the rest of the page shows too (the application was withdrawn). */
  onChanged?: () => void;
};

const REQUEST_STATUS: Record<AccessRequest["status"], string> = {
  requested: "Waiting for your answer",
  approved: "You approved this",
  declined: "You declined this",
  revoked: "Access ended",
  expired: "Approval ran out",
};

/**
 * What the candidate sent, exactly as it was frozen when they submitted, and what is theirs to decide afterwards:
 * whether a hiring team may open their recording (asked each time, never assumed), deleting the recording, and
 * withdrawing the application.
 */
export function SubmissionCard({ applicationId, onChanged }: Props) {
  const toast = useToast();
  const load = useCallback(() => mySubmission(applicationId), [applicationId]);
  const query = useLiveQuery(load, { intervalMs: 30_000 });
  const [confirm, setConfirm] = useState<"withdraw" | "delete" | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const data = query.data;
  if (!data) return null;
  if (!data.guided && !data.canWithdraw && !data.withdrawnAt) return null;

  /** One action at a time; the card shows the API's answer, or says why it couldn't. */
  async function act(key: string, work: () => Promise<Submission>, done: string): Promise<boolean> {
    if (pending) return false;
    setPending(key);
    try {
      const next = await work();
      query.setData(() => next);
      toast({ title: done });
      onChanged?.();
      return true;
    } catch (error) {
      toast({ title: errorMessage(error), tone: "error" });
      void query.refresh();
      return false;
    } finally {
      setPending(null);
    }
  }

  const waiting = data.access.filter((item) => item.status === "requested");
  const others = data.access.filter((item) => item.status !== "requested");
  const recording = data.recording;
  const kind = recording.kinds.includes("video") ? "video" : "audio";

  return (
    <Card className="p-5 sm:p-5">
      <h2 className="text-base font-semibold tracking-tight text-ink">{data.guided ? "What you sent" : "Your application"}</h2>

      {waiting.map((request) => (
        <RequestToDecide
          key={request.id}
          request={request}
          grantDays={data.grantDays}
          busy={pending !== null}
          onDecide={(approve, consent) => act(`decide-${request.id}`, () => decideRecordingRequest(request.id, approve, consent), approve ? "Recording shared with the hiring team" : "Request declined")}
        />
      ))}

      {data.guided && (
        <>
          <p className="mt-1 text-[13px] text-stone">
            {methodLabel(data.method)}
            {data.submittedAt && <span suppressHydrationWarning> · sent {formatDate(data.submittedAt)}</span>}
            {data.fixture && " · demonstration data, read by a local stand-in"}
          </p>
          {data.redacted ? (
            <p className="mt-3 text-[13px] leading-relaxed text-charcoal">The text of this application was deleted when its retention period ended. The application itself is still on record.</p>
          ) : (
            <details className="mt-3 rounded-[12px] border border-border p-3.5">
              <summary className="cursor-pointer text-sm font-medium text-ink">{sentSummary(data)}</summary>
              <p className="mt-2 text-xs leading-relaxed text-stone">This is exactly what the hiring team reads. It can&apos;t be changed after sending.</p>
              {data.mode === "questions" && (
                <ol className="mt-3 flex flex-col gap-4">
                  {(data.questions ?? []).map((item, index) => (
                    <li key={item.id}>
                      <p className="text-[13px] font-medium text-ink">{index + 1}. {item.prompt}</p>
                      {!item.transcript && !item.written && <p className="mt-1 text-[13px] text-stone">Not answered.</p>}
                      {(item.written ?? item.transcript) && (
                        <p className="mt-1 text-[13px] leading-relaxed text-charcoal"><span className="text-stone">{item.written ? "What you wrote: " : "What you said: "}</span>{item.written ?? item.transcript}</p>
                      )}
                      {item.answer && <p className="mt-1 text-[13px] text-charcoal"><span className="text-stone">What was read from it: </span>{item.answer}</p>}
                      {item.edited && <p className="mt-1 text-[13px] text-charcoal"><span className="text-stone">Your own wording: </span>{item.edited}</p>}
                    </li>
                  ))}
                </ol>
              )}
              <ul className="mt-3 flex flex-col gap-4">
                {data.statements.filter((statement) => statement.include).map((statement) => (
                  <li key={statement.id}>
                    <p className="text-[13px] font-medium text-ink">{exampleTitle(statement)}</p>
                    <dl className="mt-1.5 flex flex-col gap-1 text-[13px]">
                      {STATEMENT_FIELDS.filter((name) => name !== "title" && statement.fields[name]?.value).map((name) => (
                        <div key={name} className="flex flex-col sm:flex-row sm:gap-3">
                          <dt className="shrink-0 text-stone sm:w-40">{FIELD_LABELS[name].label}</dt>
                          <dd className="min-w-0 break-words text-charcoal">{statement.fields[name]?.value}</dd>
                        </div>
                      ))}
                      {statement.tools.value.length > 0 && (
                        <div className="flex flex-col sm:flex-row sm:gap-3">
                          <dt className="shrink-0 text-stone sm:w-40">Tools and methods</dt>
                          <dd className="min-w-0 break-words text-charcoal">{statement.tools.value.join(", ")}</dd>
                        </div>
                      )}
                    </dl>
                  </li>
                ))}
              </ul>
              {data.skills.length > 0 && <p className="mt-4 text-[13px] text-charcoal"><span className="text-stone">Skills: </span>{data.skills.join(", ")}</p>}
              {data.answered.length > 0 && (
                <>
                  <h3 className="mt-4 text-xs font-medium text-stone">Follow-up questions you answered</h3>
                  <ul className="mt-1.5 flex flex-col gap-2 text-[13px]">
                    {data.answered.map((item) => (
                      <li key={item.question}>
                        <p className="text-ink">{item.question}</p>
                        <p className="text-charcoal">{item.answer}</p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {data.sourceText && (
                <>
                  <h3 className="mt-4 text-xs font-medium text-stone">{data.method === "text" ? "What you wrote" : "What you said, as text"}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed whitespace-pre-wrap text-charcoal">{data.sourceText}</p>
                </>
              )}
            </details>
          )}
        </>
      )}

      {data.guided && data.method !== "text" && (
        <div className="mt-5 border-t border-border pt-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Lock aria-hidden className="size-4 text-stone" /> Your recording
          </h3>
          {recording.exists ? (
            <>
              <p className="mt-1.5 text-[13px] leading-relaxed text-charcoal">
                Private{recording.durationMs ? `, ${clock(recording.durationMs)} long` : ""}. The hiring team reads the text above, not the recording. They can ask to open it only after shortlisting you, and it opens only if you agree.
                {recording.expiresAt && <span suppressHydrationWarning> It is deleted on {formatDate(recording.expiresAt)}.</span>}
              </p>
              {recording.onHold && <p className="mt-1.5 text-[13px] leading-relaxed text-charcoal">It is being kept for a legal reason for now, so it can&apos;t be deleted yet. That never lets anyone open it.</p>}
              <div className="mt-3 flex flex-col gap-3">
                {recording.mediaId && <RecordingLoader path={myRecordingPath(recording.mediaId)} kind={kind} action="Play my recording" label="Your recorded answer" />}
                {!recording.onHold && (
                  <div>
                    <Button variant="danger" size="sm" onClick={() => setConfirm("delete")} disabled={pending !== null} className="min-h-11 sm:min-h-8">
                      <Trash2 aria-hidden /> Delete my recording
                    </Button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="mt-1.5 text-[13px] leading-relaxed text-charcoal">
              {recording.deletedAt ? <span suppressHydrationWarning>Deleted on {formatDate(recording.deletedAt)}. Nobody can open it, and the details you sent stay with your application.</span> : "There is no recording with this application."}
            </p>
          )}
          {others.length > 0 && (
            <ul className="mt-4 flex flex-col gap-2.5" aria-label="Requests to open your recording">
              {others.map((request) => (
                <li key={request.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
                  <p className="min-w-0 text-charcoal">
                    <span className="font-medium text-ink">{REQUEST_STATUS[request.status]}</span>
                    {" · "}
                    {request.requestedBy ?? "The hiring team"}
                    {request.company ? ` at ${request.company}` : ""}
                    <span suppressHydrationWarning>, asked {formatDate(request.requestedAt)}</span>
                    {request.status === "approved" && request.expiresAt && <span suppressHydrationWarning>. They can open it until {formatDate(request.expiresAt)}</span>}
                  </p>
                  {request.status === "approved" && (
                    <Button variant="secondary" size="sm" loading={pending === `revoke-${request.id}`} disabled={pending !== null} onClick={() => void act(`revoke-${request.id}`, () => revokeRecordingAccess(request.id), "Access to your recording ended")} className="min-h-11 sm:min-h-8">
                      <Undo2 aria-hidden /> Take back access
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(data.canWithdraw || data.withdrawnAt) && (
        <div className="mt-5 border-t border-border pt-4">
          {data.withdrawnAt ? (
            <p className="text-[13px] text-charcoal" suppressHydrationWarning>You withdrew this application on {formatDate(data.withdrawnAt)}.</p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-[13px] text-charcoal">Changed your mind? You can withdraw at any time before a decision.</p>
              <Button variant="secondary" size="sm" onClick={() => setConfirm("withdraw")} disabled={pending !== null} className="min-h-11 sm:min-h-8">Withdraw application</Button>
            </div>
          )}
        </div>
      )}

      <Modal
        open={confirm === "withdraw"}
        onClose={() => setConfirm(null)}
        title="Withdraw this application?"
        description={`${data.company ?? "The employer"}'s hiring team will see that you withdrew. ${recording.exists ? "Your recording is deleted and nobody can open it. " : ""}This can't be undone.`}
      >
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirm(null)} disabled={pending !== null}>Keep my application</Button>
          <Button variant="danger" loading={pending === "withdraw"} onClick={async () => { if (await act("withdraw", () => withdrawApplication(applicationId), "Application withdrawn")) setConfirm(null); }}>Withdraw</Button>
        </div>
      </Modal>
      <Modal
        open={confirm === "delete"}
        onClose={() => setConfirm(null)}
        title="Delete your recording?"
        description="It is removed for good and nobody can open it, including you. The text and details you sent stay with your application."
      >
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirm(null)} disabled={pending !== null}>Keep it</Button>
          <Button variant="danger" loading={pending === "delete"} onClick={async () => { if (await act("delete", () => deleteMyRecording(applicationId), "Recording deleted")) setConfirm(null); }}>Delete recording</Button>
        </div>
      </Modal>
    </Card>
  );
}

/** What the frozen application holds, in a few words: its examples and skills, or just the answer itself. */
function sentSummary(data: Submission): string {
  if (data.mode === "questions") {
    const count = data.questions?.length ?? 0;
    return count === 1 ? "Your answer to the employer's question" : `Your answers to the employer's ${count} questions`;
  }
  const examples = data.statements.filter((statement) => statement.include).length;
  const parts = [];
  if (examples > 0) parts.push(examples === 1 ? "1 work example" : `${examples} work examples`);
  if (data.skills.length > 0) parts.push(data.skills.length === 1 ? "1 skill" : `${data.skills.length} skills`);
  if (parts.length === 0) return data.method === "text" ? "Your written answer" : "Your answer, as text";
  return parts.join(", ");
}

/** A hiring team asked to open the recording. Sharing is its own agreement, asked here and nowhere else. */
function RequestToDecide({ request, grantDays, busy, onDecide }: { request: AccessRequest; grantDays: number; busy: boolean; onDecide: (approve: boolean, consent: boolean) => Promise<boolean> }) {
  const id = useId();
  const [consent, setConsent] = useState(false);
  const [missing, setMissing] = useState(false);
  const [choice, setChoice] = useState<"approve" | "decline" | null>(null);
  const who = `${request.requestedBy ?? "The hiring team"}${request.company ? ` at ${request.company}` : ""}`;

  async function decide(approve: boolean) {
    if (busy) return;
    if (approve && !consent) return setMissing(true);
    setChoice(approve ? "approve" : "decline");
    await onDecide(approve, consent);
    setChoice(null);
  }

  return (
    <div className="mt-4 rounded-[14px] border border-brand-ink/25 bg-brand-soft p-4">
      <p className="flex items-start gap-2 text-sm font-medium text-ink">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" /> {who} asked to open your recording
      </p>
      {request.reason && <p className="mt-1.5 ml-6 text-[13px] leading-relaxed text-charcoal">&ldquo;{request.reason}&rdquo;</p>}
      <p className="mt-1.5 ml-6 text-[13px] leading-relaxed text-charcoal">
        You&apos;re on their shortlist. Saying no doesn&apos;t change your application: they already have the text and details you sent. If you say yes, they can play it for {grantDays} days, and you can take that back whenever you like.
      </p>
      <label htmlFor={`${id}-share`} className="mt-3 ml-6 flex items-start gap-2.5 text-[13px] leading-relaxed text-charcoal">
        <input id={`${id}-share`} type="checkbox" checked={consent} aria-invalid={missing || undefined} onChange={(event) => { setConsent(event.target.checked); setMissing(false); }} className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
        <span>I agree to share my recording with this hiring team for {grantDays} days.</span>
      </label>
      {missing && <p role="alert" className="mt-1.5 ml-6 text-[13px] text-danger">Tick the box to share it, or choose Decline.</p>}
      <div className="mt-3 ml-6 flex flex-wrap gap-3">
        <Button size="md" loading={choice === "approve"} disabled={busy} onClick={() => void decide(true)} className="min-h-11 sm:min-h-9">Share my recording</Button>
        <Button variant="secondary" size="md" loading={choice === "decline"} disabled={busy} onClick={() => void decide(false)} className="min-h-11 sm:min-h-9">Decline</Button>
      </div>
    </div>
  );
}
