"use client";

import { EyeOff, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { errorMessage } from "@/services/api";
import { deleteCareerData } from "@/services/career";

const PRIVATE = [
  "Résumés in your library, and everything the Career Copilot shows you",
  "Saved jobs, recently viewed jobs and job alerts",
  "Drafts and portfolio projects you save",
  "Applications you record in your tracker, and their notes",
];

const SHARED = [
  "An application you send: the résumé, phone number and answers you give with it, to that employer only",
  "Messages you send to a hiring team",
];

/** What stays private and what an employer sees, and deleting the private part. */
export function PrivacyView() {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    setDeleting(true);
    try {
      const counts = await deleteCareerData();
      const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
      toast({ title: "Your career data is deleted", description: `${total} item${total === 1 ? "" : "s"} removed. Your applications are unchanged.`, tone: "success" });
      setConfirming(false);
    } catch (error) {
      toast({ title: "Couldn't delete your data", description: errorMessage(error), tone: "error" });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <CandidateHeader title="Privacy" subtitle="What stays yours, what an employer sees, and how to delete it." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-ink"><EyeOff aria-hidden className="size-4 text-brand-ink" /> Only you see</h2>
          <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-[13px] text-charcoal">{PRIVATE.map((item) => <li key={item}>{item}</li>)}</ul>
        </Card>
        <Card>
          <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-ink"><ShieldCheck aria-hidden className="size-4 text-brand-ink" /> An employer sees</h2>
          <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-[13px] text-charcoal">{SHARED.map((item) => <li key={item}>{item}</li>)}</ul>
          <p className="mt-3 text-[12.5px] text-stone">Employers never see your Career Copilot activity, other applications, or anything you keep for yourself.</p>
        </Card>
      </div>
      <Card className="mt-4">
        <h2 className="text-[0.9375rem] font-semibold text-ink">Delete my career data</h2>
        <p className="mt-1 text-[13px] text-charcoal">
          Removes everything in &quot;Only you see&quot;. Applications you&apos;ve sent stay, because they&apos;re the employer&apos;s records too; ask the
          employer to remove an application.
        </p>
        <Button variant="danger" className="mt-4" onClick={() => setConfirming(true)}><Trash2 aria-hidden /> Delete my career data</Button>
      </Card>
      <Modal open={confirming} onClose={() => setConfirming(false)} title="Delete your career data?" description="Library résumés, saved jobs, alerts, drafts, projects and tracked applications are deleted for good.">
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
          <Button variant="danger" disabled={deleting} onClick={() => void remove()}>{deleting ? "Deleting…" : "Delete everything"}</Button>
        </div>
      </Modal>
    </>
  );
}
