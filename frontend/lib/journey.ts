import type { ApiStage } from "@/types/api";
import type { ApplicationStatus, ApplicationStep } from "@/types/portal";

// The Application Journey: a candidate's application drawn as a small figure that builds itself as the application
// moves, the reverse of a game of hangman. Applying draws the head, review the arms, an interview the legs, and a
// decision completes the figure. Everything here comes from the application's real stage, status and steps (the
// backend's candidate_visibility.build_steps); nothing is guessed. The words beside the figure always say the same
// thing in text, so the drawing is never the only way to know where you stand.

/** The figure's parts, in the order they're drawn. */
export const JOURNEY_PARTS = ["head", "arms", "legs", "complete"] as const;
export type JourneyPart = (typeof JOURNEY_PARTS)[number];

/**
 * How the journey stands. in_progress: the hiring team is still working on it. offer and hired: a decision in the
 * candidate's favour. not_selected: a decision, not in their favour. withdrawn: the candidate stopped it. closed: it
 * ended without a decision (the role closed, or the team closed it for another reason).
 */
export type JourneyOutcome = "in_progress" | "offer" | "hired" | "not_selected" | "withdrawn" | "closed";

/**
 * One milestone beside the figure. done: reached and passed. current: where it is now. upcoming: still ahead. skipped:
 * never reached, because a decision came first or the journey ended. stopped: where a withdrawn or closed journey ended
 * instead of a decision.
 */
export type MilestoneState = "done" | "current" | "upcoming" | "skipped" | "stopped";

export type JourneyMilestone = {
  part: JourneyPart;
  label: string;
  state: MilestoneState;
  /** When it was reached, if the application's history says. */
  reachedAt: string | null;
};

export type Journey = {
  outcome: JourneyOutcome;
  /** How many of the four parts are drawn (0 to 4). A decision draws all four. */
  drawn: number;
  /** The part being worked on now, drawn in teal and, motion allowing, drawn in as you look. In progress only. */
  current: JourneyPart | null;
  /** One or two words: "In review", "Offer made", "Not selected", "Withdrawn"... */
  title: string;
  /** One sentence in plain words. */
  summary: string;
  milestones: JourneyMilestone[];
};

export type JourneyInput = {
  stage: ApiStage;
  status: ApplicationStatus;
  /** The backend's label for the candidate: a stage, "Hired", "Withdrawn", "Role closed", "Closed"... */
  stageLabel: string;
  steps: ApplicationStep[];
  /** From the applications list, where it's known. The detail view knows it by its label. */
  withdrawn?: boolean;
};

const MILESTONE_LABELS: Record<JourneyPart, string> = { head: "Applied", arms: "In review", legs: "Interview", complete: "Decision" };

// The backend's five steps, as the journey's four milestones: Offer and Hired are both the decision.
const STEP_PART: Partial<Record<ApiStage, JourneyPart>> = { sourced: "head", screening: "arms", interview: "legs", offer: "complete", hired: "complete" };

/** Where an application's journey stands, from its real stage, status and steps. */
export function journeyFor({ stage, status, stageLabel, steps, withdrawn }: JourneyInput): Journey {
  // How far it really got: the last of the steps that's been reached (a closed application's steps stop there).
  const reached = steps.filter((step) => step.state !== "upcoming");
  const last = reached.at(-1)?.stage ?? "sourced";
  const reachedIndex = JOURNEY_PARTS.indexOf(STEP_PART[last] ?? "head");
  const date = (part: JourneyPart) =>
    steps.filter((step) => STEP_PART[step.stage] === part && step.state !== "upcoming").at(-1)?.reachedAt ?? null;

  const outcome = outcomeOf({ stage, status, stageLabel, withdrawn });
  const decided = outcome === "offer" || outcome === "hired" || outcome === "not_selected";
  const ended = outcome === "withdrawn" || outcome === "closed";

  const milestones = JOURNEY_PARTS.map((part, index): JourneyMilestone => {
    let state: MilestoneState;
    if (part === "complete") {
      state = decided ? "done" : ended ? "stopped" : "upcoming";
    } else if (index < reachedIndex || (index === reachedIndex && (decided || ended))) {
      state = "done";
    } else if (index === reachedIndex) {
      state = "current";
    } else {
      // Only a journey still under way has anything to come.
      state = decided || ended ? "skipped" : "upcoming";
    }
    const label = part === "complete" ? decisionLabel(outcome, stageLabel) : MILESTONE_LABELS[part];
    return { part, label, state, reachedAt: state === "done" || state === "current" ? date(part) : null };
  });

  const current = outcome === "in_progress" ? (JOURNEY_PARTS[reachedIndex] ?? null) : null;
  return {
    outcome,
    drawn: decided ? 4 : Math.min(reachedIndex + 1, 3),
    current,
    title: titleOf(outcome, current, stageLabel),
    summary: summaryOf(outcome, current),
    milestones,
  };
}

function outcomeOf({ stage, status, stageLabel, withdrawn }: Omit<JourneyInput, "steps">): JourneyOutcome {
  if (stage === "hired") return "hired";
  if (stage === "rejected" || status === "no_longer_considered") return "not_selected";
  if (withdrawn || (status === "inactive" && stageLabel.trim().toLowerCase() === "withdrawn")) return "withdrawn";
  if (status === "inactive") return "closed";
  if (stage === "offer") return "offer";
  return "in_progress";
}

function decisionLabel(outcome: JourneyOutcome, stageLabel: string): string {
  switch (outcome) {
    case "offer":
      return "Offer made";
    case "hired":
      return "Hired";
    case "not_selected":
      return "Not selected";
    case "withdrawn":
      return "Withdrawn";
    case "closed":
      return stageLabel.trim() || "Closed";
    default:
      return MILESTONE_LABELS.complete;
  }
}

function titleOf(outcome: JourneyOutcome, current: JourneyPart | null, stageLabel: string): string {
  if (outcome === "in_progress") return current === "head" ? "Applied" : MILESTONE_LABELS[current ?? "head"];
  return decisionLabel(outcome, stageLabel);
}

function summaryOf(outcome: JourneyOutcome, current: JourneyPart | null): string {
  switch (outcome) {
    case "offer":
      return "The hiring team has made you an offer. The decision is yours now.";
    case "hired":
      return "You got the job. Your journey is complete.";
    case "not_selected":
      return "The hiring team has made its decision, and it isn’t moving forward this time. You have your answer.";
    case "withdrawn":
      return "You withdrew this application, so its journey stops here.";
    case "closed":
      return "This application closed before a decision was made.";
    default:
      return current === "legs"
        ? "You’re at the interview stage. The decision comes next."
        : current === "arms"
          ? "The hiring team is reviewing your application."
          : "Your application is in. Review comes next.";
  }
}
