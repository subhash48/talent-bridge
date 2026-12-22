import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { Bobby } from "@/components/bobby/Bobby";
import { AccentText } from "@/components/site/AccentText";
import { DEMO_LINK, GET_STARTED_LINK, NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";

/**
 * The home page's last word, just above the footer: one deep teal panel, the only one on the page besides Bobby's
 * activity panel. Bobby sits at the crossing of two faint orbits on the right; on the left, the headline (its last
 * words in pale sky blue), one line and the two ways in: Get started (light on dark) and Book a demo (outlined, in a
 * new tab). The words and button labels can come from the Marketing Studio's Home page; where the buttons lead stays
 * in code.
 */
export function ClosingCta({ content }: { content?: HomePageContent["closing"] | null }) {
  const title = text(content?.title, "Ready to hire with\nmore clarity?");
  const accent = content?.title?.trim() ? content.accent : "more clarity?";
  return (
    <section aria-labelledby="closing-title" className="px-5 pt-8 pb-20 sm:px-8 sm:pb-24 lg:px-16 lg:pb-28">
      <div className="brand-backdrop relative isolate mx-auto grid w-full max-w-[1320px] items-center gap-10 overflow-hidden rounded-[28px] px-7 py-14 sm:px-12 sm:py-16 lg:grid-cols-[minmax(0,1fr)_auto] lg:px-16 lg:py-20">
        <svg aria-hidden viewBox="0 0 600 300" fill="none" className="pointer-events-none absolute top-1/2 -right-24 -z-10 hidden h-[130%] -translate-y-1/2 sm:block">
          <ellipse cx="300" cy="150" rx="290" ry="92" transform="rotate(-13 300 150)" stroke="rgb(167 220 244 / 0.28)" />
          <ellipse cx="320" cy="150" rx="250" ry="84" transform="rotate(30 320 150)" stroke="rgb(167 220 244 / 0.16)" />
        </svg>
        <div>
          <h2 id="closing-title" className="text-[clamp(2.25rem,4.4vw,3.75rem)] leading-[1.04] font-normal tracking-[-0.045em] text-balance text-[#f4fbfc] [&_span]:text-[#a7dcf4]">
            <AccentText text={title} accent={accent} />
          </h2>
          <p className="mt-5 max-w-[44ch] text-[1.0625rem] leading-relaxed text-pretty text-[#cfe9ed]">
            {text(content?.text, "Start free while Hirvello is in beta, or see it on a 30-minute call with the team.")}
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href={GET_STARTED_LINK.href}
              className="inline-flex h-[3.4rem] items-center justify-center rounded-[var(--radius-button,9999px)] bg-[#f4fbfc] px-8 text-[1rem] font-medium text-[#0b3a42] shadow-[0_14px_30px_-16px_rgb(0_0_0/0.5)] transition-[background-color,transform] duration-200 hover:bg-white active:scale-[0.98]"
            >
              {text(content?.primaryCtaLabel, GET_STARTED_LINK.label)}
            </Link>
            <a
              href={DEMO_LINK.href}
              {...NEW_TAB}
              className="group inline-flex h-[3.4rem] items-center justify-center gap-2 rounded-[var(--radius-button,9999px)] border border-[#a7dcf4]/45 px-7 text-[1rem] font-medium text-[#f4fbfc] transition-colors duration-200 hover:border-[#a7dcf4] hover:bg-white/[0.06]"
            >
              {text(content?.secondaryCtaLabel, DEMO_LINK.label)}
              <span className="sr-only">{NEW_TAB_NOTE}</span>
              <ArrowUpRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
          </div>
        </div>
        <Bobby size="clamp(7rem, 13vw, 11rem)" className="mx-auto hidden sm:block lg:mr-6" />
      </div>
    </section>
  );
}
