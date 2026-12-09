"use client";

import { Download, FileText, Lock, Pencil, Send, Trash2, Upload } from "lucide-react";
import { useCallback, useId, useState } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { readResume, resumeProblem } from "@/components/careers/ResumeInput";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button, buttonStyles } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { formatDate } from "@/lib/format";
import { apiDownload, API_URL, errorMessage } from "@/services/api";
import { addResume, deleteResume, listResumes, renameResume } from "@/services/career";
import type { PortalResume } from "@/types/career";

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The candidate's résumés: a private library for the Career Copilot, and the ones sent with applications. */
export function ResumesView() {
  const id = useId();
  const toast = useToast();
  const query = useLiveQuery(listResumes, { intervalMs: 5 * 60_000 });
  const [label, setLabel] = useState("");
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<PortalResume | null>(null);
  const [newLabel, setNewLabel] = useState("");
  const [removing, setRemoving] = useState<PortalResume | null>(null);

  const upload = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      const issue = resumeProblem(file);
      if (issue) return setProblem(issue);
      setUploading(true);
      setProblem(null);
      try {
        const resume = await addResume(await readResume(file), label.trim() || undefined);
        setLabel("");
        await query.refresh();
        toast({
          title: "Résumé added",
          description: resume.readable ? "It's private to you." : "We couldn't read its text, so the Career Copilot can't use it. Try a PDF or DOCX.",
          tone: resume.readable ? "success" : "error",
        });
      } catch (error) {
        setProblem(errorMessage(error));
      } finally {
        setUploading(false);
      }
    },
    [label, query, toast],
  );

  async function download(resume: PortalResume) {
    try {
      const blob = await apiDownload(`${new URL(API_URL).pathname}/candidate/resumes/${resume.id}/file`);
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement("a"), { href: url, download: resume.fileName });
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast({ title: "Couldn't download it", description: errorMessage(error), tone: "error" });
    }
  }

  async function saveLabel() {
    if (!renaming || !newLabel.trim()) return;
    try {
      await renameResume(renaming.id, newLabel.trim());
      setRenaming(null);
      await query.refresh();
    } catch (error) {
      toast({ title: "Couldn't rename it", description: errorMessage(error), tone: "error" });
    }
  }

  async function remove() {
    if (!removing) return;
    try {
      await deleteResume(removing.id);
      setRemoving(null);
      await query.refresh();
      toast({ title: "Résumé removed", tone: "success" });
    } catch (error) {
      toast({ title: "Couldn't remove it", description: errorMessage(error), tone: "error" });
    }
  }

  const resumes = query.data;
  const library = resumes?.filter((resume) => resume.purpose === "library") ?? [];
  const sent = resumes?.filter((resume) => resume.purpose === "application") ?? [];

  return (
    <>
      <CandidateHeader title="Résumés" subtitle="Keep versions for the Career Copilot. Only a résumé you send with an application reaches an employer." />
      <Card className="mb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Name (optional)" htmlFor={`${id}-label`} className="sm:max-w-xs sm:flex-1">
            <Input id={`${id}-label`} value={label} maxLength={100} placeholder="e.g. Backend, 2026" onChange={(event) => setLabel(event.target.value)} />
          </Field>
          <label className={buttonStyles({ className: uploading ? "pointer-events-none opacity-60" : "cursor-pointer" })}>
            <Upload aria-hidden />
            {uploading ? "Uploading…" : "Upload a résumé"}
            <input type="file" accept=".pdf,.doc,.docx" className="sr-only" onChange={(event) => void upload(event.target.files?.[0])} />
          </label>
        </div>
        <p className="mt-2 text-[12px] text-stone">PDF, DOC or DOCX, up to 5 MB. The Career Copilot reads PDF and DOCX.</p>
        {problem && <p role="alert" className="mt-2 text-[13px] text-danger">{problem}</p>}
      </Card>

      {!resumes && query.error && <PanelError message={query.error} onRetry={() => void query.refresh()} />}
      {!resumes && !query.error && <PanelLoading label="Loading your résumés" />}
      {resumes && (
        <div className="flex flex-col gap-6">
          <section aria-labelledby={`${id}-library`}>
            <h2 id={`${id}-library`} className="mb-3 flex items-center gap-2 text-[0.9375rem] font-semibold text-ink">
              <Lock aria-hidden className="size-4 text-brand-ink" /> Your library
            </h2>
            {library.length === 0 ? (
              <EmptyState icon={FileText} title="No résumés in your library yet" description="Upload one to use the Career Copilot on any job." />
            ) : (
              <ul className="flex flex-col gap-2">
                {library.map((resume) => (
                  <ResumeRow key={resume.id} resume={resume} onDownload={download}>
                    <Button size="sm" variant="ghost" onClick={() => { setRenaming(resume); setNewLabel(resume.label ?? ""); }} aria-label={`Rename ${resume.label || resume.fileName}`}>
                      <Pencil aria-hidden /> Rename
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(resume)} aria-label={`Remove ${resume.label || resume.fileName}`}>
                      <Trash2 aria-hidden /> Remove
                    </Button>
                  </ResumeRow>
                ))}
              </ul>
            )}
          </section>
          {sent.length > 0 && (
            <section aria-labelledby={`${id}-sent`}>
              <h2 id={`${id}-sent`} className="mb-1 flex items-center gap-2 text-[0.9375rem] font-semibold text-ink">
                <Send aria-hidden className="size-4 text-brand-ink" /> Sent with applications
              </h2>
              <p className="mb-3 text-[13px] text-stone">Each employer keeps the résumé you sent them, so these can&apos;t be removed here.</p>
              <ul className="flex flex-col gap-2">
                {sent.map((resume) => (
                  <ResumeRow key={resume.id} resume={resume} onDownload={download} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <Modal open={renaming !== null} onClose={() => setRenaming(null)} title="Rename résumé">
        <form onSubmit={(event) => { event.preventDefault(); void saveLabel(); }} className="flex flex-col gap-4">
          <Field label="Name" htmlFor={`${id}-rename`} required>
            <Input id={`${id}-rename`} value={newLabel} maxLength={100} required onChange={(event) => setNewLabel(event.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRenaming(null)}>Cancel</Button>
            <Button type="submit" disabled={!newLabel.trim()}>Save</Button>
          </div>
        </form>
      </Modal>
      <Modal open={removing !== null} onClose={() => setRemoving(null)} title="Remove this résumé?" description="It leaves your library. Applications you've sent keep their own copy.">
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" onClick={() => void remove()}>Remove</Button>
        </div>
      </Modal>
    </>
  );
}

function ResumeRow({ resume, onDownload, children }: { resume: PortalResume; onDownload: (resume: PortalResume) => void; children?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-2 rounded-[14px] bg-overlay/70 px-4 py-3 ring-1 ring-ink/[0.06] sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <FileText aria-hidden className="size-5 shrink-0 text-stone" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{resume.label || resume.fileName}</p>
          <p className="text-[12px] text-stone">
            {[resume.label ? resume.fileName : null, size(resume.sizeBytes), formatDate(resume.createdAt), resume.sentTo && `Sent to ${resume.sentTo}`, !resume.readable && "Text not readable"]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="ghost" onClick={() => onDownload(resume)} aria-label={`Download ${resume.label || resume.fileName}`}>
          <Download aria-hidden /> Download
        </Button>
        {children}
      </div>
    </li>
  );
}
