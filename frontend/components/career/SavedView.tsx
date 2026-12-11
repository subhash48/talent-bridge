"use client";

import { Bell, BellOff, Bookmark, BookmarkX, Clock, Eye, HandHelping, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { CompanyLogo } from "@/components/jobs/CompanyLogo";
import { postedLabel } from "@/components/jobs/board";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Tabs, TabsContent, TabsList } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { formatRelativeTime } from "@/lib/format";
import { errorMessage } from "@/services/api";
import { saveGig, savedGigs } from "@/services/gigs";
import { deleteAlert, listAlerts, listSavedJobs, markAlertSeen, recentlyViewed, unsaveJob, updateAlert } from "@/services/career";
import type { AlertQuery, JobAlert } from "@/types/career";
import type { CareerJob } from "@/types/careers";
import { gigBudget, gigWhere } from "@/types/gigs";

const TABS = [
  { value: "saved", label: "Saved jobs" },
  { value: "gigs", label: "Saved gigs" },
  { value: "viewed", label: "Recently viewed" },
  { value: "alerts", label: "Job alerts" },
];

/** Saved jobs and gigs, recently viewed jobs and job alerts: the candidate's own, never shared with an employer. */
export function SavedView() {
  const wanted = useSearchParams().get("tab");
  const [tab, setTab] = useState(TABS.some((item) => item.value === wanted) ? (wanted as string) : "saved");
  return (
    <>
      <CandidateHeader title="Saved & alerts" subtitle="Jobs and gigs you saved, jobs you looked at, and searches that tell you about new jobs." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={TABS} value={tab} label="Saved jobs and alerts" />
        <TabsContent value="saved" className="pt-5"><SavedJobs /></TabsContent>
        <TabsContent value="gigs" className="pt-5"><SavedGigs /></TabsContent>
        <TabsContent value="viewed" className="pt-5"><Viewed /></TabsContent>
        <TabsContent value="alerts" className="pt-5"><Alerts /></TabsContent>
      </Tabs>
    </>
  );
}

function JobRow({ job, action }: { job: CareerJob; action?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-3 rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06] sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <CompanyLogo name={job.company ?? "Employer"} logoUrl={job.companyLogoUrl} size={36} />
        <div className="min-w-0">
          <Link href={`/jobs/${job.id}`} className="block truncate text-sm font-semibold text-ink hover:text-brand-ink">
            {job.title}
          </Link>
          <p className="truncate text-[12.5px] text-stone">
            {[job.company, job.location, job.workArrangement, postedLabel(job.publishedAt)].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      {action}
    </li>
  );
}

function SavedJobs() {
  const toast = useToast();
  const query = useLiveQuery(listSavedJobs, { intervalMs: 5 * 60_000 });
  async function unsave(jobId: string, origin: "hirvello" | "career_site") {
    try {
      await unsaveJob({ jobId, origin });
      await query.refresh();
    } catch (error) {
      toast({ title: "Couldn't remove it", description: errorMessage(error), tone: "error" });
    }
  }
  if (!query.data) return query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading saved jobs" />;
  if (query.data.length === 0) {
    return (
      <EmptyState
        icon={Bookmark}
        title="No saved jobs yet"
        description="Save a job from its page to come back to it."
        action={<Link href="/jobs" className={buttonStyles()}>Find jobs</Link>}
      />
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {query.data.map((item) =>
        item.job ? (
          <JobRow
            key={item.jobId}
            job={item.job}
            action={
              <Button size="sm" variant="ghost" onClick={() => void unsave(item.jobId, item.origin)} aria-label={`Remove ${item.job.title} from saved jobs`}>
                <BookmarkX aria-hidden /> Remove
              </Button>
            }
          />
        ) : (
          <li key={item.jobId} className="flex items-center justify-between gap-3 rounded-[14px] bg-overlay/50 px-4 py-3 text-[13px] text-stone ring-1 ring-ink/[0.05]">
            <span>A job you saved {formatRelativeTime(item.savedAt)} is no longer listed.</span>
            <Button size="sm" variant="ghost" onClick={() => void unsave(item.jobId, item.origin)}>
              <BookmarkX aria-hidden /> Remove
            </Button>
          </li>
        ),
      )}
    </ul>
  );
}

function SavedGigs() {
  const toast = useToast();
  const query = useLiveQuery(savedGigs, { intervalMs: 5 * 60_000 });
  async function unsave(gigId: string) {
    try {
      await saveGig(gigId, false);
      await query.refresh();
    } catch (error) {
      toast({ title: "Couldn't remove it", description: errorMessage(error), tone: "error" });
    }
  }
  if (!query.data) return query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading saved gigs" />;
  if (query.data.length === 0) {
    return (
      <EmptyState
        icon={HandHelping}
        title="No saved gigs yet"
        description="Save a request from its page to come back to it."
        action={<Link href="/gigs" className={buttonStyles()}>Find gigs</Link>}
      />
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {query.data.map((gig) => (
        <li key={gig.id} className="flex flex-col gap-3 rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06] sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <Link href={`/gigs/${gig.id}`} className="block truncate text-sm font-semibold text-ink hover:text-brand-ink">{gig.title}</Link>
            <p className="truncate text-[12.5px] text-stone">
              {[gig.owner.displayName, gigWhere(gig), gigBudget(gig)].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => void unsave(gig.id)} aria-label={`Remove ${gig.title} from saved gigs`}>
            <BookmarkX aria-hidden /> Remove
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Viewed() {
  const query = useLiveQuery(recentlyViewed, { intervalMs: 5 * 60_000 });
  if (!query.data) return query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading recently viewed jobs" />;
  if (query.data.length === 0) return <EmptyState icon={Eye} title="Nothing viewed yet" description="Jobs you open while signed in appear here." />;
  return (
    <ul className="flex flex-col gap-2">
      {query.data.map((job) => (
        <JobRow key={job.id} job={job} />
      ))}
    </ul>
  );
}

/** "Designer · Remote · $100k+", from an alert's saved filters. */
export function alertSummary(query: AlertQuery): string {
  const parts = [
    query.q && `"${query.q}"`,
    query.location,
    ...(query.arrangement ?? []).map((value) => ({ remote: "Remote", hybrid: "Hybrid", onsite: "On-site" })[value] ?? value),
    ...(query.type ?? []).map((value) => value.replace("_", "-")),
    query.salary && (query.salary === "listed" ? "Salary listed" : `$${Math.round(Number(query.salary) / 1000)}k+ USD/year`),
    query.source && { recruiter: "Recruiter jobs", small_business: "Small business jobs", career_sites: "From career sites" }[query.source],
  ];
  return parts.filter(Boolean).join(" · ") || "All jobs";
}

function boardLink(query: AlertQuery): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.location) params.set("location", query.location);
  for (const value of query.arrangement ?? []) params.append("arrangement", value);
  for (const value of query.type ?? []) params.append("type", value);
  if (query.source) params.set("source", query.source);
  const search = params.toString();
  return search ? `/jobs?${search}` : "/jobs";
}

function Alerts() {
  const toast = useToast();
  const fetchAlerts = useCallback(() => listAlerts(), []);
  const query = useLiveQuery(fetchAlerts, { intervalMs: 5 * 60_000 });
  async function change(action: () => Promise<unknown>, failure: string) {
    try {
      await action();
      await query.refresh();
    } catch (error) {
      toast({ title: failure, description: errorMessage(error), tone: "error" });
    }
  }
  if (!query.data) return query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading job alerts" />;
  if (query.data.length === 0) {
    return (
      <EmptyState
        icon={Bell}
        title="No job alerts yet"
        description="Search the job board, then choose Save this search. New matches show here and under the bell."
        action={<Link href="/jobs" className={buttonStyles()}><Search aria-hidden /> Search jobs</Link>}
      />
    );
  }
  return (
    <>
      <p className="mb-3 text-[13px] text-stone">New matches show here and under the bell. Hirvello doesn&apos;t email alerts yet.</p>
      <ul className="flex flex-col gap-3">
        {query.data.map((alert: JobAlert) => (
          <li key={alert.id} className="rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">{alert.name}</p>
                <p className="text-[12.5px] text-stone">{alertSummary(alert.query)}</p>
              </div>
              <span className={alert.newMatches ? "rounded-full bg-highlight px-2.5 py-0.5 text-[12px] font-semibold text-on-highlight" : "text-[12px] text-stone"}>
                {alert.active ? (alert.newMatches ? `${alert.newMatches} new` : "No new jobs") : "Paused"}
              </span>
            </div>
            {alert.latest.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1">
                {alert.latest.map((job) => (
                  <li key={job.id} className="flex items-center gap-2 text-[13px]">
                    <Clock aria-hidden className="size-3.5 text-stone" />
                    <Link href={`/jobs/${job.id}`} className="font-medium text-brand-ink hover:underline">{job.title}</Link>
                    <span className="text-stone">{job.company}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap gap-1">
              <Link href={boardLink(alert.query)} className={buttonStyles({ size: "sm", variant: "ghost" })}><Search aria-hidden /> Open search</Link>
              {alert.newMatches > 0 && (
                <Button size="sm" variant="ghost" onClick={() => void change(() => markAlertSeen(alert.id), "Couldn't update the alert")}>Mark as seen</Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => void change(() => updateAlert(alert.id, { active: !alert.active }), "Couldn't update the alert")}>
                {alert.active ? <BellOff aria-hidden /> : <Bell aria-hidden />}
                {alert.active ? "Pause" : "Resume"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void change(() => deleteAlert(alert.id), "Couldn't delete the alert")} aria-label={`Delete alert ${alert.name}`}>
                <Trash2 aria-hidden /> Delete
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
