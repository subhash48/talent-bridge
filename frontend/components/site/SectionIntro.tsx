import type { CSSProperties, ReactNode } from "react";

import { AccentText } from "@/components/site/AccentText";
import { enter, reveal } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * The small label above a section's headline, after a teal dot: "Who it's built for", "Meet Bobby". On a deep teal
 * panel pass tone="dark".
 */
export function Eyebrow({ children, className, tone = "light", ...motion }: { children: ReactNode; className?: string; tone?: "light" | "dark" } & MotionProps) {
  return (
    <p
      {...motion}
      className={cn(
        "flex items-center gap-2 text-[13px] leading-none font-medium tracking-[0.01em]",
        tone === "dark" ? "text-[#a7dcf4]" : "text-brand-ink",
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", tone === "dark" ? "bg-[#a7dcf4]" : "bg-brand-ink")} />
      {children}
    </p>
  );
}

/** A label inside a product window or panel: 11 to 12px capitals, widely tracked ("THE HIRVELLO ECOSYSTEM"). */
export const panelLabel = "text-[11px] leading-none font-medium tracking-[0.14em] uppercase";

/** The approved section headline: regular weight, tight, the second line in teal. */
export const sectionTitle =
  "text-[clamp(2.25rem,4.3vw,3.875rem)] leading-[1.02] font-normal tracking-[-0.04em] text-balance text-ink";

/** A part's entrance (lib/motion's reveal() or enter()), spread onto it. */
type MotionProps = { "data-reveal"?: string; "data-enter"?: string; style?: CSSProperties };

type SectionIntroProps = {
  /** The heading's id, for the section's aria-labelledby. */
  id: string;
  eyebrow: string;
  /** The whole headline. A line break where the editor typed one; `accent` (the part in teal) is found inside it. */
  title: string;
  accent?: string | null;
  /** One short paragraph, set to the right of the headline from lg (under it on smaller screens). */
  intro?: ReactNode;
  level?: "h1" | "h2";
  className?: string;
};

/**
 * How every approved section opens: the label with its dot, a two-line headline (the second line in teal), and one
 * short paragraph on the right that settles on the headline's last line. Used by the home page and the website's
 * inner pages, so each page reads as part of one site.
 *
 * It comes in the same way everywhere: the label, then the headline wiped in from the top (its teal words lighting up
 * once it's there), then the paragraph. A page's own opening (h1) comes in as the page loads: its label rises in, and
 * its headline and paragraph, the page's largest text, are there at the first paint and settle into place.
 */
export function SectionIntro({ id, eyebrow, title, accent, intro, level = "h2", className }: SectionIntroProps) {
  const Heading = level;
  const motion = level === "h1" ? (index: number) => enter(index === 0 ? "rise" : "settle", index) : (index: number) => (index === 1 ? reveal("unveil", 1) : reveal("rise", index));
  return (
    <div className={cn("grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] lg:items-end lg:gap-16", className)}>
      <div>
        <Eyebrow {...motion(0)}>{eyebrow}</Eyebrow>
        <Heading id={id} {...motion(1)} className={cn("mt-6", sectionTitle)}>
          <AccentText text={title} accent={accent} />
        </Heading>
      </div>
      {intro && (
        <div {...motion(2)} className="max-w-[36ch] pb-1.5 text-[1.0625rem] leading-[1.6] text-pretty text-charcoal lg:justify-self-end">
          {intro}
        </div>
      )}
    </div>
  );
}
