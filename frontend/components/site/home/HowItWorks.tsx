import type { ComponentType } from "react";

import { HomeSection } from "@/components/site/home/HomeSection";
import { EvidencePreview } from "@/components/site/home/previews/EvidencePreview";
import { JobBriefPreview } from "@/components/site/home/previews/JobBriefPreview";
import { MatchPreview } from "@/components/site/home/previews/MatchPreview";
import { RolesPreview } from "@/components/site/home/previews/RolesPreview";
import { UpdatesPreview } from "@/components/site/home/previews/UpdatesPreview";
import { filled, list, text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import type { ExperienceId } from "@/lib/experiences";

type Step = { title: string; text: string; Preview: ComponentType };

// Three steps for each experience, in the order they happen, each shown on the screen where it happens.
const SECTIONS: Record<ExperienceId, { title: string; intro: string; steps: Step[] }> = {
  personal: {
    title: "Less searching. More hearing back.",
    intro: "Bobby keeps an eye on employers’ own career sites, reads each job against your résumé and keeps every application in one place.",
    steps: [
      { title: "Roles worth a look", text: "Jobs from employer career sites and Hirvello’s board, saved and sorted for you.", Preview: RolesPreview },
      { title: "Know where you stand", text: "Each requirement beside what your résumé says. No scores, just the evidence.", Preview: MatchPreview },
      { title: "Never left guessing", text: "Every application, interview and message, with what happens next.", Preview: UpdatesPreview },
    ],
  },
  business: {
    title: "Three steps. No noise.",
    intro: "Hiring with the signal kept and the guesswork removed. Bobby drafts; you decide.",
    steps: [
      { title: "Say who you need", text: "Describe the role in a sentence. Review the draft before it posts.", Preview: JobBriefPreview },
      { title: "See the real ones", text: "Evidence from each applicant’s own words, criterion by criterion.", Preview: EvidencePreview },
      { title: "Keep everyone informed", text: "Updates drafted at every stage, sent when you approve them.", Preview: UpdatesPreview },
    ],
  },
};

/**
 * How it works, for one experience: three steps, each a picture of the product with its number, name and one line
 * under it. Side by side from lg, stacked (no wider than 520px) below it. The header's "How it works" lands here.
 *
 * Personal's words can come from the Marketing Studio's Home page (`content`). The pictures are drawn in code, so the
 * Studio edits the words only, and always three steps; anything else keeps the built-in copy.
 */
export function HowItWorks({ experience, content }: { experience: ExperienceId; content?: HomePageContent["howItWorks"] | null }) {
  const builtIn = SECTIONS[experience];
  const edited = list(content?.steps, [], (step) => filled(step.title) && filled(step.text), { exact: 3 });
  const steps: Step[] = edited.length
    ? edited.map((step, index) => ({ title: (step.title ?? "").trim(), text: (step.text ?? "").trim(), Preview: builtIn.steps[index].Preview }))
    : builtIn.steps;
  return (
    <HomeSection
      id="how-it-works"
      tone="band"
      eyebrow={text(content?.eyebrow, "How it works")}
      title={text(content?.title, builtIn.title)}
      intro={text(content?.intro, builtIn.intro)}
    >
      <ol className="mt-12 grid grid-cols-1 gap-12 lg:mt-16 lg:grid-cols-3 lg:gap-6 xl:gap-8">
        {steps.map(({ title: stepTitle, text: line, Preview }, index) => (
          <li key={index} className="reveal mx-auto w-full max-w-[520px] lg:max-w-none">
            <Preview />
            <h3 className="mt-6 flex items-baseline gap-3 px-1 text-[clamp(1.25rem,1.6vw,1.5rem)] leading-tight font-bold tracking-[-0.03em] text-ink">
              <span aria-hidden className="text-[0.9375rem] font-semibold tracking-normal text-brand-ink tabular-nums">
                0{index + 1}
              </span>
              {stepTitle}
            </h3>
            <p className="mt-2 px-1 text-[1rem] leading-relaxed text-pretty text-stone">{line}</p>
          </li>
        ))}
      </ol>
    </HomeSection>
  );
}
