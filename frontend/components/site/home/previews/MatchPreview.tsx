import { Check, Minus } from "lucide-react";

import { PreviewFrame } from "@/components/site/home/previews/PreviewFrame";

// What a made-up job asks for, and what a made-up résumé says about each: quoted when it's there, marked when not.
const CRITERIA: { need: string; evidence: string | null }[] = [
  { need: "OSHA 10 safety training", evidence: "“Completed OSHA 10, March 2025”" },
  { need: "Valid driver’s license", evidence: "“Texas Class C license”" },
  { need: "Hand and power tools", evidence: null },
];

/** Personal, step two: Career Copilot on a job, with the résumé's own words against each requirement. Never a score. */
export function MatchPreview() {
  return (
    <PreviewFrame
      label="Career Copilot on a job: each requirement beside what the résumé says about it in its own words, and one requirement the résumé doesn't show yet"
      tabs={["Job", "Copilot", "Prep"]}
      active="Copilot"
    >
      <p className="text-[1.1em] font-semibold tracking-[-0.01em]">What your résumé says</p>
      <p className="text-[0.84em] text-stone">Electrical Apprentice · Lone Star Electric</p>
      <ul className="mt-[0.6em] flex flex-col overflow-hidden rounded-[10px] border border-border bg-surface">
        {CRITERIA.map(({ need, evidence }) => (
          <li key={need} className="flex items-start gap-[0.65em] border-b border-border px-[0.8em] py-[0.55em] last:border-b-0">
            <span
              className={
                evidence
                  ? "mt-[0.1em] flex size-[1.3em] shrink-0 items-center justify-center rounded-full bg-accent text-on-brand"
                  : "mt-[0.1em] flex size-[1.3em] shrink-0 items-center justify-center rounded-full bg-muted text-faint ring-1 ring-border-strong"
              }
            >
              {evidence ? <Check className="size-[0.8em]" strokeWidth={3} /> : <Minus className="size-[0.8em]" strokeWidth={3} />}
            </span>
            <span className="min-w-0">
              <span className="block text-[0.92em] font-semibold">{need}</span>
              <span className="block text-[0.84em] leading-tight text-stone">{evidence ?? "Not on your résumé yet: worth adding if you have it"}</span>
            </span>
          </li>
        ))}
      </ul>
    </PreviewFrame>
  );
}
