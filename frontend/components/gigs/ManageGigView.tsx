"use client";

import { BadgeCheck, ExternalLink, Pencil, Star, UserCheck, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { GigThreadView } from "@/components/gigs/GigThreadView";
import { GIG_STATUS } from "@/components/gigs/MyGigsView";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api";
import { closeGig, getGig, publishGig, responsesTo, setResponseStatus } from "@/services/gigs";
import { gigBudget, gigWhere, type GigResponse, type ResponseStatus } from "@/types/gigs";

const RESPONSE_STATUS: Record<ResponseStatus, string> = {
  submitted: "New",
  shortlisted: "Shortlisted",
  selected: "Chosen",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/** One of the person's own requests: publish or close it, review responses, talk to people, and choose someone. */
export function ManageGigView({ gigId }: { gigId: string }) {
  const toast = useToast();
  const fetchGig = useCallback(() => getGig(gigId, true), [gigId]);
  const fetchResponses = useCallback(() => responsesTo(gigId), [gigId]);
  const gig = useLiveQuery(fetchGig, { intervalMs: 60_000 });
  const responses = useLiveQuery(fetchResponses, { intervalMs: 20_000 });
  const [open, setOpen] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  async function act(action: () => Promise<unknown>, done: string) {
    try {
      await action();
      await Promise.all([gig.refresh(), responses.refresh()]);
      toast({ title: done, tone: "success" });
    } catch (error) {
      toast({ title: "That didn't work", description: errorMessage(error), tone: "error" });
    }
  }

  if (!gig.data) return gig.error ? <PanelError message={gig.error} onRetry={() => void gig.refresh()} /> : <PanelLoading label="Loading your request" />;
  const request = gig.data;
  const status = GIG_STATUS[request.status];
  return (
    <>
      <CandidateHeader title={request.title} subtitle={[request.categoryLabel, gigWhere(request), gigBudget(request)].filter(Boolean).join(" · ")} />
      <Card className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${status.tone}`}>{status.label}</span>
          {request.moderationNote && <p className="mt-2 text-[13px] text-charcoal">{request.moderationNote}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {request.status === "published" && <Link href={`/gigs/${request.id}`} className={buttonStyles({ variant: "ghost", size: "sm" })}><ExternalLink aria-hidden /> View listing</Link>}
          {(request.status === "draft" || request.status === "published") && (
            <Link href={`/candidate/gigs/${request.id}/edit`} className={buttonStyles({ variant: "secondary", size: "sm" })}><Pencil aria-hidden /> Edit</Link>
          )}
          {request.status === "draft" && <Button size="sm" onClick={() => void act(() => publishGig(request.id), "Request published")}>Publish</Button>}
          {(request.status === "published" || request.status === "under_review") && (
            <Button size="sm" variant="secondary" onClick={() => setClosing(true)}><X aria-hidden /> Close request</Button>
          )}
        </div>
      </Card>

      <h2 className="mb-3 text-[1rem] font-semibold text-ink">Responses</h2>
      {!responses.data && (responses.error ? <PanelError message={responses.error} onRetry={() => void responses.refresh()} /> : <PanelLoading label="Loading responses" />)}
      {responses.data?.length === 0 && <EmptyState title="No responses yet" description={request.status === "draft" ? "Publish the request so people can respond." : "When people respond, they appear here."} />}
      <ul className="flex flex-col gap-3">
        {responses.data?.map((response) => (
          <ResponseCard
            key={response.id}
            response={response}
            open={open === response.id}
            onToggle={() => setOpen(open === response.id ? null : response.id)}
            onStatus={(next) => void act(() => setResponseStatus(response.id, next), next === "selected" ? "Chosen. Agree the details in your messages." : "Updated")}
            onChanged={() => void responses.refresh()}
          />
        ))}
      </ul>
      <Modal open={closing} onClose={() => setClosing(false)} title="Close this request?" description="It leaves the board. Your conversations stay, and you can still talk to the person you chose.">
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setClosing(false)}>Keep it open</Button>
          <Button variant="secondary" onClick={() => void act(() => closeGig(request.id, "no_longer_needed"), "Request closed").then(() => setClosing(false))}>No longer needed</Button>
          <Button onClick={() => void act(() => closeGig(request.id, "filled"), "Request closed").then(() => setClosing(false))}>I found someone</Button>
        </div>
      </Modal>
    </>
  );
}

function ResponseCard({ response, open, onToggle, onStatus, onChanged }: {
  response: GigResponse;
  open: boolean;
  onToggle: () => void;
  onStatus: (status: "shortlisted" | "selected" | "declined") => void;
  onChanged: () => void;
}) {
  const person = response.responder;
  const closed = response.status === "withdrawn" || response.status === "declined";
  return (
    <li className={cn("rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]", response.status === "selected" && "ring-success/40")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[0.9375rem] font-semibold text-ink">
            {person?.displayName}
            {person?.emailVerified && <BadgeCheck aria-label="Email verified" className="size-4 text-brand-ink" />}
            {response.unread > 0 && <span className="rounded-full bg-highlight px-2 text-[11px] font-semibold text-on-highlight">{response.unread} new</span>}
          </p>
          {person?.headline && <p className="text-[13px] text-charcoal">{person.headline}</p>}
          <p className="text-[12px] text-stone">{RESPONSE_STATUS[response.status]} · {formatRelativeTime(response.createdAt)}{response.blocked && " · blocked"}</p>
        </div>
        {!closed && (
          <div className="flex flex-wrap gap-1">
            {response.status !== "shortlisted" && response.status !== "selected" && <Button size="sm" variant="ghost" onClick={() => onStatus("shortlisted")}><Star aria-hidden /> Shortlist</Button>}
            {response.status !== "selected" && <Button size="sm" variant="secondary" onClick={() => onStatus("selected")}><UserCheck aria-hidden /> Choose</Button>}
            {response.status !== "selected" && <Button size="sm" variant="ghost" onClick={() => onStatus("declined")}>Decline</Button>}
          </div>
        )}
      </div>
      <p className="mt-2 text-[13.5px] whitespace-pre-line text-charcoal">{response.message}</p>
      {(response.proposedRate || response.availability) && (
        <p className="mt-1.5 text-[12.5px] text-stone">{[response.proposedRate && `Rate: ${response.proposedRate}`, response.availability && `Available: ${response.availability}`].filter(Boolean).join(" · ")}</p>
      )}
      {person && person.skills.length > 0 && <p className="mt-1.5 text-[12.5px] text-stone">Skills: {person.skills.join(", ")}</p>}
      <Button size="sm" variant="ghost" className="mt-2" onClick={onToggle} aria-expanded={open}>{open ? "Hide conversation" : "Open conversation"}</Button>
      {open && <div className="mt-3"><GigThreadView responseId={response.id} onChanged={onChanged} /></div>}
    </li>
  );
}
