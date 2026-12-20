/*
 * Meet Bobby's three sample conversations (components/site/home/MeetBobby.tsx): creating a job for a small business,
 * reviewing candidates for a recruiter, and exploring jobs for a candidate. Each is a request, Bobby's reply with
 * what he prepared, and the work behind it, ending on the step only a person can take. They are illustrative and the
 * page says so: no real records, listings or messages, and nothing in them is published, sent or applied for.
 */

export type ScenarioId = "create-job" | "review-candidates" | "explore-jobs";

export type ScenarioStep = { title: string; detail: string };

export type BobbyScenario = {
  id: ScenarioId;
  /** The tab: what it shows and who it's for. */
  tab: string;
  audience: string;
  /** What the person asks. */
  request: string;
  /** Bobby's reply. */
  reply: string;
  /** What Bobby prepared, shown as a card under his reply. */
  draft: { label: string; title: string; facts: string };
  /** The work behind the conversation. The last step always waits for a person. */
  steps: [ScenarioStep, ScenarioStep, ScenarioStep];
  /** The promise under the work: what never happens without the person. */
  control: string;
  /** The human checkpoint: what the person can do with the draft, and what that does in this example. */
  approval: { approve: string; decline: string; approved: ScenarioStep; declined: ScenarioStep };
};

export const BOBBY_SCENARIOS: readonly BobbyScenario[] = [
  {
    id: "create-job",
    tab: "Create a job",
    audience: "Small business",
    request: "I need a full-time barista for my café. Weekend availability is important.",
    reply: "I’ve prepared a job draft based on your requirements. Take a look and adjust anything before posting.",
    draft: { label: "Job draft · Ready for review", title: "Barista", facts: "Full-time · Weekend availability · On-site" },
    steps: [
      { title: "Understood your role", detail: "Full-time barista, weekend shifts" },
      { title: "Prepared the job draft", detail: "Responsibilities and requirements" },
      { title: "Waiting for your review", detail: "No job has been published" },
    ],
    control: "You stay in control. Nothing is published without your approval.",
    approval: {
      approve: "Approve draft",
      decline: "Keep editing",
      approved: { title: "Approved by you", detail: "In a real workspace, this is when the job would post" },
      declined: { title: "Back to you for edits", detail: "Still unpublished until you approve it" },
    },
  },
  {
    id: "review-candidates",
    tab: "Review candidates",
    audience: "Recruiters",
    request: "Who should I look at first for the Product Designer role?",
    reply: "Three applicants show the portfolio work and Figma experience you asked for. I’ve laid out the evidence for each, so you can decide who moves forward.",
    draft: { label: "Shortlist · Ready for review", title: "Product Designer", facts: "3 applicants · Evidence from résumés and portfolios" },
    steps: [
      { title: "Read the applications", detail: "Résumés and portfolios, against the role" },
      { title: "Gathered the evidence", detail: "Skills, work samples and experience" },
      { title: "Waiting for your decision", detail: "No one has been moved or contacted" },
    ],
    control: "You stay in control. No one is moved or contacted without your decision.",
    approval: {
      approve: "Invite to interview",
      decline: "Not yet",
      approved: { title: "Decided by you", detail: "In a real workspace, you’d review the invitation before it’s sent" },
      declined: { title: "Left as they are", detail: "No one has been moved or contacted" },
    },
  },
  {
    id: "explore-jobs",
    tab: "Explore jobs",
    audience: "Candidates",
    request: "Find electrical apprentice roles near Fort Worth.",
    reply: "I found three roles on employer career sites near Fort Worth and set what each asks for beside your résumé. Pick the ones worth your time.",
    draft: { label: "Roles · 3 to review", title: "Electrical Apprentice", facts: "Employer career sites · Within 25 miles · Posted this week" },
    steps: [
      { title: "Understood what you’re after", detail: "Electrical apprentice, near Fort Worth" },
      { title: "Gathered matching roles", detail: "Requirements beside your résumé" },
      { title: "Waiting for your choice", detail: "Nothing has been applied for" },
    ],
    control: "You stay in control. Bobby never applies for a job on your behalf.",
    approval: {
      approve: "Save this role",
      decline: "Not for me",
      approved: { title: "Saved by you", detail: "Bobby never applies on your behalf" },
      declined: { title: "Skipped", detail: "Bobby won’t show it again in this example" },
    },
  },
];

export function scenario(id: ScenarioId): BobbyScenario {
  return BOBBY_SCENARIOS.find((item) => item.id === id) ?? BOBBY_SCENARIOS[0];
}
