import { BriefcaseBusiness, Globe, Store, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { JobSource } from "@/types/careers";

// Who posted a job, fixed when it was posted from the employer's workspace. It only says who posted it, never
// that anyone checked them. Both tints keep their text above 4.5:1.
const SOURCES: Record<JobSource, { label: string; icon: LucideIcon; tone: string }> = {
  recruiter: { label: "Posted by Recruiter", icon: BriefcaseBusiness, tone: "bg-accent-soft text-brand-ink ring-brand-ink/15" },
  small_business: { label: "Posted by Small Business", icon: Store, tone: "bg-[#ecebff] text-[#4338ca] ring-[#4338ca]/15 dark:bg-[#4338ca]/20 dark:text-[#b4b0ff] dark:ring-[#b4b0ff]/20" },
};

/**
 * A job collected from the employer's own careers site: it says where it came from ("From Acme's careers site"),
 * never that Hirvello vouches for the employer. The provider is named on the job's page.
 */
export function CareerSiteBadge({ company, className }: { company: string | null; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-[#e7f5ef] px-2.5 text-[12.5px] font-medium whitespace-nowrap text-[#17664f] ring-1 ring-[#17664f]/15 ring-inset dark:bg-success/15 dark:text-success dark:ring-success/20",
        className,
      )}
    >
      <Globe aria-hidden className="size-3.5 shrink-0" />
      {company ? `From ${company}'s careers site` : "From the employer's careers site"}
    </span>
  );
}

export function SourceBadge({ source, className }: { source: JobSource | null; className?: string }) {
  if (!source) return null;
  const { label, icon: Icon, tone } = SOURCES[source];
  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium whitespace-nowrap ring-1 ring-inset",
        tone,
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {label}
    </span>
  );
}
