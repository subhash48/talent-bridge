"use client";

import { Star } from "lucide-react";
import { useEffect, useState } from "react";

import { SupportBadge } from "@/components/screening/EvidenceReview";
import { Modal } from "@/components/ui/Modal";
import { OWNERSHIP_SHORT } from "@/lib/evidence-review";
import { methodLabel } from "@/lib/intake";
import { errorMessage } from "@/services/api";
import { compareApplicants } from "@/services/evidence";
import type { CompareCell, Comparison } from "@/types/evidence";

type Props = {
  jobId: string;
  /** The applicants to read side by side, in the order they were chosen. */
  applicationIds: string[];
  onClose: () => void;
  /** Open one of them in the workspace. */
  onOpen: (applicationId: string) => void;
};

/**
 * Up to four applicants to one job, criterion by criterion, in the order the reviewer chose them. Nothing is
 * ranked, scored or totalled: each cell says what kind of support that applicant's own material gives, with the
 * words it rests on. On a phone each criterion is a short list; on a wider screen, a table.
 */
export function CompareView({ jobId, applicationIds, onClose, onOpen }: Props) {
  const [state, setState] = useState<{ data?: Comparison; error?: string }>({});
  const key = applicationIds.join(",");

  useEffect(() => {
    let live = true;
    void compareApplicants(jobId, key.split(",")).then(
      (data) => live && setState({ data }),
      (error: unknown) => live && setState({ error: errorMessage(error) }),
    );
    return () => {
      live = false;
    };
  }, [jobId, key]);

  const { data, error } = state;
  return (
    <Modal open onClose={onClose} title="Applicants side by side" description={data ? `${data.jobTitle}. In the order you chose them: nothing here is ranked or scored.` : undefined} className="max-w-5xl">
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      {!data && !error && <p role="status" className="text-[13px] text-stone">Loading…</p>}
      {data && (
        <>
          {/* Phones: one criterion at a time. */}
          <div className="flex flex-col gap-5 md:hidden">
            {data.criteria.map((criterion) => (
              <section key={criterion.criterionId} aria-label={criterion.label}>
                <h3 className="text-[13px] font-semibold text-ink">
                  {criterion.label} <span className="font-normal text-stone">({criterion.importance === "required" ? "required" : "preferred"})</span>
                </h3>
                <ul className="mt-2 flex flex-col gap-2.5">
                  {data.applicants.map((applicant) => (
                    <li key={applicant.applicationId} className="rounded-[12px] border border-border p-3">
                      <ApplicantName applicant={applicant} onOpen={onOpen} />
                      <Cell cell={applicant.cells[criterion.criterionId]} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {/* Wider screens: the table. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-separate border-spacing-0 text-left text-[13px]">
              <caption className="sr-only">Each criterion, and what kind of support each applicant&apos;s material gives it</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-48 border-b border-border py-2 pr-3 align-bottom text-[12px] font-medium text-stone">Criterion</th>
                  {data.applicants.map((applicant) => (
                    <th key={applicant.applicationId} scope="col" className="border-b border-border px-3 py-2 align-bottom font-normal">
                      <ApplicantName applicant={applicant} onOpen={onOpen} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.criteria.map((criterion) => (
                  <tr key={criterion.criterionId}>
                    <th scope="row" className="border-b border-border py-3 pr-3 align-top font-medium text-ink">
                      {criterion.label}
                      <span className="block text-[12px] font-normal text-stone">{criterion.importance === "required" ? "Required" : "Preferred"}</span>
                    </th>
                    {data.applicants.map((applicant) => (
                      <td key={applicant.applicationId} className="border-b border-border px-3 py-3 align-top">
                        <Cell cell={applicant.cells[criterion.criterionId]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-[12px] leading-relaxed text-stone">
            Everything quoted is the applicant&apos;s own account. &ldquo;No information&rdquo; means their material doesn&apos;t say, not that they can&apos;t.
            {data.blindReview && " Blind review is on, so names are withheld."}
          </p>
        </>
      )}
    </Modal>
  );
}

function ApplicantName({ applicant, onOpen }: { applicant: Comparison["applicants"][number]; onOpen: (applicationId: string) => void }) {
  return (
    <div className="min-w-0">
      <button type="button" onClick={() => onOpen(applicant.applicationId)} className="min-h-8 text-left text-[13px] font-semibold text-ink underline-offset-4 hover:underline">
        {applicant.name}
      </button>
      <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-stone">
        {methodLabel(applicant.method as "video" | "voice" | "text" | "resume")}
        {applicant.shortlisted && (
          <span className="inline-flex items-center gap-1 text-brand-ink">
            <Star aria-hidden className="size-3 fill-current" /> Shortlisted
          </span>
        )}
        {applicant.stale && <span>Read against an earlier version of the criteria</span>}
      </p>
    </div>
  );
}

function Cell({ cell }: { cell: CompareCell | undefined }) {
  if (!cell) return <p className="mt-1.5 text-[12.5px] text-stone">Not screened yet</p>;
  return (
    <div className="mt-1.5 flex flex-col gap-1.5 md:mt-0">
      <div><SupportBadge level={cell.supportLevel} label={cell.supportLabel} /></div>
      {cell.excerpt && <blockquote className="border-l-2 border-brand/30 pl-2.5 text-[12.5px] leading-relaxed text-charcoal">{cell.excerpt}</blockquote>}
      {cell.ownership && cell.excerpt && <p className="text-[12px] text-stone">{OWNERSHIP_SHORT[cell.ownership]}</p>}
      {cell.gaps.map((gap) => <p key={gap} className="text-[12px] text-charcoal"><span className="text-stone">Not stated: </span>{gap}</p>)}
    </div>
  );
}
