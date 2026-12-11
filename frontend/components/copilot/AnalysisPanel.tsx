"use client";

import { Info, Quote } from "lucide-react";
import { useEffect } from "react";

import { Bullets, PanelError, PanelLoading, SectionTitle, StatusBadge } from "@/components/copilot/parts";
import { useRequest } from "@/hooks/useRequest";
import { quoteText } from "@/lib/evidence";
import { analyse } from "@/services/career";
import type { CriterionResult } from "@/types/career";
import type { JobOrigin } from "@/types/careers";

type Props = { jobId: string; origin: JobOrigin; resumeId: string };

/** Module A: each requirement with the résumé lines that show it. Facts about the text, never a verdict. */
export function AnalysisPanel({ jobId, origin, resumeId }: Props) {
  const request = useRequest(analyse);
  const { run } = request;
  useEffect(() => {
    void run({ jobId, origin, resumeId });
  }, [run, jobId, origin, resumeId]);

  if (request.loading && !request.data) return <PanelLoading label="Reading your résumé against this job" />;
  if (request.error) return <PanelError message={request.error} onRetry={() => void run({ jobId, origin, resumeId })} />;
  const analysis = request.data;
  if (!analysis) return null;

  const required = analysis.criteria.filter((item) => item.importance === "required");
  const preferred = analysis.criteria.filter((item) => item.importance === "preferred");

  return (
    <div className="flex flex-col gap-6" aria-busy={request.loading || undefined}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Fact label="Required, shown in your résumé" value={`${analysis.requiredShown} of ${analysis.requiredTotal}`} />
        <Fact label="Preferred, shown" value={analysis.preferredTotal ? `${analysis.preferredShown} of ${analysis.preferredTotal}` : "None listed"} />
        <Fact label="Work experience" value={analysis.experienceLabel} />
      </div>

      {analysis.criteria.length === 0 && (
        <p className="text-sm text-charcoal">This posting doesn&apos;t list requirements Hirvello can read, so there&apos;s nothing to compare yet.</p>
      )}
      {required.length > 0 && <CriteriaList title="What the job requires" items={required} />}
      {preferred.length > 0 && <CriteriaList title="What the job would like" items={preferred} />}

      {analysis.relevantExperience.length + analysis.projects.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionTitle>Your most relevant experience</SectionTitle>
          <ul className="flex flex-col gap-2">
            {[...analysis.relevantExperience, ...analysis.projects].map((item) => (
              <li key={item.heading} className="rounded-[12px] bg-overlay/70 px-3.5 py-2.5 ring-1 ring-ink/[0.06]">
                <p className="text-sm font-medium text-ink">{item.heading}</p>
                <p className="text-[12.5px] text-stone">
                  {[item.dates, `Shows: ${item.shows.join(", ")}`].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.improvements.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionTitle>Ways to make your résumé clearer for this job</SectionTitle>
          <Bullets items={analysis.improvements.map((item) => item.suggestion)} />
        </section>
      )}

      {analysis.clarifications.length > 0 && (
        <section className="flex flex-col gap-2">
          <SectionTitle>Questions an employer might ask</SectionTitle>
          <Bullets items={analysis.clarifications.map((item) => `${item.message} ${item.question}`)} />
        </section>
      )}

      <ul className="flex flex-col gap-1.5 border-t border-ink/[0.08] pt-4">
        {analysis.notes.map((note) => (
          <li key={note} className="flex items-start gap-1.5 text-[12.5px] text-stone">
            <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {note}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-overlay/70 px-4 py-3 ring-1 ring-ink/[0.06]">
      <p className="text-[12px] text-stone">{label}</p>
      <p className="mt-0.5 text-[1.0625rem] font-semibold text-ink">{value}</p>
    </div>
  );
}

function CriteriaList({ title, items }: { title: string; items: CriterionResult[] }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{title}</SectionTitle>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id} className="rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 text-sm font-medium text-ink">{item.label}</p>
              <StatusBadge status={item.status} />
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-charcoal">{item.explanation}</p>
            {item.evidence.length > 0 && (
              <ul className="mt-3 flex flex-col gap-2">
                {item.evidence.slice(0, 3).map((evidence) => (
                  <li key={`${evidence.quote}-${evidence.term}`} className="rounded-[10px] border-l-2 border-brand/40 bg-surface px-3 py-2">
                    <p className="flex items-start gap-1.5 text-[13px] text-ink">
                      <Quote aria-hidden className="mt-0.5 size-3.5 shrink-0 text-faint" />
                      <span>{quoteText(evidence.quote)}</span>
                    </p>
                    <p className="mt-1 text-[12px] text-stone">
                      {[
                        evidence.match === "related" ? `Related: ${evidence.term} (for ${evidence.relatedTo})` : evidence.contextLabel,
                        evidence.entry,
                        evidence.dates,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
