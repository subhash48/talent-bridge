"use client";

import { ArrowUp, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { BobbyAvatar } from "@/components/bobby/Bobby";
import { RoleChoice } from "@/components/site/RoleChoice";
import { classifyIntent, INTENT_MAX_LENGTH, INTENT_PATHS } from "@/lib/intent";
import { cn } from "@/lib/utils";

export const CONCIERGE_PLACEHOLDER = "Tell Bobby what you're looking for...";
const EMPTY = "Tell us a little about what you need first.";
const PROMISE = "We'll guide you to the right place.";

/**
 * The concierge on Get started (/start), under the four ways in: Bobby, one question, one line to answer it and a word on what happens next. What
 * you type is read here, in the browser, for whether you're a recruiter, a small-business owner or a job seeker
 * (lib/intent.ts), and that sign-in or onboarding flow opens. When the words don't say, a small dialog asks.
 * Nothing typed is sent or kept, and nothing here signs anyone in: the flows it opens ask for that as they always
 * have. The line is a solid field with a hairline and a soft shadow, and no card around it.
 */
export function Concierge({ className }: { className?: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [asking, setAsking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();

  // The three places it can lead are fetched ahead, so the move is quick.
  useEffect(() => {
    for (const path of Object.values(INTENT_PATHS)) router.prefetch(path);
  }, [router]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const trimmed = text.trim();
    if (!trimmed) {
      setProblem(EMPTY);
      input.current?.focus();
      return;
    }
    setProblem(null);
    const intent = classifyIntent(trimmed);
    if (!intent) {
      setAsking(true);
      return;
    }
    setPending(true);
    router.push(INTENT_PATHS[intent]);
  }

  return (
    <div className={cn("mx-auto w-full max-w-[880px] text-center", className)}>
      <BobbyAvatar size="4rem" state={pending ? "thinking" : "idle"} className="mx-auto" />
      <h2 id="concierge-title" className="mt-5 text-[clamp(1.75rem,3vw,2.5rem)] leading-[1.06] font-normal tracking-[-0.04em] text-ink">
        Not sure where to start?
      </h2>
      <p className="mt-3 text-[1.0625rem] text-stone">Say it in your own words. Bobby points you to the right door.</p>

      <form onSubmit={submit} noValidate aria-label="Your hiring concierge" className="mt-7 sm:mt-8">
        <div
          className={cn(
            "flex items-center gap-2 rounded-full border bg-surface-raised py-1.5 pr-1.5 pl-5 shadow-raised transition-[border-color,box-shadow] duration-150 focus-within:ring-4 focus-within:ring-brand/15 sm:py-2 sm:pr-2 sm:pl-6",
            problem ? "border-danger/50" : "border-border-strong focus-within:border-brand/60",
          )}
        >
          <label htmlFor="concierge-need" className="sr-only">
            What are you looking for?
          </label>
          <input
            ref={input}
            id="concierge-need"
            name="need"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (problem) setProblem(null);
            }}
            placeholder={CONCIERGE_PLACEHOLDER}
            autoComplete="off"
            maxLength={INTENT_MAX_LENGTH}
            enterKeyHint="go"
            aria-invalid={problem ? true : undefined}
            aria-describedby={hintId}
            className="h-11 min-w-0 flex-1 bg-transparent text-[1rem] text-ink placeholder:text-faint focus:outline-none sm:h-12 sm:text-[1.0625rem]"
          />
          <button
            type="submit"
            aria-label="Continue"
            disabled={pending}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand shadow-[0_8px_20px_-10px_rgb(11_93_133/0.75)] transition-[background-color,transform] duration-200 hover:bg-brand-hover active:scale-95 disabled:cursor-progress disabled:hover:bg-brand sm:size-12"
          >
            {pending ? <LoaderCircle aria-hidden className="size-5 animate-spin" /> : <ArrowUp aria-hidden className="size-5" strokeWidth={2.25} />}
          </button>
        </div>
        <p id={hintId} aria-live="polite" className={cn("mt-4 text-[0.875rem] sm:text-[0.9375rem]", problem ? "text-danger" : "text-stone")}>
          {problem ?? (pending ? "One moment…" : PROMISE)}
        </p>
      </form>

      <RoleChoice open={asking} onClose={() => setAsking(false)} />
    </div>
  );
}
