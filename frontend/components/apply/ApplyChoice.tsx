"use client";

import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { useState } from "react";

import { GuidedApply } from "@/components/apply/GuidedApply";
import { MethodChoice } from "@/components/apply/MethodChoice";
import { CandidateApplyForm, type Applicant } from "@/components/jobs/CandidateApplyForm";
import { buttonStyles } from "@/components/ui/Button";
import type { CareerJobDetail } from "@/types/careers";
import type { Draft, IntakeState } from "@/types/intake";

type Props = {
  job: CareerJobDetail;
  candidate: Applicant;
  /** Whether this job takes applications made by describing your experience. Null: it doesn't, or the answer couldn't be read. */
  intake: IntakeState | null;
};

/**
 * How a signed-in candidate applies. A job that takes guided applications offers a short video, a voice recording
 * or a written answer, beside the résumé form; every other job shows the résumé form exactly as before.
 */
export function ApplyChoice({ job, candidate, intake }: Props) {
  const [draft, setDraft] = useState<Draft | null>(intake?.draft?.status === "open" ? intake.draft : null);
  const [way, setWay] = useState<"choose" | "guided" | "resume">(draft ? "guided" : "choose");

  // A job that doesn't take applications this way opens the résumé form exactly as before.
  if (!intake || !intake.offered) return <CandidateApplyForm job={job} candidate={candidate} />;

  if (intake.applied && intake.applicationId) {
    return (
      <div className="sky-card rounded-[20px] p-6 sm:p-8">
        <CheckCircle2 aria-hidden className="size-8 text-brand-ink" />
        <h2 className="mt-4 text-2xl font-semibold text-ink">{intake.withdrawn ? "You withdrew your application" : "You've applied for this job"}</h2>
        <p className="mt-3 text-charcoal">
          {intake.withdrawn
            ? `You applied for ${job.title} at ${job.company} and then withdrew. It stays in your candidate portal, and it can't be sent again.`
            : `Your application for ${job.title} at ${job.company} is in your candidate portal.`}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={`/candidate/application/${intake.applicationId}`} className={buttonStyles({ size: "lg" })}>View your application</Link>
          <Link href="/jobs" className={buttonStyles({ variant: "secondary", size: "lg" })}>Browse more jobs</Link>
        </div>
      </div>
    );
  }

  if (way === "resume") {
    return (
      <>
        <p className="mb-4 text-sm text-charcoal">
          Applying with your résumé.{" "}
          <button type="button" onClick={() => setWay(draft ? "guided" : "choose")} className="font-medium text-brand-ink underline-offset-4 hover:underline">
            {draft ? "Go back to the application you started" : "Choose another way to apply"}
          </button>
        </p>
        <CandidateApplyForm job={job} candidate={candidate} />
      </>
    );
  }

  if (way === "guided" && draft) {
    return <GuidedApply intake={intake} draft={draft} applicant={candidate} workDays={job.workDays} onResume={() => setWay("resume")} />;
  }

  return <MethodChoice intake={intake} draft={null} onDraft={(next) => { setDraft(next); setWay("guided"); }} onResume={() => setWay("resume")} />;
}
