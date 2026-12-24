"use client";

import { ArrowUpRight, Check, Minus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { BobbyAvatar } from "@/components/bobby/Bobby";
import { HirvelloMark } from "@/components/shared/HirvelloLogo";
import { panelLabel, SectionIntro } from "@/components/site/SectionIntro";
import { reveal } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Principle = {
  tab: string;
  tabLine: string;
  label: string;
  title: [string, string];
  text: string;
  card: { title: string; footer: string; body: ReactNode; description: string };
};

function Row({ icon, name, value }: { icon: ReactNode; name: string; value: string }) {
  return (
    <div className="flex items-center gap-3 border-t border-border py-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full ring-1 ring-border-strong text-brand-ink">{icon}</span>
      <span className="flex-1 text-[12.5px] text-ink">{name}</span>
      <span className="text-[11.5px] text-stone">{value}</span>
    </div>
  );
}

const PRINCIPLES: Principle[] = [
  {
    tab: "Evidence, not guesswork.",
    tabLine: "Understand the context behind a recommendation.",
    label: "Principle 01 / Evidence",
    title: ["See the reason.", "Not just a result."],
    text: "Look at relevant experience, skills and work samples before deciding who moves forward.",
    card: {
      title: "Candidate evidence",
      footer: "Evidence supports the review. The hiring decision is yours.",
      description: "A sample candidate evidence card for a Product Designer: relevant skills, portfolio and experience, each with what was found.",
      body: (
        <>
          <p className="px-5 pt-4 pb-3 text-[1.25rem] tracking-[-0.02em] text-ink">Product Designer</p>
          <div className="px-5">
            <Row icon={<Check className="size-3" strokeWidth={2.6} />} name="Relevant skills" value="UI design · Figma" />
            <Row icon={<ArrowUpRight className="size-3" strokeWidth={2.4} />} name="Portfolio" value="Work samples available" />
            <Row icon={<Minus className="size-3" strokeWidth={2.6} />} name="Experience" value="Review against role" />
          </div>
        </>
      ),
    },
  },
  {
    tab: "People make the call.",
    tabLine: "AI assists. The hiring team decides.",
    label: "Principle 02 / People",
    title: ["AI assists.", "People decide."],
    text: "Bobby drafts, gathers and suggests. Moving someone forward, turning them down or sending a message always waits for a person.",
    card: {
      title: "Next step",
      footer: "Nothing moves until someone on the hiring team decides.",
      description: "A sample next-step card: Bobby suggests inviting a Product Designer applicant to interview, and the decision waits for the hiring team.",
      body: (
        <div className="px-5 pt-4 pb-2">
          <p className="text-[1.25rem] tracking-[-0.02em] text-ink">Product Designer</p>
          <div className="mt-3 flex gap-3 rounded-[10px] bg-mist/70 px-3.5 py-3">
            <BobbyAvatar size="1.6rem" />
            <div>
              <p className="text-[11.5px] text-brand-ink">Bobby suggests</p>
              <p className="mt-0.5 text-[13px] text-ink">Invite to interview</p>
              <p className="mt-0.5 text-[11.5px] text-stone">The portfolio shows the Figma work the role asks for.</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-[12px] text-stone">Waiting for the hiring team</span>
            <span className="flex gap-1.5">
              <span className="rounded-full bg-brand px-3 py-1.5 text-[11px] text-on-brand">Invite</span>
              <span className="rounded-full border border-border-strong px-3 py-1.5 text-[11px] text-ink">Not now</span>
            </span>
          </div>
        </div>
      ),
    },
  },
  {
    tab: "Clarity on both sides.",
    tabLine: "Help candidates understand where they stand.",
    label: "Principle 03 / Clarity",
    title: ["Everyone knows", "what happens next."],
    text: "Candidates see where each application stands. Hiring teams see who is waiting to hear back, with an update ready to approve.",
    card: {
      title: "Your application",
      footer: "Every update arrives here, with what happens next.",
      description: "A sample candidate view of a Product Designer application: applied, now in review, with the interview still to come.",
      body: (
        <div className="px-5 pt-4 pb-2">
          <p className="text-[1.25rem] tracking-[-0.02em] text-ink">Product Designer</p>
          <ol className="mt-3 flex flex-col">
            {[
              { name: "Applied", value: "12 Dec", state: "done" },
              { name: "In review", value: "The team is reading applications", state: "current" },
              { name: "Interview", value: "You’ll pick a time here", state: "upcoming" },
            ].map((step) => (
              <li key={step.name} className="flex items-center gap-3 border-t border-border py-3">
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full",
                    step.state === "done" ? "bg-brand text-on-brand" : step.state === "current" ? "ring-2 ring-brand-ink" : "ring-1 ring-border-strong",
                  )}
                >
                  {step.state === "done" ? <Check className="size-3" strokeWidth={2.8} /> : step.state === "current" ? <span className="size-2 rounded-full bg-brand-ink" /> : null}
                </span>
                <span className={cn("flex-1 text-[12.5px]", step.state === "upcoming" ? "text-stone" : "text-ink")}>{step.name}</span>
                <span className="text-[11.5px] text-stone">{step.value}</span>
              </li>
            ))}
          </ol>
        </div>
      ),
    },
  },
];

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Why Hirvello, as approved: "Hiring should never be a black box." Three principles (evidence, not guesswork; people
 * make the call; clarity on both sides) are tabs along the foot; the panel above shows the chosen one in words on
 * the left and, on the dotted field to the right, a sample of what it looks like in Hirvello. The samples are
 * illustrative and labelled so.
 */
export function WhyHirvello() {
  const [index, setIndex] = useState(0);
  const base = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const principle = PRINCIPLES[index];

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: 2 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + 3) % 3;
    setIndex(next);
    tabs.current[next]?.focus();
  };

  return (
    <section id="why-hirvello" aria-labelledby="why-hirvello-title" className="scroll-mt-20 px-5 py-20 sm:px-8 sm:py-24 lg:px-16 lg:py-28">
      <div className="mx-auto w-full max-w-[1320px]">
        <SectionIntro
          id="why-hirvello-title"
          eyebrow="Why Hirvello"
          title={"Hiring should never\nbe a black box."}
          accent="black box."
          intro="Good hiring starts with clarity. See the evidence, stay in control of decisions, and give people a clearer view of what comes next."
        />

        <div
          id={`${base}-panel`}
          role="tabpanel"
          aria-labelledby={`${base}-tab-${index}`}
          {...reveal("rise")}
          className="mt-14 grid overflow-hidden rounded-[18px] border border-border bg-surface/50 lg:mt-16 lg:grid-cols-[minmax(0,0.68fr)_minmax(0,1fr)]"
        >
          <div key={index} className="flex animate-fade-in flex-col border-b border-border bg-surface-raised/70 px-6 py-7 sm:px-8 lg:border-r lg:border-b-0">
            <p className="flex items-center gap-1.5 text-[1.0625rem] tracking-[-0.02em] text-ink">
              <HirvelloMark className="h-4" />
              hirvello
            </p>
            <p className={cn(panelLabel, "mt-8 text-[10.5px] text-stone")}>{principle.label}</p>
            <h3 className="mt-3 text-[clamp(1.75rem,2.6vw,2.25rem)] leading-[1.1] tracking-[-0.035em] text-ink">
              {principle.title[0]}
              <br />
              {principle.title[1]}
            </h3>
            <p className="mt-4 max-w-[36ch] text-[0.9375rem] leading-relaxed text-stone">{principle.text}</p>
            <p className="mt-auto flex items-center gap-3 pt-8 text-[11.5px] text-stone">
              <span className="tabular-nums">{pad(index + 1)} / 03</span>
              <span aria-hidden className="h-px flex-1 bg-border-strong" />
              Built around people
            </p>
          </div>

          <div className="dot-grid grid place-items-center bg-mist-deep/30 px-5 py-10 sm:px-10 sm:py-12">
            <figure
              key={index}
              role="img"
              aria-label={`Illustrative example: ${principle.card.description}`}
              className="w-full max-w-[28rem] animate-pop-in overflow-hidden rounded-[14px] border border-border bg-surface-raised shadow-[0_24px_48px_-30px_rgb(11_50_60/0.45)]"
            >
              <div className="flex items-center justify-between border-b border-border px-5 py-3">
                <span className="text-[12px] text-ink">{principle.card.title}</span>
                <span className="text-[10.5px] text-stone">Illustrative example</span>
              </div>
              {principle.card.body}
              <p className="flex items-center gap-2 border-t border-border bg-accent-soft/40 px-5 py-3 text-[11.5px] text-brand-ink">
                <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
                {principle.card.footer}
              </p>
            </figure>
          </div>
        </div>

        <div role="tablist" aria-label="Hirvello’s principles" onKeyDown={onKey} className="mt-5 grid border-y border-border sm:grid-cols-3">
          {PRINCIPLES.map((item, position) => {
            const selected = position === index;
            return (
              <button
                key={item.tab}
                ref={(node) => {
                  tabs.current[position] = node;
                }}
                type="button"
                role="tab"
                id={`${base}-tab-${position}`}
                aria-selected={selected}
                aria-controls={`${base}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setIndex(position)}
                {...reveal("rise", 1 + position)}
                className={cn(
                  "group relative flex cursor-pointer gap-4 border-b border-border px-1 py-5 text-left transition-colors last:border-b-0 sm:border-b-0 sm:border-l sm:px-5 sm:first:border-l-0 sm:first:pl-1",
                  selected && "max-sm:border-l-2 max-sm:border-l-brand-ink max-sm:pl-3",
                )}
              >
                <span aria-hidden className={cn("absolute inset-x-0 -top-px hidden h-0.5 transition-colors sm:block", selected ? "bg-brand-ink" : "bg-transparent")} />
                <span className="pt-1 text-[11px] whitespace-nowrap text-stone tabular-nums">{pad(position + 1)} /</span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[1.0625rem] tracking-[-0.015em] transition-colors", selected ? "text-brand-ink" : "text-ink")}>{item.tab}</span>
                  <span className="mt-1 block text-[12.5px] text-stone">{item.tabLine}</span>
                </span>
                <ArrowUpRight aria-hidden className={cn("mt-1 size-4 shrink-0", selected ? "text-brand-ink" : "text-stone")} />
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[12px] text-stone">Responsible assistance. Respect for candidate information.</p>
          <Link href="/privacy" className="group inline-flex w-fit items-center gap-1 border-b border-brand-ink/50 pb-0.5 text-[13px] text-brand-ink hover:border-brand-ink">
            Privacy policy
            <ArrowUpRight aria-hidden className="size-3.5 transition-transform group-hover:translate-x-px group-hover:-translate-y-px" />
          </Link>
        </div>
      </div>
    </section>
  );
}
