"use client";

import { Bookmark, BookmarkCheck, Flag, MessagesSquare, Send } from "lucide-react";
import Link from "next/link";
import { useId, useState, type FormEvent } from "react";

import { Button, buttonStyles } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage } from "@/services/api";
import { reportGig, respondToGig, saveGig } from "@/services/gigs";
import type { GigDetail } from "@/types/gigs";

/** Respond to a request, save it, or report it, as the signed-in person. Nobody's contact details are shared. */
export function GigActions({ gig }: { gig: GigDetail }) {
  const id = useId();
  const [message, setMessage] = useState("");
  const [rate, setRate] = useState("");
  const [availability, setAvailability] = useState("");
  const [responseId, setResponseId] = useState(gig.myResponseId);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [saved, setSaved] = useState(gig.saved);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("spam");
  const [details, setDetails] = useState("");
  const [reported, setReported] = useState(false);

  async function respond(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      const response = await respondToGig(gig.id, { message: message.trim(), proposedRate: rate.trim() || null, availability: availability.trim() || null });
      setResponseId(response.id);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  async function report(event: FormEvent) {
    event.preventDefault();
    try {
      await reportGig({ gigId: gig.id }, reason, details.trim());
      setReported(true);
      setReporting(false);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {responseId ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-ink">You&apos;ve responded to this request.</p>
          <Link href={`/candidate/gig-responses?open=${responseId}`} className={buttonStyles({ className: "w-full" })}>
            <MessagesSquare aria-hidden /> Open the conversation
          </Link>
        </div>
      ) : (
        <form onSubmit={(event) => void respond(event)} className="flex flex-col gap-3">
          <Field label="Your message" htmlFor={`${id}-message`} required>
            <Textarea id={`${id}-message`} rows={5} required minLength={10} maxLength={2000} value={message} onChange={(event) => setMessage(event.target.value)}
              placeholder="Say how you can help and when you're available. Keep contact details for the conversation." />
          </Field>
          <Field label="Your rate (optional)" htmlFor={`${id}-rate`}>
            <Input id={`${id}-rate`} maxLength={80} value={rate} onChange={(event) => setRate(event.target.value)} placeholder="e.g. $20 an hour" />
          </Field>
          <Field label="When you're available (optional)" htmlFor={`${id}-availability`}>
            <Input id={`${id}-availability`} maxLength={200} value={availability} onChange={(event) => setAvailability(event.target.value)} />
          </Field>
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
          <Button type="submit" size="lg" disabled={sending || message.trim().length < 10}><Send aria-hidden /> {sending ? "Sending…" : "Respond"}</Button>
          <p className="text-[12px] text-stone">The requester sees your first name, last initial, headline and skills. Never your email or phone.</p>
        </form>
      )}
      <div className="flex flex-wrap gap-2 border-t border-ink/[0.08] pt-4">
        <Button
          size="sm"
          variant="secondary"
          aria-pressed={saved}
          onClick={async () => {
            try {
              await saveGig(gig.id, !saved);
              setSaved(!saved);
            } catch (failure) {
              setError(errorMessage(failure));
            }
          }}
        >
          {saved ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />} {saved ? "Saved" : "Save"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setReporting(true)} disabled={reported}>
          <Flag aria-hidden /> {reported ? "Reported, thank you" : "Report"}
        </Button>
      </div>
      <Modal open={reporting} onClose={() => setReporting(false)} title="Report this request" description="Hirvello's moderators look at every report. Three reports hold a request until they do.">
        <form onSubmit={(event) => void report(event)} className="flex flex-col gap-3">
          <Field label="What's wrong?" htmlFor={`${id}-reason`}>
            <Select id={`${id}-reason`} value={reason} onChange={(event) => setReason(event.target.value)}>
              <option value="spam">Spam</option>
              <option value="scam">Looks like a scam</option>
              <option value="inappropriate">Inappropriate</option>
              <option value="unsafe">Unsafe</option>
              <option value="other">Something else</option>
            </Select>
          </Field>
          <Field label="Details (optional)" htmlFor={`${id}-details`}>
            <Textarea id={`${id}-details`} rows={3} maxLength={1000} value={details} onChange={(event) => setDetails(event.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReporting(false)}>Cancel</Button>
            <Button type="submit">Send report</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
