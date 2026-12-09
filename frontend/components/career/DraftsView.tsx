"use client";

import { Check, Copy, FileText, Save, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { CandidateHeader } from "@/components/candidate/CandidateHeader";
import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { formatRelativeTime } from "@/lib/format";
import { errorMessage } from "@/services/api";
import { deleteDocument, listDocuments, updateDocument } from "@/services/career";
import { DOCUMENT_KINDS, type SavedDocument } from "@/types/career";

/** Drafts the candidate saved from the Career Copilot: edit, copy and send them yourself. */
export function DraftsView() {
  const query = useLiveQuery(listDocuments, { intervalMs: 5 * 60_000 });
  return (
    <>
      <CandidateHeader title="Drafts" subtitle="Messages and cover letters you saved. Hirvello never sends them: copy one when you're ready." />
      {!query.data && (query.error ? <PanelError message={query.error} onRetry={() => void query.refresh()} /> : <PanelLoading label="Loading your drafts" />)}
      {query.data?.length === 0 && (
        <EmptyState icon={FileText} title="No drafts yet" description="Open a job, choose Write a message in the Career Copilot, and save a draft." />
      )}
      <ul className="flex flex-col gap-4">
        {query.data?.map((document) => (
          <DraftCard
            key={document.id}
            document={document}
            onSaved={(next) => query.setData((current) => current?.map((item) => (item.id === next.id ? next : item)))}
            onRemoved={() => query.setData((current) => current?.filter((item) => item.id !== document.id))}
          />
        ))}
      </ul>
    </>
  );
}

function DraftCard({ document, onSaved, onRemoved }: { document: SavedDocument; onSaved: (next: SavedDocument) => void; onRemoved: () => void }) {
  const id = useId();
  const toast = useToast();
  const [body, setBody] = useState(document.body);
  const [copied, setCopied] = useState(false);
  const changed = body !== document.body;

  async function save() {
    try {
      onSaved(await updateDocument(document.id, { body }));
      toast({ title: "Draft saved", tone: "success" });
    } catch (error) {
      toast({ title: "Couldn't save the draft", description: errorMessage(error), tone: "error" });
    }
  }

  async function remove() {
    try {
      await deleteDocument(document.id);
      onRemoved();
    } catch (error) {
      toast({ title: "Couldn't delete the draft", description: errorMessage(error), tone: "error" });
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
    } catch {
      toast({ title: "Couldn't copy", description: "Select the text and copy it instead.", tone: "error" });
    }
  }

  return (
    <li className="rounded-[16px] bg-overlay/70 p-5 ring-1 ring-ink/[0.06]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[0.9375rem] font-semibold text-ink">{document.title}</h2>
          <p className="text-[12.5px] text-stone">
            {DOCUMENT_KINDS.find((kind) => kind.value === document.kind)?.label} · Edited {formatRelativeTime(document.updatedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => void copy()}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}{copied ? "Copied" : "Copy"}</Button>
          <Button size="sm" variant="ghost" onClick={() => void remove()} aria-label={`Delete ${document.title}`}><Trash2 aria-hidden /> Delete</Button>
        </div>
      </div>
      <label htmlFor={`${id}-body`} className="sr-only">{document.title}</label>
      <Textarea id={`${id}-body`} rows={8} className="mt-3" value={body} maxLength={8000} onChange={(event) => { setBody(event.target.value); setCopied(false); }} />
      {changed && (
        <div className="mt-2 flex justify-end">
          <Button size="sm" onClick={() => void save()}><Save aria-hidden /> Save changes</Button>
        </div>
      )}
    </li>
  );
}
