"use client";

import { BookOpenCheck, EyeOff, ListChecks, PlayCircle, ScanSearch } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";

import { ActionsPanel } from "@/components/screening/ActionsPanel";
import { CompareView } from "@/components/screening/CompareView";
import { CriteriaEditor } from "@/components/screening/CriteriaEditor";
import { EvidencePanel } from "@/components/screening/EvidencePanel";
import { EvidenceReview } from "@/components/screening/EvidenceReview";
import { GuidedSwitch } from "@/components/screening/GuidedSwitch";
import { QueuePanel } from "@/components/screening/QueuePanel";
import { PanelError } from "@/components/copilot/parts";
import { RecruiterHeader } from "@/components/recruiter/RecruiterHeader";
import { useWorkspace } from "@/components/recruiter/WorkspaceProvider";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { toggleCompared } from "@/lib/evidence-review";
import { errorMessage } from "@/services/api";
import * as screening from "@/services/screening";
import { EMPTY_FILTERS, type CriteriaState, type Identity, type QueueFilters, type ScreeningDetail, type ScreeningRule } from "@/types/screening";

/**
 * The evidence-first screening workspace: applicants and filters on the left, the selected application's material
 * with its evidence marked in the centre, and the criteria and everything a person decides on the right.
 */
export function ScreeningWorkspace({ jobId }: { jobId: string | null }) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const { jobs } = useWorkspace();
  const fallbackJob = jobId ?? jobs.find((job) => job.status === "open")?.id ?? jobs[0]?.id ?? null;
  const [filters, setFilters] = useState<QueueFilters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ScreeningDetail | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [editing, setEditing] = useState(false);
  const [rules, setRules] = useState<ScreeningRule[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [compared, setCompared] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  const fetchCriteria = useCallback(async () => (fallbackJob ? screening.criteriaState(fallbackJob) : null), [fallbackJob]);
  const criteria = useLiveQuery(fetchCriteria, { intervalMs: 5 * 60_000 });
  const fetchQueue = useCallback(async () => (fallbackJob ? screening.screeningQueue(fallbackJob, filters) : undefined), [fallbackJob, filters]);
  const queue = useLiveQuery(fetchQueue, { intervalMs: 60_000 });
  const teamQuery = useLiveQuery(screening.team, { intervalMs: 10 * 60_000 });
  const refreshQueue = queue.refresh;
  const onEvidenceChanged = useCallback(() => void refreshQueue(), [refreshQueue]);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    void screening.screeningDetail(selected).then(
      (next) => live && setDetail(next),
      (error: unknown) => live && toast({ title: "Couldn't open the application", description: errorMessage(error), tone: "error" }),
    );
    return () => {
      live = false;
    };
  }, [selected, toast]);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      const result = await action();
      if (result && typeof result === "object" && "applicationId" in result) setDetail(result as ScreeningDetail);
      await queue.refresh();
    } catch (error) {
      toast({ title: "That didn't work", description: errorMessage(error), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function screenAll() {
    if (!fallbackJob) return;
    setBusy(true);
    try {
      const count = await screening.screenJob(fallbackJob);
      toast({ title: `Screened ${count} application${count === 1 ? "" : "s"}`, description: "Evidence only: nobody was moved or rejected.", tone: "success" });
      await queue.refresh();
      if (selected) setDetail(await screening.screeningDetail(selected));
    } catch (error) {
      toast({ title: "Couldn't screen this job", description: errorMessage(error), tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function toggleBlind(state: CriteriaState) {
    await act(async () => {
      await screening.setBlindReview(state.jobId, !state.blindReview);
      setIdentity(null);
      await criteria.refresh();
      if (selected) setDetail(await screening.screeningDetail(selected));
    });
  }

  if (!fallbackJob) {
    return (
      <>
        <RecruiterHeader title="Screening" />
        <EmptyState icon={ScanSearch} title="No jobs to screen yet" description="Create a job, then approve its screening criteria." />
      </>
    );
  }
  const state = criteria.data ?? null;
  const approved = state?.current?.criteria ?? [];

  return (
    <>
      <RecruiterHeader
        title="Screening"
        subtitle="Evidence from each applicant's own material against the job's approved criteria. People decide."
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => void screening.screeningRules().then(setRules)}><BookOpenCheck aria-hidden /> The 15 rules</Button>
            {state && (
              <Button size="sm" variant="secondary" onClick={() => void toggleBlind(state)} aria-pressed={state.blindReview}>
                <EyeOff aria-hidden /> Blind review {state.blindReview ? "on" : "off"}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={!state}><ListChecks aria-hidden /> Criteria</Button>
            <Button size="sm" onClick={() => void screenAll()} disabled={busy || !state?.current}><PlayCircle aria-hidden /> Screen all</Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label htmlFor={`${id}-job`} className="text-[13px] font-medium text-ink">Job</label>
        <Select
          id={`${id}-job`}
          value={fallbackJob}
          className="h-9 w-auto min-w-64"
          onChange={(event) => {
            setSelected(null);
            setDetail(null);
            setIdentity(null);
            setCompared([]);
            setFilters(EMPTY_FILTERS);
            router.push(`/recruiter/screening?job=${event.target.value}`);
          }}
        >
          {jobs.map((job) => <option key={job.id} value={job.id}>{job.title}{job.status !== "open" ? ` (${job.status})` : ""}</option>)}
        </Select>
        {state?.current && <span className="text-[12.5px] text-stone">Criteria version {state.current.version}, approved by {state.current.createdBy ?? "a teammate"}: &ldquo;{state.current.reason}&rdquo;</span>}
      </div>
      {state && (
        <div className="mb-4">
          <GuidedSwitch jobId={fallbackJob} criteriaVersion={state.current?.version ?? null} onChanged={onEvidenceChanged} />
        </div>
      )}

      {criteria.error && !state && <PanelError message={criteria.error} onRetry={() => void criteria.refresh()} />}
      {state && !state.current && (
        <div className="mb-4 flex flex-col gap-3 rounded-[16px] bg-accent-soft/70 p-4 ring-1 ring-brand-ink/10 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink">Approve this job&apos;s criteria first, so every applicant is screened against the same ones. A draft from the job&apos;s requirements is ready.</p>
          <Button onClick={() => setEditing(true)}><ListChecks aria-hidden /> Review the draft</Button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_minmax(0,21rem)]">
        <QueuePanel
          page={queue.data}
          loading={!queue.data && !queue.error}
          error={queue.error}
          filters={filters}
          onFilters={setFilters}
          criteria={approved}
          selected={selected}
          onSelect={(applicationId) => {
            setIdentity(null);
            setSelected(applicationId);
          }}
          compared={compared}
          onCompare={(applicationId) => setCompared((current) => toggleCompared(current, applicationId))}
          onOpenCompare={() => setComparing(true)}
        />
        {detail && detail.applicationId === selected ? (
          <>
            <EvidencePanel
              detail={detail}
              identity={identity}
              busy={busy}
              onRescreen={() => void act(() => screening.screenApplication(detail.applicationId))}
              onReveal={() => void act(async () => setIdentity(await screening.reveal(detail.applicationId)))}
            >
              {/* Keyed by the screening run, so a new reading of the application is a new reading here too. */}
              <EvidenceReview key={`${detail.applicationId}-${detail.runs.length}-${detail.criteriaVersion}`} applicationId={detail.applicationId} onChanged={onEvidenceChanged} />
            </EvidencePanel>
            <ActionsPanel
              detail={detail}
              team={teamQuery.data ?? []}
              act={act}
              api={{
                review: (input) => screening.addReview(detail.applicationId, input),
                ask: (question, criterionId) => screening.askCandidate(detail.applicationId, question, criterionId),
                withdraw: (questionId) => screening.withdrawQuestion(detail.applicationId, questionId),
                reviewSubmission: (submissionId, accept, note) => screening.reviewSubmission(detail.applicationId, submissionId, accept, note),
                assign: (userId) => screening.assign(detail.applicationId, userId),
                flag: (value) => screening.flag(detail.applicationId, value),
              }}
            />
          </>
        ) : (
          <div className="lg:col-span-2">
            <EmptyState icon={ScanSearch} title="Choose an applicant" description="Their material, the evidence for each criterion, and your notes, questions and decision appear here." />
          </div>
        )}
      </div>

      {comparing && compared.length >= 2 && (
        <CompareView
          jobId={fallbackJob}
          applicationIds={compared}
          onClose={() => setComparing(false)}
          onOpen={(applicationId) => {
            setComparing(false);
            setIdentity(null);
            setSelected(applicationId);
          }}
        />
      )}
      {editing && state && (
        <CriteriaEditor
          state={state}
          onClose={() => setEditing(false)}
          onApproved={(next) => {
            setEditing(false);
            criteria.setData(() => next);
            toast({ title: `Criteria version ${next.current?.version} approved`, description: "Screen applicants again to use it. Earlier results are kept.", tone: "success" });
            void queue.refresh();
          }}
        />
      )}
      <Modal open={rules !== null} onClose={() => setRules(null)} title="The screening rules" description="What Hirvello's screening always does, and what each job can configure." className="max-w-2xl">
        <ol className="flex flex-col gap-2.5">
          {rules?.map((rule) => (
            <li key={rule.number} className="text-[13px]">
              <p className="font-medium text-ink">{rule.number}. {rule.name} {rule.configurable && <span className="ml-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-brand-ink">Configurable</span>}</p>
              <p className="text-charcoal">{rule.summary}</p>
            </li>
          ))}
        </ol>
      </Modal>
    </>
  );
}
