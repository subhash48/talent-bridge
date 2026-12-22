import { ArrowUpRight, Play } from "lucide-react";
import Link from "next/link";

import { AccentText } from "@/components/site/AccentText";
import { HeroLaptop } from "@/components/site/home/HeroLaptop";
import { DEMO_LINK, GET_STARTED_LINK, NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import type { Experience } from "@/lib/experiences";
import { cn } from "@/lib/utils";

type HeroContent = HomePageContent["hero"] | null | undefined;

/** The approved hero buttons: taller than the app's, with a soft muted-teal fall-off under the primary one. */
const primaryStyles = buttonStyles({
  size: "lg",
  className:
    "h-[3.6rem] px-9 text-[1.0625rem] shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_2px_4px_rgb(11_21_25/0.1),0_18px_32px_-16px_rgb(71_119_129/0.75)]",
});
const secondaryStyles =
  "group inline-flex h-[3.6rem] items-center gap-3 rounded-[var(--radius-button,9999px)] border border-surface-raised/80 bg-surface-raised/75 px-7 text-[1.0625rem] font-medium text-ink shadow-[0_1px_2px_rgb(11_21_25/0.05),0_14px_30px_-18px_rgb(11_50_60/0.35)] transition-[background-color,box-shadow,transform] duration-200 hover:bg-surface-raised active:scale-[0.98]";

/**
 * The home page's opening, as approved (December 2026): the regular-weight headline with its last words in muted
 * teal, one line on what Hirvello does and two buttons, beside a laptop playing the product demo (HeroLaptop). Two
 * columns from lg, the laptop filling the right one out to the header's edge; on a phone or a tablet the words come
 * first and the laptop follows, the page's width. Nothing moves but the laptop's display (`hero-tone` sets the teal).
 *
 * The words can come from the Marketing Studio's Home page (`content`): the headline and its teal words, the line
 * under it, the two button labels, and a pill above the headline when the editor writes one (the approved hero has
 * none). Where the buttons lead stays in code. Business HQ keeps its built-in words, with Book a demo first.
 */
export function Hero({ experience, content }: { experience: Experience; content?: HeroContent }) {
  const title = text(content?.title, experience.hero.title);
  const accent = content?.title?.trim() ? content.accent : experience.hero.accent;
  const pill = content?.eyebrow?.trim();
  const business = experience.id === "business";
  return (
    <section aria-labelledby="hero-title" className="hero-tone relative isolate overflow-x-clip px-5 pt-28 pb-16 sm:px-8 sm:pt-32 lg:px-[3.5rem] lg:pt-36 lg:pb-20">
      {/* At lg the words get a little more of the row, so the two buttons stay side by side at 1024px. */}
      <div className="mx-auto grid w-full max-w-[1328px] items-center gap-12 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[minmax(0,0.76fr)_minmax(0,1fr)]">
        <div className="max-w-[40rem] lg:pl-2">
          {pill && (
            <p className="mb-9 inline-flex items-center gap-3 rounded-full border border-brand-ink/20 bg-surface-raised/40 py-1.5 pr-4 pl-1.5 text-[0.9375rem] text-ink">
              <span className="rounded-full bg-brand px-3 py-1 text-[13px] font-medium text-on-brand">New</span>
              {pill}
            </p>
          )}
          <h1 id="hero-title" className="max-w-[11.5em] text-[clamp(2.75rem,5.6vw,5.35rem)] leading-[1.0] font-normal tracking-[-0.036em] text-ink">
            <AccentText text={title} accent={accent} />
          </h1>
          <p className="mt-6 max-w-[22.5em] text-[clamp(1.125rem,1.45vw,1.375rem)] leading-[1.5] tracking-[-0.01em] text-pretty text-charcoal">
            {text(content?.description, experience.hero.lede)}
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-4">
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

        <HeroLaptop className="mx-auto w-full max-w-[44rem] lg:max-w-none" />
      </div>
    </section>
  );
}
