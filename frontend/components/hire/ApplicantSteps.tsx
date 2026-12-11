"use client";

import { ArchiveX, NotebookPen } from "lucide-react";
import { useCallback, useId, useState } from "react";

import { useWorkspace } from "@/components/recruiter/WorkspaceProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toaster";
import { useRequest } from "@/hooks/useRequest";
import { SIMPLE_STEPS } from "@/lib/simple-hire";
import { errorMessage } from "@/services/api";
import { addReview, screeningDetail } from "@/services/screening";
import type { CandidateStage, PipelineCandidate } from "@/types/workspace";

/** Where an applicant is, in plain words, with the owner's own notes. Nothing here messages the applicant. */
export function ApplicantSteps({ candidate }: { candidate: PipelineCandidate }) {
  const id = useId();
  const toast = useToast();
  const { moveCandidate, archiveCandidate } = useWorkspace();
  const [pending, setPending] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [note, setNote] = useState("");
  const [declining, setDeclining] = useState(false);
  const loadNotes = useCallback(async () => (await screeningDetail(candidate.id)).reviews.filter((review) => review.kind === "note"), [candidate.id]);
  const notes = useRequest(loadNotes);

  async function act(action: () => Promise<unknown>, failure: string) {
    setPending(true);
    try {
      await action();
      return true;
    } catch (error) {
      toast({ title: failure, description: errorMessage(error), tone: "error" });
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-step`} className="text-[0.9375rem] font-medium text-charcoal">Where things are</label>
        <Select
          id={`${id}-step`}
          value={candidate.stage}
          disabled={pending || candidate.stage === "hired"}
          className="h-11 w-auto min-w-44 text-[0.9375rem]"
          onChange={(event) => void act(() => moveCandidate(candidate.id, event.target.value as CandidateStage), "Not changed")}
        >
          {SIMPLE_STEPS.map((step) => (
            <option key={step.stage} value={step.stage} disabled={step.stage === "hired" && candidate.stage !== "offer" && candidate.stage !== "hired"}>
              {step.label}
            </option>
          ))}
        </Select>
        <Button
          variant="ghost"
          aria-expanded={notesOpen}
          onClick={() => {
            if (!notesOpen) void notes.run();
            setNotesOpen(!notesOpen);
          }}
        >
          <NotebookPen aria-hidden /> Notes
        </Button>
        {candidate.stage !== "hired" && (
          <Button variant="ghost" onClick={() => setDeclining(true)} disabled={pending}><ArchiveX aria-hidden /> Not moving forward</Button>
        )}
      </div>
      {notesOpen && (
        <div className="mt-3 flex flex-col gap-2">
          {notes.error && <p role="alert" className="text-sm text-danger">{notes.error}</p>}
          <ul aria-live="polite" className="flex flex-col gap-1 text-[0.9375rem] text-charcoal">
            {notes.data?.map((item) => <li key={item.id}>{item.note}</li>)}
            {notes.data?.length === 0 && <li className="text-sm text-stone">No notes yet. Only you and your team see them.</li>}
          </ul>
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await act(() => addReview(candidate.id, { kind: "note", note: note.trim() }), "Note not saved")) {
                setNote("");
                void notes.run();
              }
            }}
          >
            <label htmlFor={`${id}-note`} className="sr-only">Note about {candidate.name}</label>
            <Textarea id={`${id}-note`} rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Can start on Monday" className="flex-1" />
            <Button type="submit" disabled={pending || !note.trim()}>Save note</Button>
          </form>
        </div>
      )}
      <Modal open={declining} onClose={() => setDeclining(false)} title={`Stop considering ${candidate.name}?`} description="They leave your list. They aren't told automatically, so send them a message first if you'd like them to know.">
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeclining(false)}>Cancel</Button>
          <Button variant="danger" disabled={pending} onClick={() => void act(() => archiveCandidate(candidate.id), "Not changed").then((done) => done && setDeclining(false))}>
            Stop considering
          </Button>
        </div>
      </Modal>
    </div>
  );
}
