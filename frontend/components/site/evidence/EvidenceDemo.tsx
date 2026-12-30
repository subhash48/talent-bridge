"use client";

import { RotateCw, ShieldCheck } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { StatusBadge } from "@/components/copilot/parts";
import { demosMayPlay } from "@/components/motion/playback";
import { panelLabel } from "@/components/site/SectionIntro";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { keywordFound, keywordIn, readings, type DemoSample } from "@/lib/evidence-demo";
import { cn } from "@/lib/utils";

type Mode = "keywords" | "evidence";

const MODES: { id: Mode; label: string }[] = [
  { id: "keywords", label: "Keyword filter" },
  { id: "evidence", label: "Hirvello evidence" },
];

const pad = (value: number) => String(value).padStart(2, "0");
const STATUS_WORDS = { evidenced: "shown", partially_evidenced: "partly shown", related: "related experience", needs_verification: "worth clarifying", not_evidenced: "not shown" } as const;

/** A line of the résumé with its marked spans: [start, end) ranges, merged where they overlap. */
function Marked({ text, ranges, tone, delay }: { text: string; ranges: [number, number][]; tone: Mode; delay: (index: number) => number }) {
  const merged = [...ranges].sort((a, b) => a[0] - b[0]).reduce<[number, number][]>((out, range) => {
    const last = out.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else out.push([...range]);
    return out;
  }, []);
  const parts: ReactNode[] = [];
  let at = 0;
  merged.forEach(([start, end], index) => {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark
        key={start}
        style={{ animationDelay: `${delay(index)}ms` }}
        className={cn(
          "evidence-mark rounded-[3px] text-ink",
          tone === "evidence"
            ? "animate-[highlight-in_700ms_var(--ease-out-soft)_both] bg-transparent bg-[linear-gradient(to_top,color-mix(in_oklab,var(--color-brand)_20%,transparent)_0_60%,transparent_60%)] bg-no-repeat px-px"
            : "animate-[fade-in_300ms_ease-out_both] bg-ink/[0.06] px-0.5 ring-1 ring-ink/20 ring-inset",
        )}
      >
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

/**
 * The evidence demo: one fictional application, read two ways (lib/evidence-demo.ts). "Keyword filter" searches the
 * résumé for each requirement's exact words, the way a keyword screen does, and boxes what it finds. "Hirvello
 * evidence" shows what the product does instead: each requirement's status, in the product's own badge, its quoted
 * passage highlighted, numbered back to the requirement, and how it was used. Choosing a requirement brings its passage
 * forward. Everything is text in the page: the server sends the evidence view, complete, for search engines and
 * anyone without JavaScript.
 *
 * The first time it comes into view, if demonstrations may play by themselves (components/motion/playback.ts), it
 * plays once, in under five seconds: the keyword filter scans and finds its words, then the evidence view highlights
 * the passages. Any choice the visitor makes stops it; Play again replays it (Play, when it hasn't played: in a still
 * section, or when demonstrations wait for a click). With reduced motion it simply stays on the evidence view, and
 * switching is a cut.
 */
export function EvidenceDemo({ sample }: { sample: DemoSample }) {
  const [mode, setMode] = useState<Mode>("evidence");
  const [run, setRun] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const motion = useMediaQuery("(prefers-reduced-motion: no-preference)");
  const base = useId();
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const timers = useRef<number[]>([]);
  const totals = readings(sample);
  const lines = sample.resume.flatMap((section) => section.lines);

  const stop = () => {
    // Emptied in place: the clean-up below holds this same list.
    timers.current.splice(0).forEach(clearTimeout);
    setScanning(false);
  };
  const play = () => {
    stop();
    setChosen(null);
    setMode("keywords");
    setScanning(true);
    setRun((value) => value + 1);
    timers.current.push(
      window.setTimeout(() => setScanning(false), 1500),
      window.setTimeout(() => {
        setMode("evidence");
        setRun((value) => value + 1);
      }, 3100),
    );
  };

  const playWhenSeen = useEffectEvent(play);

  // Plays once, the first time most of the window is on screen, having switched to the keyword view just before, off
  // screen. Not when it was already on screen as the page loaded: what a visitor is reading never changes under them.
  useEffect(() => {
    const element = root.current;
    if (!element || !demosMayPlay(element)) return;
    const box = element.getBoundingClientRect();
    if (box.top < window.innerHeight && box.bottom > 0) return;
    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        if (entry.intersectionRatio < 0.2) setMode("keywords");
      },
      { rootMargin: "0px 0px 35% 0px" },
    );
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        playWhenSeen();
      },
      { threshold: 0.3 },
    );
    near.observe(element);
    seen.observe(element);
    const pending = timers.current;
    return () => {
      near.disconnect();
      seen.disconnect();
      pending.splice(0).forEach(clearTimeout);
    };
  }, []);

  const choose = (next: Mode) => {
    stop();
    setMode(next);
    setRun((value) => value + 1);
  };
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : MODES.findIndex((item) => item.id === mode) ^ 1;
    choose(MODES[next].id);
    tabs.current[next]?.focus();
  };

  // Which requirements cite each line (by number), for the evidence view's markers.
  const citedBy = (line: string) => sample.requirements.flatMap((requirement, index) => (requirement.quote === line ? [index] : []));
  const rangesFor = (line: string): [number, number][] =>
    mode === "keywords"
      ? sample.requirements.flatMap((requirement) => {
          const range = keywordIn(line, requirement.keyword);
          return range ? [range] : [];
        })
      : citedBy(line).flatMap((index) => {
          const match = sample.requirements[index].match;
          const range = match ? keywordIn(line, match) : null;
          return range ? [range] : [];
        });
  const focused = chosen ? sample.requirements.find((requirement) => requirement.key === chosen) : undefined;
  const summary =
    mode === "keywords"
      ? `Keyword filter: ${totals.keywords} of ${totals.total} words found.`
      : `Hirvello evidence: ${(Object.keys(STATUS_WORDS) as (keyof typeof STATUS_WORDS)[])
          .filter((status) => totals.statuses[status])
          .map((status) => `${totals.statuses[status]} ${STATUS_WORDS[status]}`)
          .join(", ")}.`;

  return (
    <div ref={root} className="mt-14 lg:mt-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="tablist" aria-label="Read the application with" onKeyDown={onTabKey} className="relative grid grid-cols-2 rounded-full border border-border-strong bg-surface-raised/60 p-1">
          <span
            aria-hidden
            className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-brand shadow-[0_8px_18px_-10px_rgb(11_93_133/0.7)] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: mode === "evidence" ? "translateX(100%)" : "none" }}
          />
          {MODES.map((item, index) => {
            const selected = item.id === mode;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`${base}-tab-${item.id}`}
                aria-selected={selected}
                aria-controls={`${base}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(item.id)}
                className={cn(
                  "relative h-10 cursor-pointer rounded-full px-4 text-[0.875rem] font-medium whitespace-nowrap transition-colors duration-300 sm:px-6",
                  selected ? "text-on-brand" : "text-charcoal hover:text-ink",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-4 text-[12px] text-stone">
          <span>Illustrative · a fictional applicant</span>
          {motion && (
            <button type="button" onClick={play} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong px-3 py-1.5 text-ink transition-colors hover:border-brand-ink hover:text-brand-ink">
              <RotateCw aria-hidden className="size-3.5" />
              {run === 0 ? "Play" : "Play again"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 rounded-[22px] border border-surface-raised/70 bg-mist-deep/60 p-3 shadow-[0_30px_60px_-40px_rgb(11_45_70/0.35)] sm:p-4">
        <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${mode}`} className="overflow-hidden rounded-[14px] border border-border bg-surface-raised">
          <div className="grid lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
            {/* The job's requirements, each with what this reading says about it. */}
            <div className="border-b border-border px-5 py-5 sm:px-6 lg:border-r lg:border-b-0">
              <p className={cn(panelLabel, "text-stone")}>The job · {sample.role}</p>
              <ol className="mt-4 flex flex-col">
                {sample.requirements.map((requirement, index) => {
                  const found = keywordFound(sample, requirement.keyword);
                  const active = chosen === requirement.key;
                  return (
                    <li key={requirement.key} className="border-t border-border first:border-t-0">
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          stop();
                          setChosen(active ? null : requirement.key);
                        }}
                        onPointerEnter={(event) => event.pointerType === "mouse" && setChosen(requirement.key)}
                        onPointerLeave={(event) => event.pointerType === "mouse" && setChosen(null)}
                        className={cn(
                          "grid w-full cursor-pointer grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-x-2 py-3 text-left transition-[background-color,opacity] duration-300",
                          chosen && !active && "opacity-55",
                        )}
                      >
                        <span className="pt-0.5 text-[12px] text-brand-ink tabular-nums">{pad(index + 1)}</span>
                        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                          <span className="text-[0.9375rem] tracking-[-0.01em] text-ink">{requirement.label}</span>
                          <span className="text-[11px] text-stone">{requirement.importance === "preferred" ? "Preferred" : "Required"}</span>
                        </span>
                        <span key={`chip-${mode}-${run}`} style={{ animationDelay: `${(scanning ? 1300 : 0) + index * 110}ms` }} className="evidence-chip animate-pop-in [animation-fill-mode:both]">
                          {mode === "keywords" ? (
                            <span
                              className={cn(
                                "inline-flex h-6 items-center rounded-full px-2 text-[12px] font-medium ring-1 ring-inset",
                                found ? "bg-ink/[0.06] text-ink ring-ink/15" : "text-stone ring-0 outline-1 -outline-offset-1 outline-ink/25 outline-dashed",
                              )}
                            >
                              {found ? "Found" : "No match"}
                            </span>
                          ) : (
                            <StatusBadge status={requirement.status} />
                          )}
                        </span>
                        {/* The note spans under the chip too, so a long one keeps its width on a phone. */}
                        <span key={`${mode}-${run}`} style={{ animationDelay: `${index * 90}ms` }} className="col-span-2 col-start-2 mt-1 block animate-[fade-in_320ms_ease-out_both] pr-1 text-[12.5px] leading-relaxed text-stone">
                          {mode === "keywords" ? <>Searches for “{requirement.keyword}”</> : requirement.note}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* The application: the same résumé in both readings, marked differently. */}
            <div className="relative px-5 py-5 sm:px-6">
              <p className={cn(panelLabel, "text-stone")}>The application · {sample.applicant}</p>
              {scanning && (
                <span aria-hidden className="evidence-scan pointer-events-none absolute inset-x-0 top-0 h-10 animate-[scan-down_1400ms_cubic-bezier(0.45,0,0.55,1)_both] border-b border-ink/25 bg-[linear-gradient(to_bottom,transparent,color-mix(in_oklab,var(--color-ink)_5%,transparent))]" />
              )}
              <div key={`${mode}-${run}`} className="mt-4 flex flex-col gap-5">
                {sample.resume.map((section) => (
                  <div key={section.heading}>
                    <p className="text-[11px] font-medium tracking-[0.12em] text-faint uppercase">{section.heading}</p>
                    <ul className="mt-2 flex flex-col gap-2">
                      {section.lines.map((line, lineIndex) => {
                        const cited = mode === "evidence" ? citedBy(line) : [];
                        const position = lines.indexOf(line);
                        const quoted = cited.length > 0;
                        const dim = focused && focused.quote !== line;
                        return (
                          <li
                            key={`${lineIndex}-${line}`}
                            className={cn(
                              "relative rounded-[8px] py-1 pr-2 pl-3 text-[0.875rem] leading-relaxed text-charcoal transition-[opacity,background-color] duration-300",
                              quoted && "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-brand-ink/70",
                              focused?.quote === line && "bg-accent-soft/70",
                              dim && "opacity-45",
                            )}
                          >
                            <Marked text={line} ranges={rangesFor(line)} tone={mode} delay={(index) => (mode === "keywords" ? (scanning ? 200 + position * 220 : 0) : 150 + (cited[0] ?? 0) * 260 + index * 80)} />
                            {quoted && (
                              <span className="ml-2 inline-flex gap-1 align-[1px]">
                                {cited.map((index) => (
                                  <span
                                    key={index}
                                    style={{ animationDelay: `${300 + index * 260}ms` }}
                                    className="evidence-chip inline-grid h-[1.15rem] min-w-[1.15rem] animate-pop-in place-items-center rounded-full bg-brand px-1 text-[10px] font-medium text-on-brand tabular-nums [animation-fill-mode:both]"
                                  >
                                    <span className="sr-only">Evidence for requirement </span>
                                    {pad(index + 1)}
                                  </span>
                                ))}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* What this reading adds up to. */}
          <div key={`summary-${mode}`} className="flex animate-[fade-in_400ms_ease-out_both] flex-col gap-3 border-t border-border bg-surface/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            {mode === "keywords" ? (
              <>
                <p className="flex items-center gap-3 text-[0.9375rem] text-ink">
                  <span aria-hidden className="flex gap-1">
                    {sample.requirements.map((requirement) => (
                      <i key={requirement.key} className={cn("size-2.5 rounded-[3px]", keywordFound(sample, requirement.keyword) ? "bg-ink/70" : "ring-1 ring-ink/25 ring-inset")} />
                    ))}
                  </span>
                  {totals.keywords} of {totals.total} words found
                </p>
                <p className="max-w-[52ch] text-[12.5px] leading-relaxed text-stone">A word that&apos;s only listed counts the same as shipped work, and the same skill in other words counts as missing.</p>
              </>
            ) : (
              <>
                <p className="text-[0.9375rem] text-ink">{summary.replace("Hirvello evidence: ", "").replace(/\.$/, "")}</p>
                <p className="flex max-w-[52ch] items-center gap-2 text-[12.5px] leading-relaxed text-brand-ink">
                  <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
                  No score. The hiring team reads the evidence and decides.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
      <p aria-live="polite" className="sr-only">
        {summary}
      </p>
      {focused?.quote && (
        <p className="sr-only" aria-live="polite">
          {`${focused.label}: “${focused.quote}”`}
        </p>
      )}
    </div>
  );
}
