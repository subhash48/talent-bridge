"use client";

import { HandHelping, Plus } from "lucide-react";
import Link from "next/link";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { EmptyState } from "@/components/shared/EmptyState";
import { buttonStyles } from "@/components/ui/Button";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { formatRelativeTime } from "@/lib/format";
import { myGigs } from "@/services/gigs";
import { gigBudget, gigWhere, type GigStatus } from "@/types/gigs";

export const GIG_STATUS: Record<GigStatus, { label: string; tone: string }> = {
  draft: { label: "Draft", tone: "bg-ink/[0.06] text-charcoal" },
  published: { label: "Listed", tone: "bg-success/[0.1] text-success" },
  under_review: { label: "Being reviewed", tone: "bg-caution/[0.1] text-caution" },
  closed: { label: "Closed", tone: "bg-ink/[0.06] text-stone" },
  removed: { label: "Removed", tone: "bg-danger/[0.08] text-danger" },
};

/** The requests a person posted: drafts, listed, being reviewed and closed, with their responses. */
export function MyGigsView() {
  const query = useLiveQuery(myGigs, { intervalMs: 30_000 });
  return (
    <>
      <CandidateHeader title="My requests" subtitle="People you're hiring for tutoring, coaching, design and more." />
      <div className="mb-5 flex justify-end">
        <Link href="/candidate/gigs/new" className={buttonStyles()}><Plus aria-hidden /> Post a request</Link>
      </div>
      {!query.data && (query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading your requests" />)}
      {query.data?.length === 0 && (
        <EmptyState icon={HandHelping} title="No requests yet" description="Need a tutor, a coach or a designer? Post a request and people on Hirvello can respond." />
      )}
      <ul className="flex flex-col gap-3">
        {query.data?.map((gig) => (
          <li key={gig.id}>
            <Link href={`/candidate/gigs/${gig.id}`} className="flex flex-col gap-2 rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06] transition-colors hover:bg-overlay sm:flex-row sm:items-center sm:justify-between">
              <span className="min-w-0">
                <span className="block text-[0.9375rem] font-semibold text-ink">{gig.title}</span>
                <span className="block text-[12.5px] text-stone">
                  {[gig.categoryLabel, gigWhere(gig), gigBudget(gig), gig.publishedAt ? `Posted ${formatRelativeTime(gig.publishedAt)}` : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="flex items-center gap-3">
                <span className="text-[13px] text-charcoal">{gig.responseCount ?? 0} response{gig.responseCount === 1 ? "" : "s"}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${GIG_STATUS[gig.status].tone}`}>{GIG_STATUS[gig.status].label}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
