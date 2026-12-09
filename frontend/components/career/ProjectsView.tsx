"use client";

import { FolderKanban, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { errorMessage } from "@/services/api";
import { deleteProject, listProjects, updateProject } from "@/services/career";
import type { ProjectStatus, SavedProject } from "@/types/career";

const STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "saved", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Completed" },
];

/** Portfolio projects the candidate saved from the Career Copilot, with their own progress. */
export function ProjectsView() {
  const toast = useToast();
  const query = useLiveQuery(listProjects, { intervalMs: 5 * 60_000 });

  async function change(project: SavedProject, update: Parameters<typeof updateProject>[1]) {
    try {
      const next = await updateProject(project.id, update);
      query.setData((current) => current?.map((item) => (item.id === next.id ? next : item)));
    } catch (error) {
      toast({ title: "Couldn't update the project", description: errorMessage(error), tone: "error" });
    }
  }

  async function remove(project: SavedProject) {
    try {
      await deleteProject(project.id);
      query.setData((current) => current?.filter((item) => item.id !== project.id));
    } catch (error) {
      toast({ title: "Couldn't delete the project", description: errorMessage(error), tone: "error" });
    }
  }

  return (
    <>
      <CandidateHeader title="Projects" subtitle="Plans you saved from the Career Copilot. Add one to your résumé once you've built it." />
      {!query.data && (query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading your projects" />)}
      {query.data?.length === 0 && (
        <EmptyState
          icon={FolderKanban}
          title="No projects yet"
          description="Open a job, choose Portfolio projects in the Career Copilot, and save a plan."
          action={<Link href="/jobs" className={buttonStyles()}><Search aria-hidden /> Find a job</Link>}
        />
      )}
      <ul className="flex flex-col gap-4">
        {query.data?.map((project) => (
          <ProjectCard key={project.id} project={project} onChange={(update) => void change(project, update)} onRemove={() => void remove(project)} />
        ))}
      </ul>
    </>
  );
}

function ProjectCard({ project, onChange, onRemove }: { project: SavedProject; onChange: (update: Parameters<typeof updateProject>[1]) => void; onRemove: () => void }) {
  const id = useId();
  const done = new Set(project.stepsDone);
  const total = project.plan.steps.length;
  return (
    <li className="rounded-[16px] bg-overlay/70 p-5 ring-1 ring-ink/[0.06]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1rem] font-semibold text-ink">{project.title}</h2>
          <p className="text-[12.5px] text-stone">{project.plan.stack.join(", ")} · {project.plan.effort}</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor={`${id}-status`} className="sr-only">Status of {project.title}</label>
          <Select id={`${id}-status`} value={project.status} onChange={(event) => onChange({ status: event.target.value as ProjectStatus })} className="h-9 w-auto">
            {STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
          </Select>
          <Button size="icon-sm" variant="ghost" onClick={onRemove} aria-label={`Delete ${project.title}`}><Trash2 aria-hidden /></Button>
        </div>
      </div>
      <p className="mt-2 text-[13px] text-charcoal">{project.plan.objective}</p>
      <div className="mt-4">
        <p className="text-[12.5px] font-medium text-ink" id={`${id}-progress`}>
          {done.size} of {total} steps done
        </p>
        <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/[0.06]">
          <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${total ? (done.size / total) * 100 : 0}%` }} />
        </div>
        <ul aria-labelledby={`${id}-progress`} className="mt-3 flex flex-col gap-1.5">
          {project.plan.steps.map((step, index) => (
            <li key={step}>
              <label className="flex items-start gap-2.5 text-[13px] text-charcoal">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--color-brand)]"
                  checked={done.has(index)}
                  onChange={(event) => {
                    const next = new Set(done);
                    if (event.target.checked) next.add(index);
                    else next.delete(index);
                    onChange({ stepsDone: [...next].sort((a, b) => a - b) });
                  }}
                />
                <span className={done.has(index) ? "text-stone line-through" : undefined}>{step}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}
