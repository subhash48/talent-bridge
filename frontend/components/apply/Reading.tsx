import { Check, LoaderCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Draft } from "@/types/intake";

/**
 * While the answer is being read. The work carries on if the page is closed, and the page picks it up again when it
 * is opened, so there is nothing to wait here for.
 */
export function Reading({ draft }: { draft: Draft }) {
  const recorded = draft.method !== "text" && !draft.answerText;
  const steps = [
    ...(recorded ? [{ label: "Turning your recording into text", done: draft.processing !== "transcribing" }] : []),
    { label: "Finding the work examples you described", done: false, waiting: draft.processing === "transcribing" },
  ];
  return (
    <div className="flex flex-col gap-4" role="status" aria-live="polite">
      <ol className="flex flex-col gap-2.5">
        {steps.map((step) => (
          <li key={step.label} className={cn("flex items-center gap-2.5 text-sm", step.waiting ? "text-stone" : "text-ink")}>
            {step.done ? (
              <Check aria-hidden className="size-4 shrink-0 text-success" />
            ) : step.waiting ? (
              <span aria-hidden className="size-4 shrink-0 rounded-full border border-border-strong" />
            ) : (
              <LoaderCircle aria-hidden className="size-4 shrink-0 text-brand-ink motion-safe:animate-spin" />
            )}
            {step.label}
            <span className="sr-only">{step.done ? ": done" : step.waiting ? ": next" : ": in progress"}</span>
          </li>
        ))}
      </ol>
      <p className="text-[13px] leading-relaxed text-charcoal">
        This usually takes less than a minute. You can leave this page: your application is saved and will be waiting when you come back.
      </p>
    </div>
  );
}
