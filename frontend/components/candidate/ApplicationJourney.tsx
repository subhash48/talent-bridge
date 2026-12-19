import { Check, Minus } from "lucide-react";
import { useId } from "react";

import styles from "@/components/candidate/journey.module.css";
import { panelLabel } from "@/components/site/SectionIntro";
import { formatDate } from "@/lib/format";
import { journeyFor, type Journey, type JourneyMilestone, type JourneyPart } from "@/lib/journey";
import { cn } from "@/lib/utils";
import type { CandidateApplication } from "@/types/portal";

type ApplicationJourneyProps = {
  application: Pick<CandidateApplication, "stage" | "status" | "stageLabel" | "steps">;
  /** The applications list knows outright when the candidate withdrew. */
  withdrawn?: boolean;
  /** When each milestone was reached, and a line on how the figure works: for the application's own page. */
  showDates?: boolean;
  headingLevel?: "h2" | "h3";
  className?: string;
};

/**
 * Hirvello's Application Journey. The figure on the left builds itself as the application moves (applying draws the
 * head, review the arms, an interview the legs) and a decision completes it, whichever way it went, because a
 * candidate who has an answer has finished the journey. A withdrawn or closed application stops where it got to.
 * The figure is decoration: the heading, the sentence and the four milestones beside it say the same in words.
 */
export function ApplicationJourney({ application, withdrawn, showDates = false, headingLevel = "h3", className }: ApplicationJourneyProps) {
  const journey = journeyFor({ ...application, withdrawn });
  const titleId = useId();
  const Heading = headingLevel;

  return (
    <section aria-labelledby={titleId} className={cn("grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-7", className)}>
      <JourneyFigure journey={journey} className="h-[9.5rem] w-[8.5rem] sm:h-[10.5rem] sm:w-[9.5rem]" />
      <div className="min-w-0">
        <p className={cn(panelLabel, "text-stone")}>Application journey</p>
        <Heading id={titleId} className="mt-2.5 text-[1.5rem] leading-tight font-medium tracking-[-0.03em] text-ink">
          {journey.title}
        </Heading>
        <p className="mt-1.5 max-w-[46ch] text-[0.9375rem] leading-relaxed text-pretty text-charcoal">{journey.summary}</p>
        <ol aria-label="Journey milestones" className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
          {journey.milestones.map((milestone) => (
            <Milestone key={milestone.part} milestone={milestone} journey={journey} showDate={showDates} />
          ))}
        </ol>
        {showDates && (
          <p className="mt-5 text-xs leading-relaxed text-faint">
            The figure builds as you go: a head when you apply, arms in review, legs at the interview, and it&rsquo;s
            complete when you have a decision.
          </p>
        )}
      </div>
    </section>
  );
}

/** A done milestone's tick takes the figure's colour, and an offer or a hire marks the decision in green. */
function doneColour({ outcome }: Journey, decision: boolean): string {
  if (outcome === "withdrawn" || outcome === "closed") return "bg-faint";
  if (outcome === "not_selected") return "bg-stone";
  return decision ? "bg-success" : "bg-brand";
}

const STATE_WORDS: Record<JourneyMilestone["state"], string> = {
  done: "done",
  current: "where it is now",
  upcoming: "still to come",
  skipped: "not reached",
  stopped: "ended here",
};

function Milestone({ milestone, journey, showDate }: { milestone: JourneyMilestone; journey: Journey; showDate: boolean }) {
  const { state, label, reachedAt, part } = milestone;
  const decision = part === "complete";
  return (
    <li aria-current={state === "current" ? "step" : undefined} className="flex items-start gap-2.5">
      <span className="mt-px flex size-5 shrink-0 items-center justify-center">
        {state === "done" ? (
          <span className={cn("flex size-5 items-center justify-center rounded-full text-on-brand", doneColour(journey, decision))}>
            <Check aria-hidden className="size-3" strokeWidth={3.5} />
          </span>
        ) : state === "current" ? (
          <span className="flex size-5 items-center justify-center rounded-full bg-surface ring-2 ring-brand-ink">
            <span className="size-2 rounded-full bg-brand" />
          </span>
        ) : state === "stopped" ? (
          <span className="flex size-5 items-center justify-center rounded-full bg-ink/[0.08] text-stone ring-1 ring-ink/20">
            <Minus aria-hidden className="size-3" strokeWidth={3} />
          </span>
        ) : (
          <span className={cn("size-3.5 rounded-full ring-1", state === "skipped" ? "ring-ink/15" : "bg-surface ring-ink/25")} />
        )}
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            "block text-[13px] leading-snug",
            state === "current" || (decision && state !== "upcoming") ? "font-medium text-ink" : state === "done" ? "text-charcoal" : "text-faint",
          )}
        >
          {label}
          <span className="sr-only"> ({STATE_WORDS[state]})</span>
        </span>
        {showDate && (
          <span className="mt-0.5 block text-xs text-faint tabular-nums" suppressHydrationWarning>
            {reachedAt ? formatDate(reachedAt) : state === "skipped" ? "Not reached" : "—"}
          </span>
        )}
      </span>
    </li>
  );
}

/**
 * The figure, in a small panel of mist. Drawn parts are solid; in an application still in progress the parts to come
 * are a faint dotted outline, and the part being worked on now draws itself in. Teal while in progress or after an
 * offer, slate once a decision went the other way, and paler still when the journey stopped without one.
 */
export function JourneyFigure({ journey, className }: { journey: Journey; className?: string }) {
  const { outcome, drawn, current } = journey;
  const complete = drawn === 4;
  const positive = outcome === "offer" || outcome === "hired";
  const tone =
    outcome === "not_selected" ? "stroke-stone" : outcome === "withdrawn" || outcome === "closed" ? "stroke-faint" : "stroke-brand-ink";

  // Each part: drawn (solid), being drawn now, still to come (dotted, in progress only) or not shown. Only the part
  // being drawn measures its length as 1, for the draw-in; the dotted outline's dashes are in the drawing's own units.
  const part = (name: JourneyPart, index: number) => {
    if (index < drawn) return name === current ? { pathLength: 1, className: cn(tone, styles.draw) } : { className: tone };
    return { className: outcome === "in_progress" ? cn("stroke-ink/20", styles.ghost) : "hidden" };
  };

  return (
    <div aria-hidden className={cn("relative shrink-0 rounded-[20px] bg-mist ring-1 ring-ink/[0.06]", className)}>
      <svg viewBox="0 0 120 140" fill="none" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" className="absolute inset-0 size-full p-3">
        {complete && <ellipse cx="60" cy="129" rx="28" ry="3.5" className="fill-ink/10" stroke="none" />}
        <circle cx="60" cy="30" r="15" {...part("head", 0)} />
        <path d="M60 45 V92" {...part("arms", 1)} />
        <path d={complete && positive ? "M38 38 L60 60 L82 38" : "M38 80 L60 60 L82 80"} {...part("arms", 1)} />
        <path d="M44 125 L60 92 L76 125" {...part("legs", 2)} />
        {complete && (
          <g className={tone} strokeWidth={2.5}>
            <circle cx="54.5" cy="28" r="0.6" />
            <circle cx="65.5" cy="28" r="0.6" />
            <path d={positive ? "M54 34.5 Q60 39.5 66 34.5" : "M55 35.5 H65"} />
          </g>
        )}
        {complete && (
          <g className={styles.badge}>
            <circle cx="96" cy="22" r="10" className={positive ? "fill-success" : "fill-stone"} stroke="none" />
            {positive ? (
              <path d="M91.5 22.2 L94.8 25.4 L100.6 19" className="stroke-on-brand" strokeWidth={2.6} />
            ) : (
              <path d="M92 22 H100" className="stroke-on-brand" strokeWidth={2.6} />
            )}
          </g>
        )}
      </svg>
    </div>
  );
}
