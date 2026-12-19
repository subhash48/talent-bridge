import { ArrowRight, Search } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import { AccentText } from "@/components/site/AccentText";
import { Concierge } from "@/components/site/home/Concierge";
import { HOW_IT_WORKS_LINK, JOBS_LINK, PRODUCT_LINK } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { lines, text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";

/** The hero's words when the Marketing Studio has none for it (and the defaults its fields start from). */
export const HERO_DEFAULTS = {
  eyebrow: "Less noise. More signal.",
  title: "Talent is everywhere.\nFind the real ones.",
  accent: "real ones.",
  description: "The résumé gets them noticed.\nThe work tells you who they are.",
  primaryCtaLabel: "Explore the platform",
  secondaryCtaLabel: "Browse jobs",
  tertiaryCtaLabel: "See how it works",
};

/**
 * The home page's opening: the sky, a small label, one headline in two lines with the words that matter in blue,
 * two short lines, two buttons (the platform, and the job board for anyone looking for work) with a quieter link to
 * how it works, and the hiring concierge close under them, so its top is in view on a desktop screen before anyone
 * scrolls. Centred, and no wider than a comfortable page.
 */
export function Hero({ content }: { content?: HomePageContent["hero"] | null }) {
  const title = text(content?.title, HERO_DEFAULTS.title);
  const accent = content?.title?.trim() ? content.accent : HERO_DEFAULTS.accent;
  const description = lines(text(content?.description, HERO_DEFAULTS.description));
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate px-5 pt-[6.5rem] pb-8 text-center sm:px-8 sm:pb-10 lg:pt-[7.5rem] lg:pb-12"
    >
      {/* The hero's own sky, its horizon and its glow, on one layer that reaches 12rem past the hero and fades out
          there, so the hero melts into the page's sky (home-sky) instead of stopping at an edge. It clips its own
          overflow, so the wide horizon never makes the page scroll sideways. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[calc(100%+12rem)] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,#000_58%,transparent_100%)]"
      >
        <div className="hero-sky absolute inset-0" />
        {/* A soft curve at the foot, like a horizon, and a drifting glow behind the words. */}
        <div className="absolute bottom-[calc(12rem-40vw)] left-1/2 h-[56vw] w-[150vw] -translate-x-1/2 rounded-[50%] bg-[radial-gradient(closest-side,rgb(255_255_255/0.7),rgb(214_230_253/0.45)_55%,transparent)] blur-2xl" />
        <div className="absolute top-[14%] left-1/2 h-[40vh] w-[64vw] -translate-x-1/2 animate-drift rounded-full bg-[radial-gradient(closest-side,rgb(255_255_255/0.55),transparent)] blur-3xl motion-reduce:animate-none" />
      </div>

      <p className="flex items-center justify-center gap-2 text-[12px] font-semibold tracking-[0.18em] text-charcoal uppercase">
        <span aria-hidden className="size-1.5 rounded-full bg-accent" />
        {text(content?.eyebrow, HERO_DEFAULTS.eyebrow)}
      </p>
      <h1
        id="hero-title"
        className="mx-auto mt-5 max-w-[1050px] text-[clamp(2.375rem,4.8vw,3.75rem)] leading-[1.06] font-bold tracking-[-0.03em] text-ink"
      >
        <AccentText text={title} accent={accent} />
      </h1>
      <p className="mx-auto mt-6 max-w-[40ch] text-[1.0625rem] leading-[1.6] text-charcoal sm:text-[1.125rem]">
        {description.map((line, index) => (
          <Fragment key={index}>
            {index > 0 && <br />}
            {line}
          </Fragment>
        ))}
      </p>
      {/* On a phone the two buttons stack at one width with the link under them; from sm they share a row. */}
      <div className="mx-auto mt-8 flex max-w-[320px] flex-col items-stretch gap-3 sm:max-w-none sm:flex-row sm:flex-wrap sm:items-center sm:justify-center">
        <Link href={PRODUCT_LINK.href} className={buttonStyles({ size: "lg", className: "group px-6" })}>
          {text(content?.primaryCtaLabel, HERO_DEFAULTS.primaryCtaLabel)}
          <ArrowRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
        <Link href={JOBS_LINK.href} className={buttonStyles({ variant: "secondary", size: "lg", className: "px-6" })}>
          <Search aria-hidden className="text-brand-ink" />
          {text(content?.secondaryCtaLabel, HERO_DEFAULTS.secondaryCtaLabel)}
        </Link>
        <Link
          href={HOW_IT_WORKS_LINK.href}
          className="inline-flex h-11 items-center justify-center rounded-full px-3 text-[0.9375rem] font-semibold text-ink underline-offset-4 transition-colors duration-200 hover:text-brand-ink hover:underline"
        >
          {text(content?.tertiaryCtaLabel, HERO_DEFAULTS.tertiaryCtaLabel)}
        </Link>
      </div>

      <Concierge className="mt-12 lg:mt-14" />
    </section>
  );
}
