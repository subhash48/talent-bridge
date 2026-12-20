import { ArrowRight, BriefcaseBusiness } from "lucide-react";
import Link from "next/link";

import { ApplicationJourney } from "@/components/candidate/ApplicationJourney";
import { PortalStatusBadge } from "@/components/candidate/PortalStatusBadge";
import { RelativeTime } from "@/components/shared/RelativeTime";
import { buttonStyles } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { formatDate } from "@/lib/format";
import type { CandidateApplication, PortalJob } from "@/types/portal";

type CurrentApplicationCardProps = {
  application: CandidateApplication;
  job: PortalJob;
  /** How many other applications the candidate has; they're on the Applications page. */
  otherApplications: number;
};

/** The application the portal is showing: the role, its employer, where and how it's worked, its stage and its journey. */
export function CurrentApplicationCard({ application, job, otherApplications }: CurrentApplicationCardProps) {
  const meta = [job.company, job.location, job.employmentType].filter(Boolean).join(" · ");

  return (
    <Card className="rounded-[24px] p-5 sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-medium text-stone">
            <BriefcaseBusiness aria-hidden className="size-4" /> Current application
          </p>
          <h2 className="mt-3 text-[1.5rem] leading-tight font-medium tracking-[-0.03em] text-ink sm:text-[1.875rem]">{job.title}</h2>
          {meta && <p className="mt-1.5 text-[0.9375rem] text-stone">{meta}</p>}
        </div>
        <div className="flex items-center gap-2 sm:flex-col sm:items-end">
          <span className="text-xs text-faint sm:order-2">{application.status === "active" ? "Current stage" : "Status"}</span>
          <PortalStatusBadge stage={application.stage} status={application.status} label={application.stageLabel} />
        </div>
      </div>

      <ApplicationJourney application={application} className="mt-7 border-t border-border/70 pt-7" />

      <div className="mt-7 flex flex-col gap-3 border-t border-border/70 pt-5 md:flex-row md:items-center md:justify-between">
        <p className="text-xs text-faint">
          <span suppressHydrationWarning>Applied {formatDate(application.appliedAt)}</span> · Last updated{" "}
          <RelativeTime iso={application.updatedAt} />
        </p>
        <div className="flex flex-wrap gap-2">
          {otherApplications > 0 && (
            <Link href="/candidate/applications" className={buttonStyles({ variant: "ghost", size: "sm" })}>
              All applications
            </Link>
          )}
          <Link href={`/candidate/application/${application.id}`} className={buttonStyles({ variant: "secondary", size: "sm" })}>
            View application <ArrowRight />
          </Link>
        </div>
      </div>
    </Card>
  );
}
