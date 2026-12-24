"use client";

import { ArrowRight, ArrowUpRight, Check, LoaderCircle, RotateCw, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from "react";

import { BobbyAvatar } from "@/components/bobby/Bobby";
import { demosMayPlay } from "@/components/motion/playback";
import { HirvelloMark } from "@/components/shared/HirvelloLogo";
import { PRODUCT_LINK } from "@/components/site/nav";
import { panelLabel, SectionIntro } from "@/components/site/SectionIntro";
import { BOBBY_SCENARIOS, type ScenarioId, type ScenarioStep } from "@/lib/bobby-scenarios";
import { text } from "@/lib/cms/shape";
import type { HomePageContent } from "@/lib/cms/types";
import { typingDelay } from "@/lib/experiences";
import { reveal } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Where a sample conversation is: Bobby thinking, typing his reply, or done and waiting for the person. */
type Phase = "asking" | "replying" | "ready";
type Decision = "approved" | "declined" | null;
type StepState = "done" | "working" | "next" | "pending";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const pad = (value: number) => String(value).padStart(2, "0");

function StepIcon({ state }: { state: StepState }) {
  if (state === "done") {
    return (
      <span className="grid size-7 place-items-center rounded-full bg-[#2f5e67] text-[#cdeef3] ring-1 ring-[#4d8790]">
        <Check aria-hidden className="size-3.5" strokeWidth={2.6} />
      </span>
    );
  }
  if (state === "working") {
    return (
      <span className="grid size-7 place-items-center rounded-full ring-1 ring-[#4d8790]">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin text-[#a9dde6]" />
      </span>
    );
  }
  return <span className={cn("grid size-7 place-items-center rounded-full ring-1", state === "next" ? "ring-[#a9dde6]" : "ring-[#3d6b73]")}>
    <span className={cn("size-2.5 rounded-full ring-[1.5px]", state === "next" ? "ring-[#e6f5f7]" : "ring-[#3d6b73]")} />
  </span>;
}

const STATUS_WORDS: Record<StepState, string> = { done: "Done", working: "Working", next: "Next", pending: "" };

/**
 * Meet Bobby, as approved: a sample conversation on the left and, in deep teal on the right, what Bobby did behind
 * it, ending on the step that waits for a person. Three samples (create a job, review candidates, explore jobs) are
 * tabs along the foot. Choosing one, or Play again, replays it: the request, Bobby thinking, his reply typing out,
 * then his draft. "Review example" opens the human checkpoint (approve or decline), which only changes this sample.
 * The page first renders each sample complete, so nothing is hidden from search engines or without JavaScript;
 * reduced motion skips the typing.
 *
 * Everything here is illustrative and labelled so: no real records, listings or messages. The real assistant lives
 * in the product (the candidate portal, the recruiter workspace and Simple Hire). The label, headline and intro can
 * come from the Marketing Studio's Home page ("The product" fields).
 */
export function MeetBobby({ initial, content }: { initial: ScenarioId; content?: HomePageContent["product"] | null }) {
  const [active, setActive] = useState(() => Math.max(0, BOBBY_SCENARIOS.findIndex((item) => item.id === initial)));
  const [phase, setPhase] = useState<Phase>("ready");
  const [typed, setTyped] = useState(0);
  const [run, setRun] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [decision, setDecision] = useState<Decision>(null);
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const frame = useRef<HTMLDivElement>(null);
  const item = BOBBY_SCENARIOS[active];

  const play = (next: number) => {
    setActive(next);
    setReviewing(false);
    setDecision(null);
    if (reducedMotion()) {
      setPhase("ready");
      return;
    }
    setTyped(0);
    setPhase("asking");
    setRun((value) => value + 1);
  };

  // Bobby thinks for a moment, then types his reply a few characters at a time.
  useEffect(() => {
    if (phase === "asking") {
      const timer = window.setTimeout(() => setPhase("replying"), 900);
      return () => window.clearTimeout(timer);
    }
    if (phase === "replying") {
      const reply = BOBBY_SCENARIOS[active].reply;
      let count = 0;
      let finish = 0;
      const timer = window.setInterval(() => {
        count = Math.min(reply.length, count + 2);
        setTyped(count);
        if (count < reply.length) return;
        window.clearInterval(timer);
        finish = window.setTimeout(() => setPhase("ready"), 250);
      }, typingDelay(reply) * 2);
      return () => {
        window.clearInterval(timer);
        window.clearTimeout(finish);
      };
    }
  }, [phase, run, active]);

  // The first conversation plays once by itself when the window scrolls into view, unless it was already on screen,
  // the visitor has played one, or the site's motion settings say demonstrations wait for a click.
  const playWhenSeen = useEffectEvent(() => {
    if (run === 0) play(active);
  });
  useEffect(() => {
    const node = frame.current;
    if (!node || !demosMayPlay(node)) return;
    const box = node.getBoundingClientRect();
    if (box.top < window.innerHeight && box.bottom > 0) return;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        playWhenSeen();
      },
      { threshold: 0.35 },
    );
    seen.observe(node);
    return () => seen.disconnect();
  }, []);

  const states: StepState[] = [
    phase === "asking" ? "working" : "done",
    phase === "ready" ? "done" : phase === "replying" ? "working" : "pending",
    phase !== "ready" ? "pending" : decision ? "done" : "next",
  ];
  const steps: ScenarioStep[] = [item.steps[0], item.steps[1], decision === "approved" ? item.approval.approved : decision === "declined" ? item.approval.declined : item.steps[2]];
  const reply = phase === "ready" ? item.reply : item.reply.slice(0, typed);

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowRight: active + 1, ArrowDown: active + 1, ArrowLeft: active - 1, ArrowUp: active - 1, Home: 0, End: 2 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + 3) % 3;
    play(next);
    tabs.current[next]?.focus();
  };

  return (
    <section id="meet-bobby" aria-labelledby="meet-bobby-title" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24 lg:px-16 lg:py-28">
      <div className="mx-auto w-full max-w-[1320px]">
        <SectionIntro
          id="meet-bobby-title"
          eyebrow={text(content?.eyebrow, "Meet Bobby")}
          title={text(content?.title, "Less busywork.\nMore human decisions.")}
          accent={content?.title?.trim() ? null : "More human decisions."}
          intro={text(content?.intro, "Tell Bobby what you need in plain language. See the work behind each suggestion, and decide what happens next.")}
        />

        <div ref={frame} {...reveal("rise")} className="mt-14 overflow-hidden rounded-[18px] border border-border bg-surface-raised shadow-window lg:mt-16">
          <div className="flex h-12 items-center justify-between border-b border-border px-5">
            <p className="flex items-center gap-2 text-[13px] text-ink">
              <HirvelloMark className="h-3.5" />
              Hirvello <span className="text-line">/</span> Bobby
            </p>
            <p className="flex items-center gap-1.5 text-[12px] text-stone">
              <span aria-hidden className="size-2 rounded-full ring-1 ring-stone" />
              Interactive example
            </p>
          </div>

          <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${active}`} className="grid lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
            {/* The conversation. */}
            <div className="flex min-h-[24rem] flex-col px-5 pt-5 pb-4 sm:px-6">
              <p className={cn(panelLabel, "text-stone")}>Conversation</p>
              {/* Read out once, when a replayed conversation has finished (the typing itself is hidden from screen readers). */}
              <p className="sr-only" aria-live="polite">
                {run > 0 && phase === "ready" ? `Bobby: ${item.reply}` : ""}
              </p>
              <div className="mt-5 flex flex-1 flex-col gap-5">
                <p key={`ask-${run}-${active}`} className="ml-auto max-w-[85%] animate-rise rounded-[12px] border border-sky-deep/30 bg-mist/80 px-4 py-2.5 text-[0.875rem] leading-relaxed text-ink">
                  {item.request}
                </p>
                <div className="flex gap-3">
                  <BobbyAvatar size="2.1rem" state={phase === "asking" ? "thinking" : phase === "replying" ? "speaking" : "idle"} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] text-brand-ink">Bobby</p>
                    {phase === "asking" ? (
                      <p className="mt-2 flex gap-1" aria-label="Bobby is thinking">
                        {[0, 1, 2].map((dot) => (
                          <i key={dot} className="size-1.5 animate-typing rounded-full bg-stone" style={{ animationDelay: `${dot * 150}ms` }} />
                        ))}
                      </p>
                    ) : (
                      <p className="mt-1 text-[1rem] leading-relaxed text-ink" aria-hidden={phase === "replying" || undefined}>
                        {reply}
                        {phase === "replying" && <span className="ml-0.5 inline-block h-4 w-px translate-y-0.5 animate-caret bg-ink" />}
                      </p>
                    )}
                    {phase === "ready" && (
                      <div key={`draft-${run}-${active}`} className="mt-4 animate-rise rounded-[12px] border border-border bg-surface px-4 py-3.5">
                        <p className={cn(panelLabel, "text-[10.5px] text-brand-ink")}>{item.draft.label}</p>
                        <p className="mt-2 text-[1.125rem] tracking-[-0.01em] text-ink">{item.draft.title}</p>
                        <p className="mt-1 text-[12px] text-stone">{item.draft.facts}</p>
                        {decision ? (
                          <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-success">
                            <Check aria-hidden className="size-3.5" strokeWidth={2.6} />
                            {steps[2].title} (example only)
                          </p>
                        ) : reviewing ? (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setDecision("approved")}
                              className="h-8 cursor-pointer rounded-full bg-brand px-3.5 text-[12.5px] font-medium text-on-brand transition-colors hover:bg-brand-hover"
                            >
                              {item.approval.approve}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDecision("declined")}
                              className="h-8 cursor-pointer rounded-full border border-border-strong px-3.5 text-[12.5px] text-ink transition-colors hover:bg-muted"
                            >
                              {item.approval.decline}
                            </button>
                            <span className="text-[11.5px] text-stone">Example only: nothing real happens.</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setReviewing(true)}
                            className="group mt-3 inline-flex cursor-pointer items-center gap-1 border-b border-brand-ink/40 pb-0.5 text-[12.5px] text-brand-ink transition-colors hover:border-brand-ink"
                          >
                            Review example
                            <ArrowRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-border pt-3.5">
                <p className="text-[12px] text-stone">Sample conversation · no real actions taken</p>
                <button
                  type="button"
                  onClick={() => play(active)}
                  aria-label="Play this conversation again"
                  className="grid size-8 cursor-pointer place-items-center rounded-full border border-border-strong text-ink transition-colors hover:bg-muted"
                >
                  <RotateCw aria-hidden className="size-3.5" />
                </button>
              </div>
            </div>

            {/* What Bobby did, on deep teal. */}
            <div className="bg-brand-deep px-5 pt-5 pb-6 text-[#e6f5f7] sm:px-7 dark:bg-[#071d22]">
              <p className={cn(panelLabel, "text-[#a9dde6]")}>Behind the conversation</p>
              <p className="mt-3 text-[1.75rem] leading-tight tracking-[-0.03em] text-[#f4fbfc]">What Bobby did.</p>
              <ol className="relative mt-6 flex flex-col gap-6">
                <span aria-hidden className="absolute top-7 bottom-7 left-3.5 w-px -translate-x-1/2 bg-[#3d6b73]" />
                {steps.map((step, position) => (
                  <li key={`${position}-${step.title}`} className="relative flex gap-3.5">
                    <StepIcon state={states[position]} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className={cn("text-[0.9375rem]", states[position] === "pending" ? "text-[#8fb3bc]" : "text-[#f4fbfc]")}>{step.title}</span>
                        <span className="text-[11px] text-[#a9dde6]">{STATUS_WORDS[states[position]]}</span>
                      </span>
                      <span className="mt-0.5 block text-[12px] text-[#a9cdd4]">{step.detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-7 flex items-start gap-2 border-t border-[#2c5961] pt-4 text-[12.5px] leading-relaxed text-[#cfe9ed]">
                <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-[#a9dde6]" />
                {item.control}
              </p>
            </div>
          </div>

          <div role="tablist" aria-label="Sample conversations" onKeyDown={onTabKey} className="grid border-t border-border sm:grid-cols-3">
            {BOBBY_SCENARIOS.map((scenario, position) => {
              const selected = position === active;
              return (
                <button
                  key={scenario.id}
                  ref={(node) => {
                    tabs.current[position] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`${base}-tab-${position}`}
                  aria-selected={selected}
                  aria-controls={`${base}-panel`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => play(position)}
                  className={cn(
                    "group relative flex cursor-pointer items-center gap-4 border-b border-border px-5 py-4 text-left transition-colors last:border-b-0 sm:border-b-0 sm:border-l sm:first:border-l-0",
                    selected ? "bg-accent-soft/45" : "hover:bg-muted",
                  )}
                >
                  <span aria-hidden className={cn("absolute inset-x-0 top-0 h-0.5 transition-colors", selected ? "bg-brand-ink" : "bg-transparent")} />
                  <span className="text-[11px] text-stone tabular-nums">{pad(position + 1)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] text-ink">{scenario.tab}</span>
                    <span className="block text-[11.5px] text-stone">{scenario.audience}</span>
                  </span>
                  <ArrowUpRight aria-hidden className={cn("size-4 transition-colors", selected ? "text-brand-ink" : "text-stone group-hover:text-ink")} />
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] text-stone">Illustrative demo. No live candidate records, job listings or messages.</p>
          <Link href={PRODUCT_LINK.href} className="group inline-flex w-fit items-center gap-1 border-b border-brand-ink/50 pb-0.5 text-[13px] text-brand-ink hover:border-brand-ink">
            Explore Hirvello
            <ArrowUpRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-px group-hover:-translate-y-px" />
          </Link>
        </div>
      </div>
    </section>
  );
}
