"use client";

import { useCallback, useId, useState } from "react";

import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api";
import { guidedSetting, setGuided } from "@/services/evidence";

type Props = {
  jobId: string;
  /** The approved criteria's version: the setting is read again when it changes. */
  criteriaVersion: number | null;
  onChanged: () => void;
};

/**
 * One job's switch for applications made by describing experience (a short recording, a voice note or a written
 * answer) beside the résumé form. It appears only where the feature is switched on for this Hirvello, and it can
 * be turned on only once the job's criteria are approved, so every applicant is read against the same ones.
 */
export function GuidedSwitch({ jobId, criteriaVersion, onChanged }: Props) {
  const id = useId();
  const toast = useToast();
  // criteriaVersion is part of the key on purpose: approving criteria is what makes the switch usable.
  const load = useCallback(() => guidedSetting(jobId).then((setting) => ({ ...setting, criteriaVersion })), [jobId, criteriaVersion]);
  const query = useLiveQuery(load, { intervalMs: 5 * 60_000 });
  const [pending, setPending] = useState(false);
  const setting = query.data;
  if (!setting?.available) return null;

  async function toggle() {
    if (pending || !setting) return;
    setPending(true);
    try {
      const next = await setGuided(jobId, !setting.enabled);
      query.setData(() => ({ ...next, criteriaVersion }));
      toast({
        title: next.enabled ? "Applicants can now describe their experience" : "Back to résumé applications only",
        description: next.enabled ? "They choose a short video, a voice recording or a written answer. A résumé stays possible." : "Applications already made this way are kept.",
        tone: "success",
      });
      onChanged();
    } catch (error) {
      toast({ title: "That didn't work", description: errorMessage(error), tone: "error" });
    } finally {
      setPending(false);
    }
  }

  const blocked = !setting.criteriaApproved && !setting.enabled;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        role="switch"
        id={`${id}-switch`}
        aria-checked={setting.enabled}
        aria-describedby={`${id}-hint`}
        aria-busy={pending || undefined}
        // While it saves, the switch stays focusable (a disabled control drops the keyboard's focus); toggle()
        // ignores a second press.
        aria-disabled={pending || undefined}
        disabled={blocked}
        onClick={() => void toggle()}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 before:absolute before:-inset-2.5 before:content-[''] disabled:opacity-50 aria-disabled:opacity-70",
          // Off is still 3:1 against the page, as a control's state must be.
          setting.enabled ? "bg-brand" : "bg-stone",
        )}
      >
        <span aria-hidden className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-surface-raised shadow-soft transition-transform duration-150", setting.enabled && "translate-x-5")} />
      </button>
      <label htmlFor={`${id}-switch`} className="text-[13px] font-medium text-ink">Applicants can describe their experience</label>
      <p id={`${id}-hint`} className="text-[12.5px] text-stone">
        {blocked ? "Approve this job's criteria first." : setting.enabled ? "On: a short video, a voice recording or a written answer, beside the résumé form." : "Off: résumé applications only."}
      </p>
    </div>
  );
}
