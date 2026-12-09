"use client";

import { Bookmark, BookmarkCheck, ClipboardList, FileText, LogIn, Sparkles, Upload } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useState } from "react";

import { readResume, resumeProblem } from "@/components/careers/ResumeInput";
import { AnalysisPanel } from "@/components/copilot/AnalysisPanel";
import { ContactsPanel } from "@/components/copilot/ContactsPanel";
import { DraftsPanel } from "@/components/copilot/DraftsPanel";
import { GapsPanel } from "@/components/copilot/GapsPanel";
import { InterviewPanel } from "@/components/copilot/InterviewPanel";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { ProjectsPanel } from "@/components/copilot/ProjectsPanel";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Tabs, TabsContent, TabsList } from "@/components/ui/Tabs";
import { ToastProvider, useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { errorMessage } from "@/services/api";
import { addResume, listResumes, listSavedJobs, recordJobView, saveJob, trackApplication, unsaveJob } from "@/services/career";
import type { PortalResume } from "@/types/career";
import type { JobOrigin } from "@/types/careers";

export type CopilotViewer = "candidate" | "employer" | "anonymous";

type Props = {
  jobId: string;
  origin: JobOrigin;
  jobTitle: string;
  company: string | null;
  applyUrl: string | null;
  viewer: CopilotViewer;
  signInHref: string;
};

const TABS = [
  { value: "analysis", label: "Your résumé vs. this job" },
  { value: "gaps", label: "Skills to build" },
  { value: "contacts", label: "Who to contact" },
  { value: "drafts", label: "Write a message" },
  { value: "projects", label: "Portfolio projects" },
  { value: "interview", label: "Interview prep" },
];

/**
 * The Career Copilot on a job's page: for a signed-in candidate, one of their own résumés against this job, with
 * drafts, gaps, projects and interview preparation. Everything is private to them; nothing is sent to anyone.
 */
export function CareerCopilot(props: Props) {
  return (
    <section aria-labelledby="copilot-title" className="sky-card mt-7 rounded-[20px] p-5 sm:p-7">
      <div className="flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-full bg-accent-soft ring-1 ring-brand-ink/15">
          <Sparkles aria-hidden className="size-4 text-brand-ink" />
        </span>
        <h2 id="copilot-title" className="text-[1.1875rem] font-semibold tracking-tight text-ink">
          Career Copilot
        </h2>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-charcoal">
        See what your résumé shows for this job, what to build next, who to contact and how to prepare. Private to you: employers never see it.
      </p>
      {props.viewer === "candidate" ? (
        <ToastProvider>
          <Workspace {...props} />
        </ToastProvider>
      ) : props.viewer === "employer" ? (
        <p className="mt-4 text-sm text-stone">The Career Copilot is for job seekers. Sign in with a candidate account to use it.</p>
      ) : (
        <Link href={props.signInHref} className={buttonStyles({ variant: "ai", className: "mt-4" })}>
          <LogIn aria-hidden /> Sign in to use your Career Copilot
        </Link>
      )}
    </section>
  );
}

function Workspace({ jobId, origin, jobTitle, company, applyUrl }: Props) {
  const id = useId();
  const toast = useToast();
  // The candidate's résumés and saved jobs; the choice of résumé and the saved toggle are derived from them, so
  // nothing has to be copied into state when they load.
  const fetchMine = useCallback(async () => {
    const [mine, savedJobs] = await Promise.all([listResumes(), listSavedJobs()]);
    return { resumes: mine.filter((resume) => resume.readable), saved: savedJobs.some((item) => item.jobId === jobId) };
  }, [jobId]);
  const mine = useLiveQuery(fetchMine, { intervalMs: 10 * 60_000 });
  const [chosen, setChosen] = useState<string | null>(null);
  const [savedOverride, setSavedOverride] = useState<boolean | null>(null);
  const [tracked, setTracked] = useState(false);
  const [tab, setTab] = useState("analysis");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const resumes: PortalResume[] | null = mine.data?.resumes ?? null;
  const resumeId = resumes?.some((resume) => resume.id === chosen) ? chosen : (resumes?.[0]?.id ?? null);
  const saved = savedOverride ?? mine.data?.saved ?? false;
  const loadError = mine.data ? null : (mine.error ?? null);
  const load = mine.refresh;

  useEffect(() => {
    void recordJobView({ jobId, origin }).catch(() => undefined); // recently viewed is a convenience
  }, [jobId, origin]);

  async function upload(file: File | undefined) {
    if (!file) return;
    const problem = resumeProblem(file);
    if (problem) {
      setUploadError(problem);
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const resume = await addResume(await readResume(file));
      if (!resume.readable) {
        setUploadError("We saved it, but couldn't read its text. Upload a PDF or DOCX with selectable text.");
      }
      await load();
      if (resume.readable) setChosen(resume.id);
    } catch (error) {
      setUploadError(errorMessage(error));
    } finally {
      setUploading(false);
    }
  }

  async function toggleSaved() {
    try {
      if (saved) await unsaveJob({ jobId, origin });
      else await saveJob({ jobId, origin });
      setSavedOverride(!saved);
      toast({ title: saved ? "Removed from saved jobs" : "Job saved", tone: "success" });
    } catch (error) {
      toast({ title: "Couldn't update saved jobs", description: errorMessage(error), tone: "error" });
    }
  }

  async function track() {
    try {
      await trackApplication({ company: company ?? "Employer", title: jobTitle, url: applyUrl, status: "applied", job: { jobId, origin } });
      setTracked(true);
      toast({ title: "Added to your tracker", description: "Record updates there as you hear back.", tone: "success" });
    } catch (error) {
      toast({ title: "Couldn't add it to your tracker", description: errorMessage(error), tone: "error" });
    }
  }

  if (loadError) return <div className="mt-5"><PanelError message={loadError} onRetry={() => void load()} /></div>;
  if (!resumes) return <div className="mt-5"><PanelLoading label="Loading your résumés" /></div>;

  return (
    <div className="mt-5 flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        {resumes.length > 0 ? (
          <Field label="Résumé to use" htmlFor={`${id}-resume`} className="min-w-0 sm:max-w-sm sm:flex-1">
            <Select id={`${id}-resume`} value={resumeId ?? ""} onChange={(event) => setChosen(event.target.value)}>
              {resumes.map((resume) => (
                <option key={resume.id} value={resume.id}>
                  {resume.label || resume.fileName}
                  {resume.sentTo ? ` (sent to ${resume.sentTo})` : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <p className="flex items-center gap-2 text-sm text-charcoal">
            <FileText aria-hidden className="size-4 text-stone" /> Add a résumé to start.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <label className={buttonStyles({ variant: "secondary", size: "sm", className: uploading ? "pointer-events-none opacity-60" : "cursor-pointer" })}>
            <Upload aria-hidden />
            {uploading ? "Uploading…" : "Add a résumé"}
            <input type="file" accept=".pdf,.doc,.docx" className="sr-only" onChange={(event) => void upload(event.target.files?.[0])} />
          </label>
          <Button size="sm" variant="secondary" onClick={() => void toggleSaved()} aria-pressed={saved}>
            {saved ? <BookmarkCheck aria-hidden /> : <Bookmark aria-hidden />}
            {saved ? "Saved" : "Save job"}
          </Button>
          {origin === "career_site" && (
            <Button size="sm" variant="secondary" onClick={() => void track()} disabled={tracked}>
              <ClipboardList aria-hidden />
              {tracked ? "Tracking" : "Track my application"}
            </Button>
          )}
        </div>
      </div>
      {uploadError && <p role="alert" className="text-[13px] text-danger">{uploadError}</p>}
      <p className="text-[12px] text-stone">Résumés you add here stay in your private library. Employers only see a résumé you send with an application.</p>

      {resumeId ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList tabs={TABS} value={tab} label="Career Copilot" />
          <TabsContent value="analysis" className="pt-5"><AnalysisPanel jobId={jobId} origin={origin} resumeId={resumeId} /></TabsContent>
          <TabsContent value="gaps" className="pt-5"><GapsPanel jobId={jobId} origin={origin} resumeId={resumeId} /></TabsContent>
          <TabsContent value="contacts" className="pt-5"><ContactsPanel jobId={jobId} origin={origin} /></TabsContent>
          <TabsContent value="drafts" className="pt-5"><DraftsPanel jobId={jobId} origin={origin} resumeId={resumeId} /></TabsContent>
          <TabsContent value="projects" className="pt-5"><ProjectsPanel jobId={jobId} origin={origin} resumeId={resumeId} /></TabsContent>
          <TabsContent value="interview" className="pt-5"><InterviewPanel jobId={jobId} origin={origin} resumeId={resumeId} /></TabsContent>
        </Tabs>
      ) : (
        <div className="rounded-[14px] border border-dashed border-border-strong/60 px-5 py-8 text-center">
          <p className="text-sm font-medium text-ink">Your Career Copilot needs a résumé</p>
          <p className="mt-1 text-[13px] text-stone">Add a PDF or DOCX. It stays private to you.</p>
        </div>
      )}
    </div>
  );
}
