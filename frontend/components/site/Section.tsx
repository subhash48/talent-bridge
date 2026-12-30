import type { ReactNode } from "react";

import { SectionIntro } from "@/components/site/SectionIntro";
import { cn } from "@/lib/utils";

type SectionProps = {
  id: string;
  eyebrow: string;
  title: string;
  /** The words of the title set in blue italics, when the title contains them (an editor's own title usually won't). */
  accent?: string | null;
  intro?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** h1 when the section is the page (Recruiters, About…), h2 inside a longer page. */
  level?: "h1" | "h2";
};

/** The website's container: the same width and margins as the home page's sections. */
export const siteContainer = "mx-auto w-full max-w-[1320px] px-5 sm:px-8 lg:px-16";

/**
 * One section of the public website, opened the way every approved section is (SectionIntro: the label and its dot,
 * a regular-weight headline with its last words in blue italics, the short paragraph on the right), then its content.
 */
export function Section({ id, eyebrow, title, accent, intro, children, className, level = "h2" }: SectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-28 py-14 sm:py-20", className)}>
      <div className={siteContainer}>
        <SectionIntro id={`${id}-title`} eyebrow={eyebrow} title={title} accent={accent} intro={intro} level={level} />
        {children}
      </div>
    </section>
  );
}

/** A small icon on a soft blue tile, for a feature or a step. */
export function FeatureIcon({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-accent-soft text-brand-ink ring-1 ring-brand/10 [&_svg]:size-4">
      {children}
    </span>
  );
}

/** A heading inside a section (a group of features, a step): medium weight, a step above the body. */
export const subheading = "text-[1.25rem] leading-snug font-medium tracking-[-0.02em] text-balance text-ink";

/** The fine rule between rows on the website. */
export const rule = "border-ink/[0.09]";
