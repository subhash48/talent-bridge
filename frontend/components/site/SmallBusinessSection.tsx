import { Mic } from "lucide-react";
import Link from "next/link";

import { rule, Section } from "@/components/site/Section";
import { buttonStyles } from "@/components/ui/Button";
import { filled, list, text } from "@/lib/cms/shape";
import { enter, reveal } from "@/lib/motion";
import type { SmallBusinessPageContent } from "@/lib/cms/types";

// What a small business does with Simple Hire, in the order it happens.
const ACTIONS = [
  { label: "Post a job", text: "Describe the job the way you'd tell a friend. Simple Hire writes it up for you to check." },
  { label: "See who applied", text: "Each applicant comes with the reasons they fit what you asked for." },
  { label: "Contact the ones you like", text: "Send a message from Hirvello. You read it before it goes." },
  { label: "Set up an interview", text: "Pick a time that suits you and invite the candidate." },
];

const FACTS = ["$18/hour", "Evening shift", "Friday + Saturday", "2 openings"];

export const SMALL_BUSINESS_DEFAULTS = {
  eyebrow: "For small businesses",
  title: "Hiring shouldn't require learning recruiting software.",
  accent: "learning recruiting software.",
  intro:
    "Simple Hire is Hirvello for local shops, restaurants, cafes, warehouses and other small employers. Say what you need, typed or out loud. Hirvello prepares it, and nothing is posted or sent until you've seen it and said yes.",
  quote:
    "I need two workers for my restaurant. Evening shift, $18 an hour. They should have kitchen experience and be available Friday and Saturday.",
  draftLabel: "Ready to post",
  jobTitle: "Kitchen assistant",
  caption:
    "Then: “Show me 3 applicants with kitchen experience who are available Friday and Saturday.” Each one comes with the reasons they match, and you choose whom to contact.",
  primaryCtaLabel: "Start Simple Hire",
  secondaryCtaLabel: "Already using Simple Hire? Sign in",
};

/** Simple Hire: for shops, restaurants and other small employers who just want to post jobs and contact applicants. */
export function SmallBusinessSection({ content }: { content?: SmallBusinessPageContent | null }) {
  const actions = list(content?.steps, ACTIONS, (step) => filled(step.label) && filled(step.text), { min: 2, max: 6 });
  const facts = list(content?.example?.facts, FACTS, filled, { min: 1, max: 6 }).map((fact) => fact.trim());
  return (
    <Section
      level="h1"
      id="small-business"
      eyebrow={text(content?.eyebrow, SMALL_BUSINESS_DEFAULTS.eyebrow)}
      title={text(content?.title, SMALL_BUSINESS_DEFAULTS.title)}
      accent={SMALL_BUSINESS_DEFAULTS.accent}
      intro={text(content?.intro, SMALL_BUSINESS_DEFAULTS.intro)}
    >
      <div className="mt-14 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.1fr] lg:gap-12">
        <ol className={`self-start border-t ${rule}`}>
          {actions.map(({ label, text: line }, index) => (
            <li key={index} {...enter("rise", 3 + index)} className={`grid grid-cols-[2.25rem_1fr] border-b ${rule} py-5`}>
              <span aria-hidden className="pt-0.5 text-[0.875rem] font-medium text-brand-ink tabular-nums">
                0{index + 1}
              </span>
              <div>
                <p className="text-[1.125rem] font-medium tracking-[-0.015em] text-ink">{label?.trim()}</p>
                <p className="mt-1 text-[0.9375rem] leading-relaxed text-pretty text-charcoal">{line?.trim()}</p>
              </div>
            </li>
          ))}
        </ol>
        {/* The example plays out as it would: the owner speaks, then the draft arrives, its facts one by one. */}
        <figure {...enter("zoom", 4)} className="sky-card rounded-[24px] p-5 sm:p-7" aria-label="An example">
          <div {...enter("left", 6)} className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand">
              <Mic aria-hidden className="size-4" />
            </span>
            <blockquote className="rounded-[18px] rounded-tl-[6px] bg-overlay px-4 py-3 text-[0.9375rem] leading-relaxed text-charcoal ring-1 ring-ink/[0.06]">
              &ldquo;{text(content?.example?.quote, SMALL_BUSINESS_DEFAULTS.quote)}&rdquo;
            </blockquote>
          </div>
          <div {...enter("rise", 8)} className="mt-5 rounded-[18px] bg-overlay p-5 ring-1 ring-ink/[0.06]">
            <p className="text-[13px] font-medium text-brand-ink">{text(content?.example?.draftLabel, SMALL_BUSINESS_DEFAULTS.draftLabel)}</p>
            <p className="mt-1 text-lg font-medium tracking-[-0.015em] text-ink">{text(content?.example?.jobTitle, SMALL_BUSINESS_DEFAULTS.jobTitle)}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {facts.map((fact, index) => (
                <li key={fact} {...enter("zoom", 9 + index)} className="rounded-full bg-muted px-3 py-1 text-[13px] font-medium text-charcoal">
                  {fact}
                </li>
              ))}
            </ul>
            <div className="mt-4 flex gap-2" aria-hidden>
              <span className={buttonStyles({ size: "md", className: "pointer-events-none" })}>Post job</span>
              <span className={buttonStyles({ variant: "secondary", size: "md", className: "pointer-events-none" })}>
                Edit
              </span>
            </div>
          </div>
          <figcaption className="mt-4 text-[13px] leading-relaxed text-pretty text-stone">
            {text(content?.example?.caption, SMALL_BUSINESS_DEFAULTS.caption)}
          </figcaption>
        </figure>
      </div>
      <div className="mt-12 flex flex-wrap gap-3" {...reveal("rise")}>
        <Link href="/signup/business" className={buttonStyles({ size: "lg" })}>
          {text(content?.primaryCtaLabel, SMALL_BUSINESS_DEFAULTS.primaryCtaLabel)}
        </Link>
        <Link href="/login?as=business" className={buttonStyles({ variant: "ghost", size: "lg" })}>
          {text(content?.secondaryCtaLabel, SMALL_BUSINESS_DEFAULTS.secondaryCtaLabel)}
        </Link>
      </div>
    </Section>
  );
}
