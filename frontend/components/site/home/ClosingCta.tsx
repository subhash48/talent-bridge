import { ArrowRight, ArrowUpRight, Search } from "lucide-react";
import Link from "next/link";

import { Bobby } from "@/components/bobby/Bobby";
import { AccentText } from "@/components/site/AccentText";
import { DEMO_LINK, JOBS_LINK, NEW_TAB, NEW_TAB_NOTE, SIGNUP_LINK } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import { EXPERIENCES, type ExperienceId } from "@/lib/experiences";

// The built-in words. The headline's line breaks where the screen needs it; the accent is the part in blue.
const COPY: Record<ExperienceId, { title: string; accent: string; text: string }> = {
  personal: { title: "Your next job, with less guessing.", accent: "with less guessing.", text: "Look through the board now. Create an account when you’re ready to apply and follow along." },
  business: { title: "Ready to hire with more clarity?", accent: "more clarity?", text: "See Business HQ on a call, or set up your workspace and post your first job today." },
};

/**
 * The home page's last word, just above the footer: a panel with Bobby, one line, a sentence and two ways in, and a
 * quiet link across to the other experience. Personal's words and button labels can come from the Marketing Studio's
 * Home page (`content`); where the buttons lead stays in code.
 */
export function ClosingCta({ experience, content }: { experience: ExperienceId; content?: HomePageContent["closing"] | null }) {
  const copy = COPY[experience];
  const title = text(content?.title, copy.title);
  const accent = content?.title?.trim() ? content.accent : copy.accent;
  const other = EXPERIENCES[experience === "personal" ? "business" : "personal"];
  return (
    <section aria-labelledby="closing-title" className="px-5 py-16 sm:px-8 sm:py-20 lg:py-24">
      <div className="mx-auto grid w-full max-w-[1200px] items-center gap-10 overflow-hidden rounded-[2rem] border border-border bg-surface-raised px-6 py-12 shadow-soft sm:px-12 sm:py-14 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-14 lg:px-16">
        <Bobby size="clamp(6rem, 12vw, 9.5rem)" className="mx-auto lg:mx-0" />
        <div className="text-center lg:text-left">
          <h2 id="closing-title" className="text-[clamp(1.875rem,3.2vw,2.75rem)] leading-[1.06] font-extrabold tracking-[-0.045em] text-balance text-ink">
            <AccentText text={title} accent={accent} />
          </h2>
          <p className="mx-auto mt-4 max-w-[46ch] text-[1.0625rem] leading-relaxed text-pretty text-stone lg:mx-0">{text(content?.text, copy.text)}</p>
          <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
            {experience === "personal" ? (
              <>
                <Link href={JOBS_LINK.href} className={buttonStyles({ size: "lg", className: "px-6" })}>
                  <Search aria-hidden strokeWidth={2.2} />
                  {text(content?.primaryCtaLabel, "Find jobs")}
                </Link>
                <Link href="/signup" className={buttonStyles({ variant: "secondary", size: "lg", className: "px-6" })}>
                  {text(content?.secondaryCtaLabel, "Create account")}
                </Link>
              </>
            ) : (
              <>
                <a href={DEMO_LINK.href} {...NEW_TAB} className={buttonStyles({ size: "lg", className: "group px-6" })}>
                  {DEMO_LINK.label}
                  <span className="sr-only">{NEW_TAB_NOTE}</span>
                  <ArrowUpRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
                <Link href={SIGNUP_LINK.href} className={buttonStyles({ variant: "secondary", size: "lg", className: "px-6" })}>
                  Get started
                </Link>
              </>
            )}
          </div>
          <Link
            href={other.path}
            className="group mt-7 inline-flex items-center gap-1.5 rounded-md text-[0.9375rem] font-semibold text-brand-ink transition-colors hover:text-ink"
          >
            {experience === "personal" ? "Hiring instead? See Business HQ" : "Looking for work? See Personal"}
            <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </section>
  );
}
