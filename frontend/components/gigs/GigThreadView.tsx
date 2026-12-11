"use client";

import { Ban, Flag, Send } from "lucide-react";
import { useCallback, useId, useState, type FormEvent } from "react";

import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api";
import { blockPerson, gigThread, reportGig, sendGigMessage } from "@/services/gigs";

/** The private conversation between a requester and one responder. Only the two of them can read it. */
export function GigThreadView({ responseId, onChanged }: { responseId: string; onChanged?: () => void }) {
  const id = useId();
  const toast = useToast();
  const fetcher = useCallback(() => gigThread(responseId), [responseId]);
  const query = useLiveQuery(fetcher, { intervalMs: 10_000 });
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      const next = await sendGigMessage(responseId, body.trim());
      query.setData(() => next);
      setBody("");
    } catch (error) {
      toast({ title: "Message not sent", description: errorMessage(error), tone: "error" });
    } finally {
      setSending(false);
    }
  }

  async function safety(action: "block" | "report") {
    try {
      if (action === "block") {
        await blockPerson(responseId);
        toast({ title: "Blocked", description: "You won't see each other's requests or messages. You can unblock them under My responses.", tone: "success" });
      } else {
        await reportGig({ responseId }, "inappropriate");
        toast({ title: "Reported", description: "Hirvello's moderators will look at it.", tone: "success" });
      }
      await query.refresh();
      onChanged?.();
    } catch (error) {
      toast({ title: "That didn't work", description: errorMessage(error), tone: "error" });
    }
  }

  if (!query.data) return query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading the conversation" />;
  const thread = query.data;
  const other = thread.response.responder?.displayName ?? thread.response.requester?.displayName ?? "them";
  return (
    <section aria-label={`Conversation with ${other}`} className="flex flex-col gap-3">
      <ol aria-live="polite" className="flex max-h-[26rem] flex-col gap-2 overflow-y-auto rounded-[14px] bg-surface p-3 ring-1 ring-ink/[0.06]">
        {thread.messages.length === 0 && <li className="py-6 text-center text-[13px] text-stone">No messages yet. Say hello and agree the details.</li>}
        {thread.messages.map((message) => (
          <li key={message.id} className={cn("max-w-[85%] rounded-[14px] px-3 py-2 text-[13.5px]", message.mine ? "self-end bg-brand text-on-brand" : "self-start bg-overlay text-ink ring-1 ring-ink/[0.06]")}>
            <span className="sr-only">{message.mine ? "You" : other}: </span>
            {message.body}
            <span className={cn("mt-0.5 block text-[11px]", message.mine ? "text-on-brand/80" : "text-stone")}>
              {new Date(message.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            </span>
          </li>
        ))}
      </ol>
      {thread.note && <p className="text-[12px] text-stone">{thread.note}</p>}
      {thread.canSend && (
        <form onSubmit={(event) => void send(event)} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label htmlFor={`${id}-body`} className="sr-only">Message {other}</label>
          <Textarea id={`${id}-body`} rows={2} maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} className="flex-1" />
          <Button type="submit" disabled={sending || !body.trim()}><Send aria-hidden /> Send</Button>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        {!thread.response.blocked && <Button size="sm" variant="ghost" onClick={() => void safety("block")}><Ban aria-hidden /> Block {other}</Button>}
        <Button size="sm" variant="ghost" onClick={() => void safety("report")}><Flag aria-hidden /> Report</Button>
      </div>
    </section>
  );
}
