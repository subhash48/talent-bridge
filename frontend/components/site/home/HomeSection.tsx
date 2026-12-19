import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type HomeSectionProps = {
  id: string;
  eyebrow: string;
  title: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
  className?: string;
  /** band: on the surface colour, edge to edge, with a hairline above and below, to set it apart from its neighbours. */
  tone?: "plain" | "band";
  /** Kept for the sections that pass it; every section now has the same headline size. */
  size?: "default" | "wide";
};

/**
 * One section of the home page. The label and the headline on the left, the intro beside them from lg (under them
 * on a phone), then the section's content, in a 1200px column. Sections alternate between the plain page and a band
 * of the surface colour, so the page has a rhythm without any gradient.
 */
export function HomeSection({ id, eyebrow, title, intro, children, className, tone = "plain" }: HomeSectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        "scroll-mt-20 px-5 py-16 sm:px-8 sm:py-20 lg:py-28",
        tone === "band" && "border-y border-border bg-surface",
        className,
      )}
    >
      <div className="mx-auto w-full max-w-[1200px]">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end lg:gap-16">
          <div>
            <p className="text-[0.875rem] font-semibold tracking-[-0.005em] text-brand-ink">{eyebrow}</p>
            <h2
              id={`${id}-title`}
              className="mt-3 text-[clamp(2rem,3.7vw,3.25rem)] leading-[1.04] font-extrabold tracking-[-0.045em] text-balance text-ink"
            >
              {title}
            </h2>
          </div>
          {intro && <p className="max-w-[46ch] text-[1.0625rem] leading-relaxed text-pretty text-stone lg:pb-1.5">{intro}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}
