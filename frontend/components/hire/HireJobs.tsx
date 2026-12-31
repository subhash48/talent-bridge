"use client";

import { ExternalLink, ListChecks, Megaphone, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { QuestionsEditor, useQuestionLibrary } from "@/components/hire/QuestionsEditor";
import { useWorkspace } from "@/components/recruiter/WorkspaceProvider";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { refusalLines } from "@/lib/application-questions";
import { pluralize } from "@/lib/format";
import { jobFacts } from "@/lib/simple-hire";
import { cn } from "@/lib/utils";
import { ApiError, errorMessage } from "@/services/api";
import { jobQuestions, saveJobQuestions } from "@/services/application-questions";
import { closingDatePassed, jobBoardHref, setJobStatus } from "@/services/jobs";
import type { QuestionItem, QuestionLibrary } from "@/types/application-questions";
import type { ManagedJob } from "@/types/job";

/**
 * Simple Hire's jobs: each one with its facts, how many people applied, its page on the Hirvello job board, and
 * a button to stop or start taking applications. Posting a new one starts with the assistant.
 */
export function HireJobs() {
  const { jobs, candidates } = useWorkspace();
  const library = useQuestionLibrary();
  const ordered = [...jobs].sort((a, b) => Number(a.status !== "open") - Number(b.status !== "open"));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[1.5rem] font-medium tracking-[-0.03em] text-ink sm:text-[1.75rem]">Jobs</h1>
          <p className="mt-1 text-[0.9375rem] text-stone">
            {jobs.length ? `${pluralize(jobs.length, "job")}. Open ones are on the Hirvello job board.` : "No jobs yet."}
          </p>
        </div>
        <Link href="/hire?do=post" className={buttonStyles({ size: "lg" })}>
          <Megaphone aria-hidden /> Post a job
        </Link>
      </div>
      {ordered.length === 0 ? (
        <div className="glass mt-8 rounded-[18px] border border-border p-8 text-center">
          <p className="text-lg font-semibold text-ink">Post your first job</p>
          <p className="mx-auto mt-1 max-w-md text-[0.9375rem] text-stone">
            Say what you need, like &ldquo;A cashier, $16 an hour, weekend shifts&rdquo;. You&apos;ll see it before
            it&apos;s posted.
          </p>
        </div>
      ) : (
        <ul className="mt-6 flex flex-col gap-3">
          {ordered.map((job) => (
            <JobRow key={job.id} job={job} applicants={candidates.filter((each) => each.jobId === job.id).length} library={library?.enabled ? library : null} />
          ))}
        </ul>
      )}
    </div>
  );
}

function JobRow({ job, applicants, library }: { job: ManagedJob; applicants: number; library: QuestionLibrary | null }) {
  const router = useRouter();
  const { refresh } = useWorkspace();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [questionsOpen, setQuestionsOpen] = useState(false);
  // Open but past its closing date, a job has stopped taking applications on its own.
  const closedByDate = job.status === "open" && closingDatePassed(job);
  const open = job.status === "open" && !closedByDate;
  const href = jobBoardHref(job);
  const facts = jobFacts(job);

  async function toggle() {
    setPending(true);
    try {
      // Taking applications again after the closing date means the date goes, or the job would stay shut.
      await setJobStatus(job.id, open ? "closed" : "open", { clearClosingDate: !open && closingDatePassed(job) });
    } catch (error) {
      toast({ title: "Not changed", description: errorMessage(error, "Try again in a moment."), tone: "error" });
      setPending(false);
      return;
    }
    // It changed. Reloading the lists afterwards can fail on its own; that never makes the change "not" happen.
    toast({
      title: open ? `${job.title} is no longer taking applications` : `${job.title} is taking applications again`,
      tone: "success",
    });
    try {
      await refresh();
    } catch {
      // the page below still refreshes; the next visit reads the lists again
    }
    router.refresh();
    setPending(false);
  }

  return (
    <li className={cn("glass rounded-[18px] border border-border p-5", !open && "opacity-75")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-lg font-semibold text-ink">
            {job.title}
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs font-medium",
                open
                  ? "bg-success/10 text-success"
                  : job.status === "closed" || closedByDate
                    ? "bg-muted text-stone"
                    : "bg-caution/10 text-caution",
              )}
            >
              {open ? "Taking applications" : closedByDate ? "Closing date passed" : job.status === "closed" ? "Closed" : "Not posted"}
            </span>
          </p>
          {facts.length > 0 && <p className="mt-1 text-[0.9375rem] text-charcoal">{facts.join(" · ")}</p>}
          {job.location && <p className="mt-0.5 text-sm text-stone">{job.location}</p>}
          {open && !href && (
            <p className="mt-0.5 text-sm text-stone">Private: it isn&apos;t on the Hirvello job board.</p>
          )}
        </div>
        <Link
          href={`/hire/applicants?job=${job.id}`}
          className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3.5 py-1.5 text-sm font-medium text-ink ring-1 ring-brand-ink/20 hover:bg-brand/35"
        >
          <Users aria-hidden className="size-4" />
          {pluralize(applicants, "applicant")}
        </Link>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {href && (
          <Link href={href} target="_blank" className={buttonStyles({ variant: "secondary", size: "md" })}>
            See it on the job board <ExternalLink aria-hidden />
          </Link>
        )}
        {library && (
          <Button variant="secondary" size="md" onClick={() => setQuestionsOpen(true)}>
            <ListChecks aria-hidden /> Application questions
          </Button>
        )}
        {job.status !== "draft" && (
          <Button variant="ghost" size="md" onClick={() => void toggle()} disabled={pending}>
            {pending ? "Saving…" : open ? "Stop taking applications" : "Take applications again"}
          </Button>
        )}
      </div>
      {library && questionsOpen && <JobQuestions job={job} library={library} onClose={() => setQuestionsOpen(false)} />}
    </li>
  );
}

/** A posted job's questions: changing them makes a new version, and applications already started keep theirs. */
function JobQuestions({ job, library, onClose }: { job: ManagedJob; library: QuestionLibrary; onClose: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<QuestionItem[] | null>(null);
  const [requirements, setRequirements] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    jobQuestions(job.id)
      .then((found) => {
        if (!live) return;
        setItems(found.questions);
        setRequirements(found.requirements);
      })
      .catch((error) => live && setLoadError(errorMessage(error)));
    return () => {
      live = false;
    };
  }, [job.id]);

  async function save() {
    if (!items) return;
    setSaving(true);
    setProblems([]);
    try {
      const saved = await saveJobQuestions(job.id, items, requirements);
      toast({
        title: saved.questions.length ? `Questions saved for ${job.title}` : `${job.title} is back on the simple application form`,
        description: saved.questions.length ? "New applicants answer these. Anyone who already started keeps the questions they started with." : undefined,
        tone: "success",
      });
      onClose();
    } catch (error) {
      const lines = error instanceof ApiError && error.code === "questions_refused" ? refusalLines(error.details) : [];
      setProblems(lines.length ? lines : [errorMessage(error)]);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Application questions for ${job.title}`} description="Applicants answer each question in a short video. You read their answers; you watch a recording only if you shortlist them and they agree." className="max-w-2xl">
      {items === null ? (
        loadError ? <p role="alert" className="text-sm text-danger">{loadError}</p> : <p role="status" className="text-sm text-stone">Loading…</p>
      ) : (
        <QuestionsEditor library={library} value={items} onChange={setItems} job={{ title: job.title, requirements }} disabled={saving} />
      )}
      {problems.length > 0 && (
        <ul role="alert" className="mt-3 flex flex-col gap-0.5 text-sm text-danger">{problems.map((line) => <li key={line}>{line}</li>)}</ul>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => void save()} loading={saving} disabled={items === null}>Save questions</Button>
      </div>
    </Modal>
  );
}
