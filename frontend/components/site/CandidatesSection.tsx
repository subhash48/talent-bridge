import { Search } from "lucide-react";
import Link from "next/link";

import { JOBS_LINK } from "@/components/site/nav";
import { rule, Section } from "@/components/site/Section";
import { buttonStyles } from "@/components/ui/Button";
import { filled, list, text } from "@/lib/cms/shape";
import { enter, reveal } from "@/lib/motion";
import type { CandidatesPageContent } from "@/lib/cms/types";

// What a candidate finds in the portal, as plain lines.
const FEATURES = [
  "Where each application stands",
  "What happens next, and when",
  "Messages from the hiring team",
  "Interviews you can confirm",
  "Help preparing for each interview",
  "About each company",
  "An assistant for your preparation",
  "Every application in one account",
];

// An example, not real employers or roles: what one account looks like with three applications.
const APPLICATIONS = [
  { company: "Harbor Street Dental", role: "Front desk coordinator", stage: "Interview" },
  { company: "Kestrel Freight", role: "Dispatch planner", stage: "Applied" },
  { company: "Juniper & Rye", role: "Line cook", stage: "Screening" },
];

export const CANDIDATES_DEFAULTS = {
  eyebrow: "For candidates",
  title: "Know where every application stands.",
  accent: "every application stands.",
  intro:
    "Apply to a role on the Hirvello job board, or create your account first. Either way, everything about your applications is in one portal: where you stand, what happens next, and how to prepare.",
  exampleTitle: "My applications",
  exampleCaption: "An example account. Apply to another company with the same email and it joins the same account.",
  primaryCtaLabel: "Create a candidate account",
  secondaryCtaLabel: "Browse jobs",
  tertiaryCtaLabel: "Already applied? Sign in",
};

/** The candidate portal, and the ways in: an account first, or a role on the job board first. */
export function CandidatesSection({ content }: { content?: CandidatesPageContent | null }) {
  const features = list(content?.features, FEATURES, filled, { min: 2, max: 12 }).map((label) => label.trim());
  const applications = list(
    content?.example?.applications,
    APPLICATIONS,
    (application) => filled(application.company) && filled(application.role) && filled(application.stage),
    { min: 1, max: 5 },
  );
  return (
    <Section
      level="h1"
      id="candidates"
      eyebrow={text(content?.eyebrow, CANDIDATES_DEFAULTS.eyebrow)}
      title={text(content?.title, CANDIDATES_DEFAULTS.title)}
      accent={CANDIDATES_DEFAULTS.accent}
      intro={text(content?.intro, CANDIDATES_DEFAULTS.intro)}
    >
      <div className="mt-14 grid grid-cols-1 gap-12 lg:grid-cols-[1.3fr_1fr]">
        <ul className={`grid grid-cols-1 content-start border-t ${rule} sm:grid-cols-2 sm:gap-x-10`}>
          {features.map((label, index) => (
            <li key={label} {...enter("rise", 3 + index)} className={`flex items-center gap-3 border-b ${rule} py-4 text-[1rem] text-ink`}>
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-brand-ink" />
              {label}
            </li>
          ))}
        </ul>
        {/* The example comes in with the page, then its applications one after another, as a list fills in. */}
        <figure {...enter("zoom", 4)} className="sky-card self-start rounded-[24px] p-5 sm:p-6">
          <p className="text-[0.875rem] font-medium text-ink">{text(content?.example?.title, CANDIDATES_DEFAULTS.exampleTitle)}</p>
          <ul className="mt-3 flex flex-col gap-2">
            {applications.map((application, index) => (
              <li
                key={index}
                {...enter("rise", 6 + index)}
                className="flex items-center justify-between gap-3 rounded-[14px] bg-overlay px-4 py-3 ring-1 ring-ink/[0.06]"
              >
                <span className="min-w-0 text-sm text-charcoal">
                  <span className="block font-medium text-ink">{application.company}</span>
                  {application.role}
                </span>
                <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-brand-ink">
                  {application.stage}
                </span>
              </li>
            ))}
          </ul>
          <figcaption className="mt-3 text-[13px] leading-relaxed text-stone">
            {text(content?.example?.caption, CANDIDATES_DEFAULTS.exampleCaption)}
          </figcaption>
        </figure>
      </div>
      <div className="mt-12 flex flex-wrap gap-3" {...reveal("rise")}>
        <Link href="/signup" className={buttonStyles({ size: "lg" })}>
          {text(content?.primaryCtaLabel, CANDIDATES_DEFAULTS.primaryCtaLabel)}
        </Link>
        <Link href={JOBS_LINK.href} className={buttonStyles({ variant: "secondary", size: "lg" })}>
          <Search aria-hidden className="text-brand-ink" />
          {text(content?.secondaryCtaLabel, CANDIDATES_DEFAULTS.secondaryCtaLabel)}
        </Link>
        <Link href="/login?as=candidate" className={buttonStyles({ variant: "ghost", size: "lg", className: "text-ink" })}>
          {text(content?.tertiaryCtaLabel, CANDIDATES_DEFAULTS.tertiaryCtaLabel)}
        </Link>
      </div>
    </Section>
  );
}
