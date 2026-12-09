"use client";

import { Ban, HandHelping, Search } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { GigThreadView } from "@/components/gigs/GigThreadView";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button, buttonStyles } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { formatRelativeTime } from "@/lib/format";
import { errorMessage } from "@/services/api";
import { myBlocks, myResponses, unblock, withdrawResponse } from "@/services/gigs";

const STATUS = { submitted: "Sent", shortlisted: "Shortlisted", selected: "You were chosen", declined: "Not chosen", withdrawn: "Withdrawn" } as const;

/** Requests the person responded to, with the conversation for each, and the people they've blocked. */
export function MyResponsesView() {
  const toast = useToast();
  const params = useSearchParams();
  const responses = useLiveQuery(myResponses, { intervalMs: 20_000 });
  const blocked = useLiveQuery(myBlocks, { intervalMs: 5 * 60_000 });
  const [open, setOpen] = useState<string | null>(params.get("open"));

  async function act(action: () => Promise<unknown>) {
    try {
      await action();
      await Promise.all([responses.refresh(), blocked.refresh()]);
    } catch (error) {
      toast({ title: "That didn't work", description: errorMessage(error), tone: "error" });
    }
  }

  return (
    <>
      <CandidateHeader title="My responses" subtitle="Requests you offered to help with, and your conversations." />
      {!responses.data && (responses.error ? <PanelError message={responses.error} onRetry={() => void responses.refresh()} /> : <PanelLoading label="Loading your responses" />)}
      {responses.data?.length === 0 && (
        <EmptyState icon={HandHelping} title="No responses yet" description="Find a request you can help with." action={<Link href="/gigs" className={buttonStyles()}><Search aria-hidden /> Find gigs</Link>} />
      )}
      <ul className="flex flex-col gap-3">
        {responses.data?.map((response) => (
          <li key={response.id} className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <Link href={`/gigs/${response.gigId}`} className="text-[0.9375rem] font-semibold text-ink hover:text-brand-ink">{response.gigTitle}</Link>
                <p className="text-[12.5px] text-stone">
                  {response.requester?.displayName} · {STATUS[response.status]} · {formatRelativeTime(response.createdAt)}
                  {response.unread > 0 && <span className="ml-2 rounded-full bg-highlight px-2 text-[11px] font-semibold text-on-highlight">{response.unread} new</span>}
                </p>
              </div>
              {response.status !== "withdrawn" && response.status !== "selected" && (
                <Button size="sm" variant="ghost" onClick={() => void act(() => withdrawResponse(response.id))}>Withdraw</Button>
              )}
            </div>
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setOpen(open === response.id ? null : response.id)} aria-expanded={open === response.id}>
              {open === response.id ? "Hide conversation" : "Open conversation"}
            </Button>
            {open === response.id && <div className="mt-3"><GigThreadView responseId={response.id} onChanged={() => void act(async () => undefined)} /></div>}
          </li>
        ))}
      </ul>
      {blocked.data && blocked.data.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 flex items-center gap-2 text-[0.9375rem] font-semibold text-ink"><Ban aria-hidden className="size-4 text-stone" /> People you&apos;ve blocked</h2>
          <ul className="flex flex-col gap-2">
            {blocked.data.map((block) => (
              <li key={block.id} className="flex items-center justify-between rounded-[12px] bg-overlay/70 px-4 py-2.5 text-[13px] ring-1 ring-ink/[0.06]">
                {block.displayName}
                <Button size="sm" variant="ghost" onClick={() => void act(() => unblock(block.id))}>Unblock</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
