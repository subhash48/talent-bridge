"use client";

import { FolderPlus, Lightbulb } from "lucide-react";
import { useEffect, useState } from "react";

import { Bullets, GeneratorNote, PanelError, PanelLoading, SectionTitle } from "@/components/copilot/parts";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toaster";
import { useRequest } from "@/hooks/useRequest";
import { errorMessage } from "@/services/api";
import { projectIdeas, saveProject } from "@/services/career";
import type { ProjectPlan } from "@/types/career";
import type { JobOrigin } from "@/types/careers";

const DIFFICULTY = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" } as const;

/** Module E: project plans aimed at this job's requirements. Saving one tracks it; it never touches the résumé. */
export function ProjectsPanel({ jobId, origin, resumeId }: { jobId: string; origin: JobOrigin; resumeId: string }) {
  const request = useRequest(projectIdeas);
  const { run } = request;
  const toast = useToast();
  const [saved, setSaved] = useState<Set<string>>(new Set());
  useEffect(() => {
    void run({ jobId, origin, resumeId });
  }, [run, jobId, origin, resumeId]);

  async function keep(plan: ProjectPlan) {
    try {
      await saveProject(plan, { jobId, origin });
      setSaved((current) => new Set(current).add(plan.title));
      toast({ title: "Project saved", description: "Track your progress under Projects in your portal.", tone: "success" });
    } catch (error) {
      toast({ title: "Couldn't save the project", description: errorMessage(error), tone: "error" });
    }
  }

  if (request.loading && !request.data) return <PanelLoading label="Planning projects for this job" />;
  if (request.error) return <PanelError message={request.error} onRetry={() => void run({ jobId, origin, resumeId })} />;
  const ideas = request.data;
  if (!ideas) return null;
  if (ideas.projects.length === 0) return <EmptyState icon={Lightbulb} title="No project ideas for this job" description={ideas.note} />;

  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-[12px] bg-accent-soft/70 px-4 py-3 text-[13px] text-ink ring-1 ring-brand-ink/10">{ideas.note}</p>
      <GeneratorNote generator={ideas.generator} />
      <ul className="flex flex-col gap-4">
        {ideas.projects.map((plan) => (
          <li key={plan.title} className="rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[0.9375rem] font-semibold text-ink">{plan.title}</h3>
                <p className="mt-0.5 text-[12.5px] text-stone">
                  {DIFFICULTY[plan.difficulty]} · {plan.effort} · {plan.stack.join(", ")}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void keep(plan)} disabled={saved.has(plan.title)}>
                <FolderPlus aria-hidden />
                {saved.has(plan.title) ? "Saved" : "Save project"}
              </Button>
            </div>
            <p className="mt-2 text-[13px] text-charcoal">{plan.objective}</p>
            <p className="mt-2 text-[12.5px] text-stone">Addresses: {plan.requirements.join("; ")}</p>
            <details className="mt-3">
              <summary className="cursor-pointer text-[13px] font-medium text-brand-ink">See the plan</summary>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div>
                  <SectionTitle className="text-[13px]">Steps</SectionTitle>
                  <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5 text-[13px] text-charcoal">
                    {plan.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
                <div className="flex flex-col gap-3">
                  <div>
                    <SectionTitle className="text-[13px]">Deliverables</SectionTitle>
                    <Bullets items={plan.deliverables} className="mt-1 text-[13px]" />
                  </div>
                  <div>
                    <SectionTitle className="text-[13px]">Testing</SectionTitle>
                    <Bullets items={plan.testing} className="mt-1 text-[13px]" />
                  </div>
                  <div>
                    <SectionTitle className="text-[13px]">On GitHub</SectionTitle>
                    <Bullets items={plan.github} className="mt-1 text-[13px]" />
                  </div>
                  <div>
                    <SectionTitle className="text-[13px]">In interviews</SectionTitle>
                    <Bullets items={plan.interview} className="mt-1 text-[13px]" />
                  </div>
                </div>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
