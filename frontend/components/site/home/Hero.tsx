import { ArrowRight, ArrowUpRight, Search } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import { AccentText } from "@/components/site/AccentText";
import { BobbyStage } from "@/components/site/home/BobbyStage";
import { ExperienceSwitch } from "@/components/site/ExperienceSwitch";
import { DEMO_LINK, JOBS_LINK, NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { lines, text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import type { Experience } from "@/lib/experiences";
import { cn } from "@/lib/utils";

type HeroContent = HomePageContent["hero"] | null | undefined;

const primaryStyles = buttonStyles({ size: "lg", className: "group h-12 px-7 text-[1rem]" });
const secondaryStyles =
  "group inline-flex h-12 items-center gap-1.5 rounded-full px-3 text-[1rem] font-semibold text-brand-ink transition-colors duration-200 hover:text-ink";
const arrow = "size-4 transition-transform duration-200 group-hover:translate-x-0.5";

/**
 * The two ways in for each experience: the live product, and signing in to it. The Marketing Studio can reword
 * Personal's two (Find jobs, Sign in); where they lead stays in code.
 */
function Actions({ experience, content }: { experience: Experience; content: HeroContent }) {
  if (experience.id === "business") {
    return (
      <>
        <a href={DEMO_LINK.href} {...NEW_TAB} className={primaryStyles}>
          {DEMO_LINK.label}
          <span className="sr-only">{NEW_TAB_NOTE}</span>
          <ArrowUpRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </a>
        <Link href="/login?as=employer" className={secondaryStyles}>
          Sign in to Business HQ
          <ArrowRight aria-hidden className={arrow} />
        </Link>
      </>
    );
  }
  return (
    <>
      <Link href={JOBS_LINK.href} className={primaryStyles}>
        <Search aria-hidden className="size-4" strokeWidth={2.2} />
        {text(content?.primaryCtaLabel, "Find jobs")}
      </Link>
      <Link href="/login?as=candidate" className={secondaryStyles}>
        {text(content?.secondaryCtaLabel, "Sign in")}
        <ArrowRight aria-hidden className={arrow} />
      </Link>
    </>
  );
}

/**
 * The home page's opening, for one experience: Bobby says hello, a two-line headline (the answer in blue), one line
 * on what he does, the two ways in and the small print, beside Bobby on his stage with a sample conversation. Two
 * columns from lg; on a phone the words come first and the switch between the experiences sits above them.
 *
 * Personal's words can come from the Marketing Studio's Home page (`content`): the label above the headline, the
 * headline and its blue words, the line under it and the two button labels. Anything left empty there, and all of
 * Business HQ, is the experience's built-in copy (lib/experiences.ts).
 */
export function Hero({ experience, content }: { experience: Experience; content?: HeroContent }) {
  const title = text(content?.title, experience.headline.join("\n"));
  const accent = content?.title?.trim() ? content.accent : experience.headline[1];
  const lede = lines(text(content?.description, experience.lede));
  return (
    <section aria-labelledby="hero-title" className="relative isolate px-5 pt-24 pb-16 sm:px-8 sm:pt-28 lg:pt-28 lg:pb-24">
      <div className="mx-auto grid w-full max-w-[1200px] items-center gap-14 lg:min-h-[min(calc(100svh-10rem),52rem)] lg:grid-cols-[minmax(0,1.04fr)_minmax(0,1fr)] lg:gap-10 xl:gap-16">
        <div className="max-w-[38rem]">
          <ExperienceSwitch active={experience.id} variant="segmented" className="mb-9 lg:hidden" />
          <p className="animate-rise text-[clamp(1.25rem,1.75vw,1.625rem)] font-semibold tracking-[-0.035em] text-ink">{text(content?.eyebrow, experience.hello)}</p>
          <h1
            id="hero-title"
            className="mt-4 animate-rise text-[clamp(2.9rem,6.2vw,5.75rem)] leading-[0.98] font-extrabold tracking-[-0.055em] text-ink [animation-delay:60ms]"
          >
            <AccentText text={title} accent={accent} />
          </h1>
          <p className="mt-7 max-w-[33ch] animate-rise text-[clamp(1.0625rem,1.35vw,1.3125rem)] leading-[1.55] tracking-[-0.01em] text-pretty text-stone [animation-delay:120ms]">
            {lede.map((line, index) => (
              <Fragment key={index}>
                {index > 0 && <br />}
                {line}
              </Fragment>
            ))}
          </p>
          <div className={cn("mt-9 flex flex-wrap items-center gap-x-3 gap-y-3 animate-rise [animation-delay:180ms]")}>
            <Actions experience={experience} content={content} />
          </div>
          <p className="mt-5 text-[13px] text-faint">{experience.disclosure}</p>
        </div>

        <BobbyStage experience={experience} />
      </div>
    </section>
  );
}
