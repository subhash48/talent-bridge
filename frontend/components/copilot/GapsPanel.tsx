"use client";

import { ArrowUpRight, BookOpen } from "lucide-react";
import { useEffect } from "react";

import { Bullets, GeneratorNote, PanelError, PanelLoading, SectionTitle, StatusBadge } from "@/components/copilot/parts";
import { EmptyState } from "@/components/shared/EmptyState";
import { useRequest } from "@/hooks/useRequest";
import { EXTERNAL_LINK_PROPS, safeExternalUrl } from "@/lib/external-url";
import { skillsGaps } from "@/services/career";
import type { GapItem } from "@/types/career";
import type { JobOrigin } from "@/types/careers";

const GAP_LABELS: Record<GapItem["gap"], string> = {
  documentation: "Your résumé could say more",
  transferable: "Related experience",
  not_shown: "Not in your résumé",
};

/** Module D: requirements the résumé doesn't fully show, and how to build or show each one. */
export function GapsPanel({ jobId, origin, resumeId }: { jobId: string; origin: JobOrigin; resumeId: string }) {
  const request = useRequest(skillsGaps);
  const { run } = request;
  useEffect(() => {
    void run({ jobId, origin, resumeId });
  }, [run, jobId, origin, resumeId]);

  if (request.loading && !request.data) return <PanelLoading label="Finding the skills to build" />;
  if (request.error) return <PanelError message={request.error} onRetry={() => void run({ jobId, origin, resumeId })} />;
  const gaps = request.data;
  if (!gaps) return null;
  if (gaps.items.length === 0) {
    return <EmptyState icon={BookOpen} title="No gaps to show" description="Your résumé shows every requirement this posting lists." />;
  }

  return (
    <div className="flex flex-col gap-4">
      <GeneratorNote generator={gaps.generator}>Learning links are official resources picked by Hirvello.</GeneratorNote>
      <ul className="flex flex-col gap-4">
        {gaps.items.map((item) => (
          <li key={item.criterion} className="rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">{item.criterion}</p>
                <p className="text-[12px] text-stone">
                  {item.importance === "required" ? "Required" : "Preferred"} · {GAP_LABELS[item.gap]}
                </p>
              </div>
              <StatusBadge status={item.status} />
            </div>
            <p className="mt-2 text-[13px] text-charcoal">{item.gapExplanation}</p>
            <dl className="mt-3 grid gap-3 text-[13px] sm:grid-cols-2">
              <div>
                <dt className="font-medium text-ink">What it means</dt>
                <dd className="mt-0.5 text-charcoal">{item.whatItMeans}</dd>
              </div>
              <div>
                <dt className="font-medium text-ink">Why this job needs it</dt>
                <dd className="mt-0.5 text-charcoal">{item.whyItMatters}</dd>
              </div>
            </dl>
            {item.relatedShown.length > 0 && (
              <p className="mt-3 text-[13px] text-charcoal">
                <span className="font-medium text-ink">You already show: </span>
                {item.relatedShown.join(", ")}
              </p>
            )}
            <SectionTitle className="mt-4 text-[13px]">Practise it</SectionTitle>
            <Bullets items={item.exercises} className="mt-1 text-[13px]" />
            <SectionTitle className="mt-4 text-[13px]">Show it</SectionTitle>
            <p className="mt-1 text-[13px] text-charcoal">{item.howToShow}</p>
            {item.resources.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {item.resources.map((resource) => {
                  const url = safeExternalUrl(resource.url);
                  return url ? (
                    <li key={url}>
                      <a
                        href={url}
                        {...EXTERNAL_LINK_PROPS}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-[12.5px] font-medium text-brand-ink ring-1 ring-brand-ink/15 hover:bg-accent-soft/70"
                      >
                        {resource.title}
                        <ArrowUpRight aria-hidden className="size-3.5" />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </li>
                  ) : null;
                })}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
