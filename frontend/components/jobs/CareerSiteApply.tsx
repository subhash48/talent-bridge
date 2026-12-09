import { ArrowUpRight, ShieldCheck } from "lucide-react";

import { ClosingDate } from "@/components/jobs/ClosingDate";
import { buttonStyles } from "@/components/ui/Button";
import { EXTERNAL_LINK_PROPS, externalHost, safeExternalUrl } from "@/lib/external-url";
import type { CareerJobDetail } from "@/types/careers";

const DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };

function day(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString("en-US", DATE);
}

/**
 * The apply box for a job collected from an employer's own careers site. Applying happens there, so the button leaves
 * Hirvello (and says where to). Below it, where the job came from and how fresh it is: the provider's own posting date
 * is kept apart from when Hirvello first saw it and last checked it was still listed. Nothing here is guessed: a date
 * the feed doesn't give says so.
 */
export function CareerSiteApply({ job }: { job: CareerJobDetail }) {
  const applyUrl = safeExternalUrl(job.applyUrl);
  const host = externalHost(job.applyUrl);
  const posting = safeExternalUrl(job.postingUrl);
  const facts: [string, string][] = [
    ["Source", job.sourceProvider ? `${job.company ?? "The employer"}'s ${job.sourceProvider} job board` : "The employer's careers site"],
    ["Posted", day(job.publishedAt) ? `${day(job.publishedAt)}, as the employer's site says` : "The employer's site doesn't say"],
    ["First seen on Hirvello", day(job.firstSeenAt) ?? "Unknown"],
    ["Last verified", day(job.lastVerifiedAt) ? `${day(job.lastVerifiedAt)}, still listed` : "Unknown"],
  ];
  return (
    <div>
      {applyUrl ? (
        <a href={applyUrl} {...EXTERNAL_LINK_PROPS} className={buttonStyles({ size: "lg", className: "w-full" })}>
          Apply on {job.company ? `${job.company}'s` : "the employer's"} site
          <ArrowUpRight aria-hidden />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : (
        <p className="text-sm text-charcoal">This job&apos;s application link isn&apos;t available right now.</p>
      )}
      {host && <p className="mt-3 text-[13px] text-stone">You&apos;ll apply on {host}. Hirvello doesn&apos;t see or track that application.</p>}
      {job.expiresAt && <ClosingDate at={job.expiresAt} className="mt-3 text-sm text-stone" />}
      <dl className="mt-5 space-y-3 border-t border-ink/[0.08] pt-5 text-[13px]">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="font-medium text-ink">{label}</dt>
            <dd className="mt-0.5 text-charcoal">{value}</dd>
          </div>
        ))}
      </dl>
      {posting && (
        <a href={posting} {...EXTERNAL_LINK_PROPS} className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-brand-ink">
          <ShieldCheck aria-hidden className="size-4" />
          See the original posting
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </div>
  );
}
