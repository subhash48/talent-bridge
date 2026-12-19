import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { DEMO_LINK, NEW_TAB, NEW_TAB_NOTE, SIGNUP_LINK } from "@/components/site/nav";
import { AccentText } from "@/components/site/AccentText";
import { buttonStyles } from "@/components/ui/Button";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";

export const CLOSING_DEFAULTS = {
  title: "Ready to hire with more clarity?",
  accent: "more clarity?",
  text: "Explore Hirvello and find the right people for your team.",
  primaryCtaLabel: "Get started",
  secondaryCtaLabel: "Book a demo",
};

/**
 * The home page's last word, just above the footer: one line, one sentence and two ways in, straight on the page's
 * sky with no card around it. Get started is the sign-up (/start); Book a demo opens the Google Calendar booking page in a new tab.
 */
export function ClosingCta({ content }: { content?: HomePageContent["closing"] | null }) {
  const title = text(content?.title, CLOSING_DEFAULTS.title);
  const accent = content?.title?.trim() ? content.accent : CLOSING_DEFAULTS.accent;
  return (
    <section aria-labelledby="closing-title" className="px-5 sm:px-8">
      <div className="mx-auto w-full max-w-[1200px] border-b border-ink/[0.08] py-10 text-center sm:py-12">
        <h2 id="closing-title" className="text-[clamp(1.625rem,2.4vw,2.125rem)] leading-[1.15] font-semibold tracking-[-0.02em] text-balance text-ink">
          <AccentText text={title} accent={accent} />
        </h2>
        <p className="mx-auto mt-3 max-w-[46ch] text-[1rem] leading-relaxed text-pretty text-charcoal sm:text-[1.0625rem]">
          {text(content?.text, CLOSING_DEFAULTS.text)}
        </p>
        <div className="mx-auto mt-7 flex max-w-[320px] flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
          <Link href={SIGNUP_LINK.href} className={buttonStyles({ size: "lg", className: "group px-6" })}>
            {text(content?.primaryCtaLabel, CLOSING_DEFAULTS.primaryCtaLabel)}
            <ArrowRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
          <a
            href={DEMO_LINK.href}
            {...NEW_TAB}
            className={buttonStyles({
              variant: "secondary",
              size: "lg",
              className: "group border-accent/50 bg-white/25 px-6 text-brand-ink backdrop-blur-none hover:border-accent hover:bg-accent-soft/40",
            })}
          >
            {text(content?.secondaryCtaLabel, DEMO_LINK.label)}
            <span className="sr-only">{NEW_TAB_NOTE}</span>
            <ArrowUpRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </a>
        </div>
      </div>
    </section>
  );
}
