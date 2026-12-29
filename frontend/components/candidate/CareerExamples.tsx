"use client";

import { Lock, Pencil, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { ExampleCard, type ExampleEdit } from "@/components/apply/ExampleCard";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { exampleTitle, listOf, profileChanges } from "@/lib/intake";
import { errorMessage } from "@/services/api";
import { careerProfile, deleteCareerProfile, saveCareerProfile } from "@/services/intake";
import type { CareerProfile, Statement } from "@/types/intake";

const EMPTY: CareerProfile = { experiences: [], skills: [], revision: 1, updatedAt: null };

/** Role, place and time on one line, for an example that isn't open. */
function where(statement: Statement): string {
  return (["role", "employer", "period"] as const).map((name) => statement.fields[name]?.value?.trim()).filter(Boolean).join(" · ");
}

/**
 * The candidate's own career profile: the work examples they confirmed in earlier applications, which the next
 * application starts from. It is theirs alone: no employer can read it, only what a submitted application
 * included. Here they change an example, remove one, or delete the lot. Nothing shows until there is something
 * to manage.
 */
export function CareerExamples() {
  const id = useId();
  const toast = useToast();
  const query = useLiveQuery(careerProfile, { intervalMs: 10 * 60_000 });
  const [edits, setEdits] = useState<Record<string, ExampleEdit>>({});
  const [removed, setRemoved] = useState<string[]>([]);
  const [skills, setSkills] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pending, setPending] = useState<"save" | "delete" | null>(null);
  const [status, setStatus] = useState<{ tone: "saved" | "failed"; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);

  const profile = query.data;
  if (!profile || (profile.experiences.length === 0 && profile.skills.length === 0)) return null;

  const shown = profile.experiences.filter((statement) => !removed.includes(statement.id));
  const dirty = Object.keys(edits).length > 0 || removed.length > 0 || skills !== null;
  const change = () => setStatus(null);

  function discard() {
    setEdits({});
    setRemoved([]);
    setSkills(null);
    setOpen(null);
    setStatus(null);
  }

  async function save() {
    if (pending || !profile || !dirty) return;
    setPending("save");
    setStatus(null);
    try {
      const next = await saveCareerProfile(profile.revision, profileChanges(shown, edits), skills === null ? profile.skills : listOf(skills));
      query.setData(() => next);
      setEdits({});
      setRemoved([]);
      setSkills(null);
      setOpen(null);
      setStatus({ tone: "saved", text: "Saved. Your next application starts from this." });
    } catch (error) {
      // Nothing typed is lost: the page keeps the changes so they can be saved again.
      setStatus({ tone: "failed", text: `That didn't save: ${errorMessage(error)}` });
      void query.refresh();
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (pending) return;
    setPending("delete");
    try {
      await deleteCareerProfile();
      query.setData(() => EMPTY);
      setConfirming(false);
      toast({ title: "Career profile deleted", description: "Applications you've already sent keep what they included.", tone: "success" });
    } catch (error) {
      toast({ title: "Couldn't delete your career profile", description: errorMessage(error), tone: "error" });
    } finally {
      setPending(null);
    }
  }

  return (
    <Card className="p-5 sm:p-5">
      <h2 className="text-base font-semibold tracking-tight text-ink">Work examples you&apos;ve confirmed</h2>
      <p className="mt-1 flex items-start gap-2 text-[13px] leading-relaxed text-charcoal">
        <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0 text-stone" />
        <span>
          Kept from applications you sent by describing your experience, so the next one starts from them. Only you can see this list: an
          employer sees only what you include in an application to them.
        </span>
      </p>

      {shown.length === 0 ? (
        <p className="mt-4 text-[13px] text-stone">No work examples{removed.length > 0 ? " left: save to remove them, or discard the change" : ""}.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {shown.map((statement, index) =>
            open === statement.id ? (
              <ExampleCard
                key={statement.id}
                profile
                statement={statement}
                number={index + 1}
                edit={edits[statement.id]}
                onEdit={(edit) => {
                  change();
                  setEdits((current) => ({ ...current, [statement.id]: edit }));
                }}
                onRemove={() => {
                  change();
                  setRemoved((current) => [...current, statement.id]);
                  setOpen(null);
                }}
              />
            ) : (
              <li key={statement.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[14px] border border-border p-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium break-words text-ink">{edits[statement.id]?.fields?.title?.trim() || exampleTitle(statement)}</p>
                  {where(statement) && <p className="mt-0.5 text-[13px] break-words text-stone">{where(statement)}</p>}
                  {edits[statement.id] && <p className="mt-0.5 text-[13px] text-charcoal">Changed, not saved yet</p>}
                </div>
                <Button variant="secondary" size="sm" onClick={() => setOpen(statement.id)} className="min-h-11 sm:min-h-8">
                  <Pencil aria-hidden /> Edit<span className="sr-only"> {exampleTitle(statement)}</span>
                </Button>
              </li>
            ),
          )}
        </ul>
      )}

      <div className="mt-4 flex flex-col gap-1.5">
        <label htmlFor={`${id}-skills`} className="text-[13px] font-medium text-ink">Skills you listed in those applications</label>
        <Input
          id={`${id}-skills`}
          value={skills ?? profile.skills.join(", ")}
          maxLength={1200}
          aria-describedby={`${id}-skills-hint`}
          onChange={(event) => {
            change();
            setSkills(event.target.value);
          }}
        />
        <p id={`${id}-skills-hint`} className="text-xs leading-relaxed text-stone">Separate them with commas. A listed skill is shown to an employer as mentioned; your examples are what show how you used it.</p>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <Button variant="ghost" size="sm" onClick={() => setConfirming(true)} disabled={pending !== null} className="min-h-11 sm:min-h-8">
          <Trash2 aria-hidden /> Delete my career profile
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={discard} disabled={!dirty || pending !== null}>Discard changes</Button>
          <Button onClick={() => void save()} loading={pending === "save"} disabled={!dirty || pending !== null}>Save changes</Button>
        </div>
      </div>
      <p role="status" aria-live="polite" className={status?.tone === "failed" ? "mt-2 text-[13px] text-danger" : "mt-2 text-[13px] text-charcoal"}>
        {status?.text}
      </p>

      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Delete your career profile?"
        description="Every example and skill kept here is removed for good. Applications you've already sent keep what they included, and your next application starts empty."
      >
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirming(false)} disabled={pending !== null}>Keep it</Button>
          <Button variant="danger" loading={pending === "delete"} disabled={pending !== null} onClick={() => void remove()}>Delete profile</Button>
        </div>
      </Modal>
    </Card>
  );
}
