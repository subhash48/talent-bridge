import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { EvidenceSection } from "@/components/site/evidence/EvidenceSection";
import { NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { Section, subheading } from "@/components/site/Section";
import { buttonStyles } from "@/components/ui/Button";
import { loginPath } from "@/lib/auth";
import { DEMO_BOOKING_URL } from "@/lib/booking";
import { enter, reveal } from "@/lib/motion";
import { filled, list, text } from "@/lib/cms/shape";
import { RECRUITER_EVIDENCE_DEFAULTS } from "@/lib/evidence-demo";
import type { RecruitersPageContent } from "@/lib/cms/types";

// The workspace in three parts, each a short list: the pipeline itself, keeping candidates informed, and the help
// around both. Plain rows rather than a wall of icon tiles.
type Group = { title: string; items: { name: string; text: string }[] };

const GROUPS: Group[] = [
  {
    title: "Your pipeline",
    items: [
      { name: "Candidates by job and stage", text: "Every application in one pipeline, with filters you can share with your team." },
      { name: "Jobs", text: "Draft a job with the assistant, read it over, and open it on the Hirvello job board." },
      { name: "Interviews", text: "Propose times, book the interview and remind the candidate to confirm." },
    ],
  },
  {
    title: "Nobody left waiting",
    items: [
      { name: "Who's waiting on you", text: "Today lists the stage change nobody mentioned and the question with no reply." },
      { name: "Your own response times", text: "Decide how long a candidate may wait for news, rule by rule, and see who's past it." },
      { name: "Updates for the people you pick", text: "One message each, written from that candidate's own application, for you to approve." },
    ],
  },
  {
    title: "Help along the way",
    items: [
      { name: "An assistant you can talk to", text: "Ask in your own words, typed or spoken. It drafts and searches; nothing happens until you say yes." },
      { name: "A portal for candidates", text: "They follow their application, messages, interviews and preparation without having to email you." },
      { name: "Analytics", text: "Time between updates, messages still unanswered, and how often your team keeps to its rules." },
    ],
  },
];

export const RECRUITERS_DEFAULTS = {
  eyebrow: "For recruiters",
  title: "A workspace that keeps every candidate informed.",
  accent: "every candidate informed.",
  intro:
    "For recruiting teams and growing companies: your pipeline, and the conversations that go with it, so no candidate waits weeks without a word. Matching only uses criteria about the job that you choose, always shows its reasons, and never gives anyone a score.",
  primaryCtaLabel: "Book a demo",
  secondaryCtaLabel: "Existing customer? Sign in",
};

// How a recruiting team gets its workspace: never by signing itself up.
const ONBOARDING_STEPS = [
  { title: "Book a demo", text: "A call with the Hirvello team about how you hire." },
  { title: "We verify your organization", text: "Recruiter workspaces are for verified organizations only." },
  { title: "We set up your workspace", text: "Then invite your team, each by their work email." },
  { title: "Your team signs in", text: "With Google or email, straight into your workspace." },
];

/** The editor's groups, each with its usable items, when there are one to four of them; else the built-in three. */
function groupsFrom(content?: RecruitersPageContent | null): Group[] {
  const groups = (content?.groups ?? []).map((group) => ({
    title: group?.title?.trim() ?? "",
    items: (group?.items ?? [])
      .filter((item) => filled(item?.name) && filled(item?.text))
      .map((item) => ({ name: item.name!.trim(), text: item.text!.trim() })),
  }));
  return list(groups, GROUPS, (group) => filled(group.title) && group.items.length > 0 && group.items.length <= 8, { min: 1, max: 4 });
}

/** The full recruiting workspace, for recruiting teams and growing companies. */
export function RecruitersSection({ content }: { content?: RecruitersPageContent | null }) {
  const groups = groupsFrom(content);
  return (
    <Section
      level="h1"
      id="recruiters"
      eyebrow={text(content?.eyebrow, RECRUITERS_DEFAULTS.eyebrow)}
      title={text(content?.title, RECRUITERS_DEFAULTS.title)}
      accent={RECRUITERS_DEFAULTS.accent}
      intro={text(content?.intro, RECRUITERS_DEFAULTS.intro)}
    >
      <div className="mt-14 grid grid-cols-1 gap-10 lg:grid-cols-3 lg:gap-10">
        {groups.map(({ title, items }, index) => (
          <section key={title} aria-labelledby={`recruiters-group-${index}`} {...enter("rise", 3 + index)}>
            <h2 id={`recruiters-group-${index}`} className={`border-b border-ink/[0.16] pb-3 ${subheading}`}>
              {title}
            </h2>
            <dl className="divide-y divide-ink/[0.09]">
              {items.map(({ name, text }) => (
                <div key={name} className="py-4">
                  <dt className="text-[1rem] font-medium text-ink">{name}</dt>
                  <dd className="mt-1 text-[0.9375rem] leading-relaxed text-pretty text-charcoal">{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {/* The evidence demo, as the Studio writes it, unless the team hid it there. */}
      {content?.evidence?.hidden !== true && (
        <EvidenceSection inset id="recruiters-evidence" content={content?.evidence} defaults={RECRUITER_EVIDENCE_DEFAULTS} className="mt-20 border-t border-ink/[0.16] pt-12 sm:mt-24" />
      )}
      <section aria-labelledby="recruiters-onboarding" className="mt-16 border-t border-ink/[0.16] pt-8">
        <h2 id="recruiters-onboarding" {...reveal("rise")} className={subheading}>
          How your team gets started
        </h2>
        {/* The four steps in order, each number arriving just before its words. */}
        <ol className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {ONBOARDING_STEPS.map((step, index) => (
            <li key={step.title} {...reveal("rise", 1 + index)} className="flex gap-3">
              <span
                {...reveal("zoom", 1 + index)}
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold text-brand-ink"
              >
                {index + 1}
              </span>
              <span>
                <span className="block text-[1rem] font-medium text-ink">{step.title}</span>
                <span className="mt-1 block text-[0.9375rem] leading-relaxed text-charcoal">{step.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <div className="mt-12 flex flex-wrap gap-3" data-testid="recruiters-cta" {...reveal("rise")}>
        <a href={DEMO_BOOKING_URL} {...NEW_TAB} className={buttonStyles({ size: "lg" })}>
          {text(content?.primaryCtaLabel, RECRUITERS_DEFAULTS.primaryCtaLabel)}
          <ArrowUpRight aria-hidden />
          <span className="sr-only">{NEW_TAB_NOTE}</span>
        </a>
        <Link href={loginPath({ audience: "recruiter" })} className={buttonStyles({ variant: "secondary", size: "lg" })}>
          {text(content?.secondaryCtaLabel, RECRUITERS_DEFAULTS.secondaryCtaLabel)}
        </Link>
      </div>
    </Section>
  );
}
