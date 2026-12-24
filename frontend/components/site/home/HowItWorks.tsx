"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { WALKTHROUGH_SLIDES } from "@/components/site/home/walkthrough/slides";
import { SectionIntro } from "@/components/site/SectionIntro";
import { filled, list, text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import { reveal } from "@/lib/motion";
import type { ExperienceId } from "@/lib/experiences";
import { cn } from "@/lib/utils";

type Step = { title: string; text: string };

// The built-in words: the home page follows a candidate, Business HQ an employer.
const COPY: Record<ExperienceId, { title: string; accent: string; intro: string; steps: Step[] }> = {
  personal: {
    title: "Less searching.\nMore clarity.",
    accent: "More clarity.",
    intro: "Bobby brings relevant roles, résumé evidence and application updates together. You decide which opportunities are worth your time.",
    steps: [
      { title: "Roles worth a look", text: "Discover opportunities from employer career sites and Hirvello’s job board." },
      { title: "Know where you stand", text: "See each requirement beside the evidence from your résumé." },
      { title: "Never left guessing", text: "Keep track of applications, interviews and what happens next." },
    ],
  },
  business: {
    title: "Three steps.\nNo noise.",
    accent: "No noise.",
    intro: "Hiring with the signal kept and the guesswork removed. Bobby drafts; you decide what goes out.",
    steps: [
      { title: "Say who you need", text: "Describe the role in a sentence. Review the draft before it posts." },
      { title: "See the real ones", text: "Evidence from each applicant’s own words, criterion by criterion." },
      { title: "Keep everyone informed", text: "Updates drafted at every stage, sent when you approve them." },
    ],
  },
};

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * How it works, as approved: one product window that slides between three screens, beside the three steps. The steps
 * are tabs (arrow keys, Home and End move between them), the window has previous and next buttons, Left and Right
 * move it while it has focus, and a swipe moves it on a touch screen. The next screen peeks in at the right edge.
 * Reduced motion turns the slide into a cut. The header's "How it works" lands here.
 *
 * The home page's words can come from the Marketing Studio's Home page (`content`): the label, headline, intro and
 * the three steps (always three: each has its screen). The screens are drawn in code.
 */
export function HowItWorks({ experience, content }: { experience: ExperienceId; content?: HomePageContent["howItWorks"] | null }) {
  const copy = COPY[experience];
  const slides = WALKTHROUGH_SLIDES[experience];
  const edited = list(content?.steps, [], (step) => filled(step.title) && filled(step.text), { exact: 3 });
  const steps: Step[] = edited.length ? edited.map((step) => ({ title: (step.title ?? "").trim(), text: (step.text ?? "").trim() })) : copy.steps;
  const title = text(content?.title, copy.title);
  const accent = content?.title?.trim() ? null : copy.accent;

  const [index, setIndex] = useState(0);
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const last = steps.length - 1;
  const go = (next: number) => setIndex(Math.max(0, Math.min(last, next)));

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: last };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + steps.length) % steps.length;
    setIndex(next);
    tabs.current[next]?.focus();
  };
  const onWindowKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") go(index + 1);
    else if (event.key === "ArrowLeft") go(index - 1);
    else return;
    event.preventDefault();
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    swipe.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(event.clientY - start.y)) go(index + (dx < 0 ? 1 : -1));
  };

  return (
    <section id="how-it-works" aria-labelledby="how-it-works-title" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24 lg:px-16 lg:py-28">
      <div className="mx-auto w-full max-w-[1320px]">
        <SectionIntro
          id="how-it-works-title"
          eyebrow={text(content?.eyebrow, "How it works")}
          title={title}
          accent={accent}
          intro={text(content?.intro, copy.intro)}
        />

        <div className="mt-14 grid gap-10 lg:mt-20 lg:grid-cols-[minmax(0,0.36fr)_minmax(0,0.64fr)] lg:items-start lg:gap-12">
          {/* The steps, as tabs that choose the screen. */}
          <div role="tablist" aria-label="How it works, step by step" aria-orientation="vertical" onKeyDown={onTabKey} className="order-2 border-t border-line/60 lg:order-1 lg:mt-14">
            {steps.map((step, position) => {
              const selected = position === index;
              return (
                <button
                  key={position}
                  ref={(node) => {
                    tabs.current[position] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`${base}-tab-${position}`}
                  aria-selected={selected}
                  aria-controls={`${base}-panel-${position}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setIndex(position)}
                  {...reveal("rise", 1 + position)}
                  className="group relative block w-full cursor-pointer border-b border-border py-5 text-left"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "absolute -top-px left-0 h-0.5 bg-brand-ink transition-[width,opacity] duration-500 ease-out",
                      selected ? "w-10 opacity-100" : "w-0 opacity-0",
                    )}
                  />
                  <span className="flex gap-4">
                    <span className="pt-1.5 text-[12px] tracking-[0.02em] whitespace-nowrap text-brand-ink tabular-nums">{pad(position + 1)} /</span>
                    <span>
                      <span className={cn("block text-[1.25rem] leading-snug tracking-[-0.02em] transition-colors", selected ? "text-ink" : "text-faint group-hover:text-charcoal")}>
                        {step.title}
                      </span>
                      <span className={cn("mt-1.5 block max-w-[30ch] text-[0.875rem] leading-relaxed transition-colors", selected ? "text-stone" : "text-faint")}>
                        {step.text}
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* The window, sliding between the screens. It comes in first; each screen's rows build as it comes on. */}
          <div className="order-1 lg:order-2" {...reveal("zoom")}>
            <div className="rounded-[22px] border border-surface-raised/70 bg-mist-deep/60 p-3 shadow-[0_30px_60px_-40px_rgb(11_50_60/0.35)] sm:p-4">
              <div className="flex items-center justify-between px-1.5 pb-3 text-[12px] text-stone">
                <span className="flex items-center gap-2">
                  <span aria-hidden className="size-1.5 rounded-full bg-brand-ink" />
                  Explore the product
                </span>
                <span>Illustrative preview</span>
              </div>
              <div
                role="region"
                aria-roledescription="carousel"
                aria-label="Product walkthrough"
                tabIndex={0}
                onKeyDown={onWindowKey}
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                onPointerCancel={() => (swipe.current = null)}
                className="touch-pan-y overflow-hidden rounded-[14px] select-none"
              >
                <div
                  className="flex gap-3 transition-transform duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{ transform: `translateX(calc(${-index} * (100% - 2.25rem + 0.75rem)))` }}
                >
                  {slides.map((slide, position) => (
                    <div
                      key={position}
                      id={`${base}-panel-${position}`}
                      role="tabpanel"
                      aria-labelledby={`${base}-tab-${position}`}
                      aria-hidden={position !== index}
                      inert={position !== index}
                      className={cn("h-[22.5rem] w-[calc(100%-2.25rem)] shrink-0 transition-opacity duration-500 sm:h-[23.25rem]", position !== index && "opacity-60")}
                    >
                      <figure role="img" aria-label={`Illustrative screen: ${slide.description}`} className="h-full">
                        {slide.screen}
                      </figure>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span aria-live="polite" className="text-[12px] text-stone tabular-nums">
                  <span className="sr-only">Screen </span>
                  {pad(index + 1)} / {pad(steps.length)}
                  <span className="sr-only">: {steps[index].title}</span>
                </span>
                <span aria-hidden className="flex gap-1">
                  {steps.map((_, position) => (
                    <i key={position} className={cn("h-0.5 rounded-full transition-all duration-500", position === index ? "w-6 bg-brand-ink" : "w-4 bg-line/60")} />
                  ))}
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => go(index - 1)}
                  disabled={index === 0}
                  aria-label="Previous screen"
                  className="grid size-10 cursor-pointer place-items-center rounded-full border border-border-strong bg-surface-raised/60 text-ink transition-colors hover:bg-surface-raised disabled:cursor-default disabled:opacity-40"
                >
                  <ArrowLeft aria-hidden className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => go(index + 1)}
                  disabled={index === last}
                  aria-label="Next screen"
                  className="grid size-10 cursor-pointer place-items-center rounded-full border border-border-strong bg-surface-raised/60 text-ink transition-colors hover:bg-surface-raised disabled:cursor-default disabled:opacity-40"
                >
                  <ArrowRight aria-hidden className="size-4" />
                </button>
              </div>
            </div>
            <p className="mt-4 text-[12px] text-faint">
              {experience === "business"
                ? "A sample walkthrough: the job, applicants and messages are illustrative."
                : "A sample walkthrough: job listings and application details are illustrative."}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
