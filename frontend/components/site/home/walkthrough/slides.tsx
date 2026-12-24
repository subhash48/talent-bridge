import { Briefcase, Check, FileText, ListChecks, Mail, MessageSquare, Minus, Settings, Users } from "lucide-react";
import type { ReactNode } from "react";

import { AppWindow, WindowHeading, WindowRow, WindowTag, type WindowNavItem } from "@/components/site/home/walkthrough/AppWindow";
import type { ExperienceId } from "@/lib/experiences";

/*
 * The walkthrough's screens (How it works): three for the home page, following a candidate (roles, résumé match,
 * applications), and three for Business HQ, following an employer (a job draft, applicants' evidence, updates). Each
 * is a drawing with sample content, read out as one picture with a description; the section says it's illustrative.
 * The rows of a screen's list (data-build) build in one after another each time it comes on (globals.css).
 */

const CANDIDATE_NAV: readonly WindowNavItem[] = [
  { label: "Find jobs", icon: Briefcase },
  { label: "Résumé match", icon: FileText },
  { label: "Applications", icon: ListChecks },
  { label: "Messages", icon: MessageSquare },
];

const EMPLOYER_NAV: readonly WindowNavItem[] = [
  { label: "Jobs", icon: Briefcase },
  { label: "Applicants", icon: Users },
  { label: "Messages", icon: MessageSquare },
  { label: "Settings", icon: Settings },
];

export type Slide = { description: string; screen: ReactNode };

function Evidence({ ask, found, met }: { ask: string; found: string; met: boolean }) {
  return (
    <div className="flex items-center gap-3 border-b border-border py-2.5 last:border-0">
      <span className={met ? "grid size-5 shrink-0 place-items-center rounded-full bg-success/[0.12] text-success" : "grid size-5 shrink-0 place-items-center rounded-full bg-muted text-stone"}>
        {met ? <Check className="size-3" strokeWidth={2.6} /> : <Minus className="size-3" strokeWidth={2.6} />}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{ask}</span>
      <span className="max-w-[48%] truncate text-right text-[11px] text-stone">{found}</span>
    </div>
  );
}

const CANDIDATE_SLIDES: Slide[] = [
  {
    description: "A job feed titled Roles for you, with three sample roles: two from employer career sites and one saved.",
    screen: (
      <AppWindow nav={CANDIDATE_NAV} active="Find jobs">
        <WindowHeading label="Your job feed" title="Roles for you" line="Relevant opportunities, all in one place." />
        <div data-build className="mt-4 flex flex-col gap-2">
          <WindowRow initials="LS" title="Electrical Apprentice" line="Lone Star Electric · Fort Worth, TX" tag="Career site" />
          <WindowRow initials="AR" title="Firefighter Trainee" line="City of Arlington · Arlington, TX" tag="Career site" />
          <WindowRow initials="SA" title="Staff Accountant" line="Example opportunity · Dallas, TX" tag="Saved" tone="neutral" />
        </div>
      </AppWindow>
    ),
  },
  {
    description: "A résumé match for a sample Electrical Apprentice role: each requirement beside what the résumé shows, with no score.",
    screen: (
      <AppWindow nav={CANDIDATE_NAV} active="Résumé match">
        <WindowHeading label="Résumé match" title="Electrical Apprentice" line="What they ask for, beside your résumé. No scores." />
        <div data-build className="mt-3 rounded-[10px] border border-border bg-surface px-3">
          <Evidence ask="OSHA 10 training" found="Listed under Certifications" met />
          <Evidence ask="Hand and power tools" found="2 years of residential work" met />
          <Evidence ask="Valid driver’s license" found="Not mentioned in your résumé" met={false} />
        </div>
      </AppWindow>
    ),
  },
  {
    description: "A list of three sample applications, each with its stage and what happens next.",
    screen: (
      <AppWindow nav={CANDIDATE_NAV} active="Applications">
        <WindowHeading label="Your applications" title="Where things stand" line="Every application, with what happens next." />
        <div data-build className="mt-4 flex flex-col gap-2">
          <WindowRow initials="LS" title="Electrical Apprentice" line="Interview on Mon 17 · confirm your time" tag="Interview" />
          <WindowRow initials="AR" title="Firefighter Trainee" line="The team is reviewing applications" tag="In review" tone="caution" />
          <WindowRow initials="SA" title="Staff Accountant" line="Applied 2 days ago" tag="Applied" tone="neutral" />
        </div>
      </AppWindow>
    ),
  },
];

const EMPLOYER_SLIDES: Slide[] = [
  {
    description: "A sample job draft for a weekend cashier, written from one sentence and waiting for the owner's approval before it posts.",
    screen: (
      <AppWindow nav={EMPLOYER_NAV} active="Jobs">
        <WindowHeading label="Job draft · Ready for review" title="Weekend cashier" line="Written from: “cashier, $16 an hour, weekends”." />
        <div data-build className="mt-3 rounded-[10px] border border-border bg-surface p-3">
          <p className="text-[11px] text-stone">Part-time · Saturdays and Sundays · $16 an hour · On-site</p>
          <ul className="mt-2 flex flex-col gap-1 text-[11.5px] text-charcoal">
            <li>· Greet customers and take payments</li>
            <li>· Keep the front of the shop tidy</li>
          </ul>
          <div className="mt-3 flex items-center gap-2">
            <span className="rounded-full bg-brand px-3 py-1.5 text-[11px] font-medium text-on-brand">Post job</span>
            <span className="rounded-full border border-border-strong px-3 py-1.5 text-[11px] text-ink">Edit</span>
            <span className="ml-auto text-[10.5px] text-stone">Nothing posts until you approve</span>
          </div>
        </div>
      </AppWindow>
    ),
  },
  {
    description: "Three sample applicants for the weekend cashier job, each with the evidence for weekend availability and customer service.",
    screen: (
      <AppWindow nav={EMPLOYER_NAV} active="Applicants">
        <WindowHeading label="Applicants · Weekend cashier" title="See the real ones" line="Evidence from each applicant’s own words." />
        <div data-build className="mt-3 flex flex-col gap-2">
          {[
            { initials: "MA", name: "Applicant A", weekends: true, service: true },
            { initials: "JO", name: "Applicant B", weekends: true, service: false },
            { initials: "AM", name: "Applicant C", weekends: false, service: true },
          ].map((row) => (
            <div key={row.name} className="flex items-center gap-3 rounded-[10px] border border-border bg-surface px-3 py-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-accent-soft/80 text-[10.5px] font-medium text-brand-ink">{row.initials}</span>
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">{row.name}</span>
              <WindowTag tone={row.weekends ? "success" : "neutral"}>{row.weekends ? "✓ Weekends" : "– Weekends"}</WindowTag>
              <span className="hidden @[26rem]:inline">
                <WindowTag tone={row.service ? "success" : "neutral"}>{row.service ? "✓ Customer service" : "– Customer service"}</WindowTag>
              </span>
            </div>
          ))}
        </div>
      </AppWindow>
    ),
  },
  {
    description: "A sample update to an applicant, drafted by Bobby and waiting for the employer to approve it before it is sent.",
    screen: (
      <AppWindow nav={EMPLOYER_NAV} active="Messages">
        <WindowHeading label="Drafted update · Waiting for you" title="Keep everyone informed" line="Updates are drafted at each stage. You send them." />
        <div data-build className="mt-3 rounded-[10px] border border-border bg-surface p-3">
          <p className="flex items-center gap-1.5 text-[11px] text-stone">
            <Mail className="size-3" aria-hidden /> To Applicant A · Weekend cashier
          </p>
          <p className="mt-2 text-[12px] leading-relaxed text-ink">
            Thanks for applying. We’d like to meet you this week. Does Tuesday afternoon work?
          </p>
          <div className="mt-3 flex items-center gap-2">
            <span className="rounded-full bg-brand px-3 py-1.5 text-[11px] font-medium text-on-brand">Approve and send</span>
            <span className="rounded-full border border-border-strong px-3 py-1.5 text-[11px] text-ink">Edit</span>
          </div>
        </div>
      </AppWindow>
    ),
  },
];

export const WALKTHROUGH_SLIDES: Record<ExperienceId, Slide[]> = { personal: CANDIDATE_SLIDES, business: EMPLOYER_SLIDES };
