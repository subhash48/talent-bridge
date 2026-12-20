import { ArrowUpRight, Play } from "lucide-react";
import Link from "next/link";

import { AccentText } from "@/components/site/AccentText";
import { HeroOrbit } from "@/components/site/home/HeroOrbit";
import { DEMO_LINK, GET_STARTED_LINK, NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import type { Experience } from "@/lib/experiences";
import { cn } from "@/lib/utils";

type HeroContent = HomePageContent["hero"] | null | undefined;

/** The approved hero buttons: taller than the app's, with a deeper teal fall-off under the primary one. */
const primaryStyles = buttonStyles({
  size: "lg",
  className:
    "h-[3.6rem] px-9 text-[1.0625rem] shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_2px_4px_rgb(11_21_25/0.1),0_18px_32px_-16px_rgb(8_99_108/0.75)]",
});
const secondaryStyles =
  "group inline-flex h-[3.6rem] items-center gap-3 rounded-full border border-surface-raised/80 bg-surface-raised/75 px-7 text-[1.0625rem] font-medium text-ink shadow-[0_1px_2px_rgb(11_21_25/0.05),0_14px_30px_-18px_rgb(11_50_60/0.35)] transition-[background-color,box-shadow,transform] duration-200 hover:bg-surface-raised active:scale-[0.98]";

/**
 * The home page's opening, as approved: a "New" pill, the regular-weight headline with its last words in teal, one
 * line on what Hirvello does and two buttons, beside Bobby in his orbit. Two columns from lg; on a phone the words come
 * first and the picture follows, a little smaller.
 *
 * The home page's words can come from the Marketing Studio's Home page (`content`): the pill, the headline and its
 * teal words, the line under it and the two button labels. Where the buttons lead stays in code. Business HQ keeps its
 * built-in words, with Book a demo first.
 */
export function Hero({ experience, content }: { experience: Experience; content?: HeroContent }) {
  const title = text(content?.title, experience.hero.title);
  const accent = content?.title?.trim() ? content.accent : experience.hero.accent;
  const business = experience.id === "business";
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-x-clip px-5 pt-28 pb-16 sm:px-8 sm:pt-32 lg:px-[3.5rem] lg:pt-36 lg:pb-24">
      <div className="mx-auto grid w-full max-w-[1328px] items-center gap-12 lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1fr)] lg:gap-6">
        <div className="max-w-[40rem] lg:pl-2">
          <p className="inline-flex animate-rise items-center gap-3 rounded-full border border-brand-ink/20 bg-surface-raised/40 py-1.5 pr-4 pl-1.5 text-[0.9375rem] text-ink">
            <span className="rounded-full bg-[#3a7881] px-3 py-1 text-[13px] font-medium text-white dark:bg-brand">New</span>
            {text(content?.eyebrow, experience.hero.badge)}
          </p>
          <h1
            id="hero-title"
            className="mt-9 max-w-[11.5em] animate-rise text-[clamp(2.75rem,5.6vw,5.35rem)] leading-[1.0] font-normal tracking-[-0.036em] text-ink [animation-delay:60ms]"
          >
            <AccentText text={title} accent={accent} />
          </h1>
          <p className="mt-6 max-w-[22.5em] animate-rise text-[clamp(1.125rem,1.45vw,1.375rem)] leading-[1.5] tracking-[-0.01em] text-pretty text-charcoal [animation-delay:120ms]">
            {text(content?.description, experience.hero.lede)}
          </p>
          <div className={cn("mt-10 flex flex-wrap items-center gap-4 animate-rise [animation-delay:180ms]")}>
            {business ? (
              <>
                <a href={DEMO_LINK.href} {...NEW_TAB} className={cn(primaryStyles, "group")}>
                  {DEMO_LINK.label}
                  <span className="sr-only">{NEW_TAB_NOTE}</span>
                  <ArrowUpRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
                <Link href={GET_STARTED_LINK.href} className={secondaryStyles}>
                  {GET_STARTED_LINK.label}
                </Link>
              </>
            ) : (
              <>
                <Link href={GET_STARTED_LINK.href} className={primaryStyles}>
                  {text(content?.primaryCtaLabel, GET_STARTED_LINK.label)}
                </Link>
                <Link href="#how-it-works" className={secondaryStyles}>
                  <span className="grid size-7 place-items-center rounded-full border-[1.5px] border-ink/80 transition-colors group-hover:border-brand-ink group-hover:text-brand-ink">
                    <Play aria-hidden className="ml-px size-3 fill-current" strokeWidth={0} />
                  </span>
                  {text(content?.secondaryCtaLabel, "See how it works")}
                </Link>
              </>
            )}
          </div>
        </div>

        <HeroOrbit className="mx-auto w-full max-w-[34rem] lg:mt-14 lg:max-w-none" />
      </div>
    </section>
  );
}
