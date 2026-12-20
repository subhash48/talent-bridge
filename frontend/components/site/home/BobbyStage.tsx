"use client";

import { useEffect, useState } from "react";

import { Bobby, type BobbyState } from "@/components/bobby/Bobby";
import { typingDelay, type Experience } from "@/lib/experiences";
import { cn } from "@/lib/utils";

import styles from "./stage.module.css";

type Phase = "thinking" | "typing" | "done";
/** Which line is showing (-1 is Bobby's opening), how far it's written and what Bobby is doing. */
type Conversation = { index: number; phase: Phase; shown: number };

const THINKING_MS = 650;

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Bobby on his stage, with a sample conversation: his opening line, and three questions a visitor can press for his
 * answer. He thinks for a moment, then writes the answer out. The opening is in the page from the server, so the
 * hero reads complete before any script runs. Labelled as a sample: nothing here searches or sends anything.
 */
export function BobbyStage({ experience }: { experience: Experience }) {
  const { opening, exchanges } = experience;
  const [conversation, setConversation] = useState<Conversation>({ index: -1, phase: "done", shown: opening.length });
  const line = conversation.index < 0 ? opening : exchanges[conversation.index].answer;

  // Thinking, then the line written out a few letters at a time. The state is only set from timers, never directly.
  useEffect(() => {
    if (conversation.phase === "thinking") {
      const timer = window.setTimeout(() => setConversation((c) => ({ ...c, phase: "typing", shown: 0 })), THINKING_MS);
      return () => window.clearTimeout(timer);
    }
    if (conversation.phase === "typing") {
      const step = Math.max(1, Math.round(line.length / 70));
      const timer = window.setInterval(() => {
        setConversation((c) => {
          const shown = Math.min(line.length, c.shown + step);
          return { ...c, shown, phase: shown >= line.length ? "done" : "typing" };
        });
      }, typingDelay(line) * step);
      return () => window.clearInterval(timer);
    }
  }, [conversation.phase, line]);

  function ask(index: number) {
    const answer = exchanges[index].answer;
    setConversation(prefersReducedMotion() ? { index, phase: "done", shown: answer.length } : { index, phase: "thinking", shown: 0 });
  }

  const bobbyState: BobbyState = conversation.phase === "thinking" ? "thinking" : conversation.phase === "typing" ? "speaking" : "idle";

  return (
    <section aria-label="A sample conversation with Bobby" className="relative isolate mx-auto w-full max-w-[38rem] text-center">
      <div className={styles.sky}>
        <div aria-hidden className={styles.rings}>
          <i className={styles.ring} />
          <i className={styles.ring} />
          <i className={styles.dot} style={{ left: "8%", top: "52%" }} />
          <i className={styles.dot} style={{ right: "4%", top: "30%", animationDelay: "-1.6s" }} />
          <i className={styles.dot} style={{ right: "13%", bottom: "20%", animationDelay: "-3.1s" }} />
        </div>
        <div aria-hidden>
          <div className={cn(styles.prop, styles.paper)}>
            <b />
            <i />
            <i />
            <i />
          </div>
          <div className={cn(styles.prop, styles.date)}>
            <b>MON</b>
            <span>17</span>
          </div>
          <svg className={cn(styles.prop, styles.letter)} viewBox="0 0 80 60">
            <defs>
              <linearGradient id="bobby-letter" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#7fb0ff" />
                <stop offset="1" stopColor="#2f6bff" />
              </linearGradient>
            </defs>
            <rect x="1" y="1" width="78" height="58" rx="11" fill="url(#bobby-letter)" />
            <path d="M8 12 40 36 72 12" fill="none" stroke="#fdfeff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <Bobby size="clamp(8.5rem, min(14.5vw, 24svh), 14rem)" state={bobbyState} interactive grounded preload />
      </div>

      <div className={cn(styles.speech, "rounded-[1.5rem] border border-border bg-surface-raised px-6 py-5 shadow-raised sm:px-8 sm:py-6")}>
        {/* Screen readers hear each line once, whole; the letters appearing are for the eyes only. */}
        <p aria-live="polite" className="sr-only">
          {conversation.phase === "thinking" ? "Bobby is thinking." : `Bobby says: ${line}`}
        </p>
        <p
          aria-hidden
          className="min-h-[3.2em] text-[clamp(1.0625rem,1.35vw,1.25rem)] leading-[1.5] font-semibold tracking-[-0.015em] text-pretty text-ink"
        >
          {conversation.phase === "thinking" ? (
            <span className="inline-flex h-[1.5em] items-center gap-1.5 align-middle">
              {[0, 160, 320].map((delay) => (
                <span key={delay} className="size-2 animate-typing rounded-full bg-accent" style={{ animationDelay: `${delay}ms` }} />
              ))}
            </span>
          ) : (
            <>
              {line.slice(0, conversation.shown)}
              {conversation.phase === "typing" && <span className={styles.caret} />}
              {/* The rest of the line, invisible, so the card doesn't grow as the words arrive. */}
              <span className="invisible">{line.slice(conversation.shown)}</span>
            </>
          )}
        </p>
        <p className="mt-3 text-[12px] font-medium tracking-[0.02em] text-faint">Sample conversation</p>
      </div>

      <div role="group" aria-label="Ask Bobby" className="mt-4 flex flex-wrap justify-center gap-2.5">
        {exchanges.map(({ question }, index) => {
          const pressed = conversation.index === index;
          return (
            <button
              key={question}
              type="button"
              aria-pressed={pressed}
              onClick={() => ask(index)}
              className={cn(
                "h-11 rounded-full border px-5 text-[0.9375rem] font-medium transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.97]",
                pressed
                  ? "border-accent bg-brand-soft text-brand-ink"
                  : "border-border-strong bg-surface text-charcoal hover:-translate-y-px hover:border-accent/60 hover:text-brand-ink",
              )}
            >
              {question}
            </button>
          );
        })}
      </div>
    </section>
  );
}
