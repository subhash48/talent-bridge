"use client";

import { ArrowLeft, ArrowRight, BriefcaseBusiness, Mail } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect } from "react";

import { ActivityList } from "@/components/candidate/ActivityList";
import { ApplicationMaterial } from "@/components/candidate/ApplicationMaterial";
import { ApplicationJourney } from "@/components/candidate/ApplicationJourney";
import { useCandidatePortal } from "@/components/candidate/CandidatePortalProvider";
import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { LoadError } from "@/components/candidate/LoadError";
import { Avatar } from "@/components/shared/Avatar";
import { EmptyState } from "@/components/shared/EmptyState";
import { RelativeTime } from "@/components/shared/RelativeTime";
import { PortalStatusBadge } from "@/components/candidate/PortalStatusBadge";
import { SubmissionCard } from "@/components/candidate/SubmissionCard";
import { buttonStyles } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { firstName, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getCandidateApplication } from "@/services/portal";
import type { CandidateApplicationDetail } from "@/types/portal";

type ApplicationViewProps = { applicationId: string; initialDetail?: CandidateApplicationDetail };

/** One of the candidate's applications. Opening it makes it the one the whole portal shows. */
export function ApplicationView({ applicationId, initialDetail }: ApplicationViewProps) {
  const { selectApplication } = useCandidatePortal();
  const load = useCallback(() => getCandidateApplication(applicationId), [applicationId]);
  const { data, error, refresh } = useLiveQuery(load, { initialData: initialDetail });

  useEffect(() => selectApplication(applicationId), [applicationId, selectApplication]);

  if (!data) {
    return (
      <>
        <CandidateHeader title="My Application" />
        {error ? <LoadError title="Your application couldn't load" message={error} onRetry={() => void refresh()} /> : <ApplicationSkeleton />}
      </>
    );
  }

  const { application, job, recruiter, timeline } = data;
  const active = application.status === "active";
  const details = [
    { label: "Company", value: job.company },
    { label: "Team", value: job.department },
    { label: "Location", value: job.location },
    { label: "Employment type", value: job.employmentType },
    { label: "Hiring manager", value: job.hiringManager },
  ].filter((item): item is { label: string; value: string } => Boolean(item.value));

  return (
    <>
      <CandidateHeader
        title="My Application"
        subtitle={`${job.title} at ${job.company}`}
        actions={
          <Link href="/candidate/applications" className={buttonStyles({ variant: "ghost", size: "sm" })}>
            <ArrowLeft /> All applications
          </Link>
        }
      />
      <div className="flex flex-col gap-4">
        <Card className="p-5 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold tracking-tight text-ink">Hiring progress</h2>
            <PortalStatusBadge stage={application.stage} status={application.status} label={application.stageLabel} />
          </div>
          <ApplicationJourney application={application} showDates className="mt-6" />
          <div
            className={cn(
              "mt-6 rounded-[10px] border p-3.5",
              active ? "border-border-strong bg-ink/[0.05]" : "border-border bg-ink/[0.03]",
            )}
          >
            <p className="text-xs font-medium text-stone">{active ? "Next step" : "Status"}</p>
            <p className="mt-1 text-sm text-ink">{application.nextStep}</p>
          </div>
        </Card>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_304px]">
          <div className="flex flex-col gap-4">
            {(job.summary || job.requirements.length > 0) && (
            <Card className="p-5 sm:p-5">
              <h2 className="text-base font-semibold tracking-tight text-ink">About the role</h2>
              {job.summary && <p className="mt-3 text-sm leading-relaxed text-charcoal">{job.summary}</p>}
              {job.requirements.length > 0 && (
                <>
                  <h3 className="mt-4 text-xs font-medium text-stone">What the team is looking for</h3>
                  <ul className="mt-2 flex flex-wrap gap-2" aria-label="Skills in the job posting">
                    {job.requirements.map((skill) => (
                      <li key={skill} className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-xs text-charcoal ring-1 ring-ink/10">
                        {skill}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>
            )}

            {/* What they sent, and what is theirs to decide: sharing a recording, deleting it, withdrawing. A request
                from the hiring team waits here, so it comes before the timeline. */}
            <SubmissionCard applicationId={application.id} onChanged={() => void refresh()} />
            <ApplicationMaterial applicationId={application.id} />

            <Card className="p-5 sm:p-5">
              <h2 className="mb-4 text-base font-semibold tracking-tight text-ink">Timeline</h2>
              {timeline.length > 0 ? (
                <ActivityList items={timeline} />
              ) : (
                <p className="text-sm text-stone">Updates to your application will appear here.</p>
              )}
            </Card>
          </div>

          <div className="flex flex-col gap-4">
            <Card className="p-5 sm:p-5">
              <h2 className="text-base font-semibold tracking-tight text-ink">Details</h2>
              <dl className="mt-3 flex flex-col gap-3 text-sm">
                {details.map((item) => (
                  <div key={item.label} className="flex justify-between gap-4">
                    <dt className="text-stone">{item.label}</dt>
                    <dd className="text-right text-charcoal">{item.value}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-4">
                  <dt className="text-stone">Applied</dt>
                  <dd className="text-right text-charcoal" suppressHydrationWarning>
                    {formatDate(application.appliedAt)}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-stone">Last updated</dt>
                  <dd className="text-right text-charcoal">
                    <RelativeTime iso={application.updatedAt} />
                  </dd>
                </div>
              </dl>
            </Card>

            {recruiter && (
              <Card className="p-5 sm:p-5">
                <h2 className="text-base font-semibold tracking-tight text-ink">Your recruiter</h2>
                <div className="mt-3 flex items-center gap-3">
                  <Avatar name={recruiter.name} size={36} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{recruiter.name}</p>
                    <p className="truncate text-[13px] text-stone">
                      {recruiter.title} · {job.company}
                    </p>
                  </div>
                </div>
                <a href={`mailto:${recruiter.email}`} className="mt-3 inline-flex items-center gap-2 text-sm text-brand-ink hover:text-ink">
                  <Mail aria-hidden className="size-4 text-stone" /> {recruiter.email}
                </a>
                <Link href="/candidate/messages" className={buttonStyles({ variant: "secondary", size: "sm", className: "mt-3 w-full" })}>
                  {application.messagingEnabled ? `Message ${firstName(recruiter.name)}` : "Open messages"} <ArrowRight />
                </Link>
              </Card>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

export function NoApplication() {
  return (
    <>
      <CandidateHeader title="My Application" />
      <EmptyState
        icon={BriefcaseBusiness}
        title="No application yet"
        description="When you apply for a role, its progress, interviews and messages appear here."
      />
    </>
  );
}

function ApplicationSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading your application">
      <Skeleton className="h-[15rem] rounded-[14px]" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_304px]">
        <Skeleton className="h-[23.75rem] rounded-[14px]" />
        <Skeleton className="h-[18rem] rounded-[14px]" />
      </div>
    </div>
  );
}
