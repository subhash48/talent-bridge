"use client";

import { useEffect, useId, useRef, useState } from "react";

import { NO_ZOOM } from "@/components/careers/applyFields";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { useSaveOnHide } from "@/hooks/useSaveOnHide";
import { MIN_ANSWER } from "@/lib/intake";
import type { Draft, DraftChanges, Limits, SaveOptions } from "@/types/intake";

type Props = {
  draft: Draft;
  limits: Limits;
  /** Save changes to the draft; resolves to the draft as saved, or null when it couldn't be (the page says why). */
  save: (changes: DraftChanges, options?: SaveOptions) => Promise<Draft | null>;
  /** Have the answer read. Called once what is typed has been saved. */
  onContinue: () => Promise<void>;
  /** Shown under a recording that couldn't be turned into text: the same box, worded for that. */
  afterRecording?: boolean;
};

const PROMPTS = [
  "What was the situation, and what needed doing?",
  "What did you do yourself, and with what?",
  "What came of it? Say how you know, if you can share that.",
];

/**
 * A written answer. It is saved at each pause in typing, when the box is left and when the page is hidden or closed,
 * and the line under it says "Saved" only while what is in the box is what the server holds.
 */
export function AnswerText({ draft, limits, save, onContinue, afterRecording = false }: Props) {
  const id = useId();
  const [text, setText] = useState(draft.answerText ?? "");
  const [status, setStatus] = useState<"" | "saved" | "failed">("");
  /** What is in the box isn't what was last saved: a save is on its way, or the last one failed. */
  const [unsaved, setUnsaved] = useState(false);
  const [short, setShort] = useState(false);
  const [pending, setPending] = useState(false);
  const saved = useRef(draft.answerText ?? "");
  const latest = useRef(text);
  const busy = useRef(false);

  useEffect(() => {
    latest.current = text;
  });

  /** Save what is typed, if it changed. Never two saves at once: the one on its way also saves what is typed meanwhile. */
  async function persist(options?: SaveOptions): Promise<boolean> {
    if (busy.current) return false;
    if (latest.current.trim() === saved.current.trim()) return true;
    busy.current = true;
    try {
      while (latest.current.trim() !== saved.current.trim()) {
        const value = latest.current;
        const next = await save({ answerText: value }, options);
        if (!next) {
          setStatus("failed");
          return false;
        }
        saved.current = value;
      }
      setUnsaved(false);
      setStatus("saved");
      return true;
    } finally {
      busy.current = false;
    }
  }

  useSaveOnHide(() => void persist({ leaving: true }));

  // A save that failed for want of a connection is made again when the connection is back.
  useEffect(() => {
    const online = () => void persist();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist reads refs
  }, []);

  // A pause in typing saves the answer.
  useEffect(() => {
    if (text.trim() === saved.current.trim()) return;
    const timer = window.setTimeout(() => void persist(), 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist reads refs
  }, [text]);

  async function proceed() {
    if (pending) return;
    if (text.trim().length < MIN_ANSWER) return setShort(true);
    setPending(true);
    try {
      // A save in flight finishes first; then anything typed since is saved.
      while (busy.current) await new Promise((resolve) => window.setTimeout(resolve, 100));
      if (!(await persist())) return; // the save failed, and the page has said why
      await onContinue();
    } finally {
      setPending(false);
    }
  }

  const count = text.trim().length;
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={`${id}-answer`} className="text-sm font-medium text-ink">
        {afterRecording ? "Type what you said" : "Your answer"}
      </label>
      <ul id={`${id}-prompts`} className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-relaxed text-charcoal">
        {PROMPTS.map((prompt) => <li key={prompt}>{prompt}</li>)}
      </ul>
      <Textarea
        id={`${id}-answer`}
        rows={9}
        maxLength={limits.answerCharacters}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setShort(false);
          setUnsaved(event.target.value.trim() !== saved.current.trim());
          setStatus((now) => (now === "failed" ? "" : now));
        }}
        onBlur={() => void persist()}
        readOnly={pending}
        aria-describedby={`${id}-prompts ${id}-count`}
        aria-invalid={short || undefined}
        placeholder="For example: At a payments company, our checkout was slow at peak times. I…"
        className={`${NO_ZOOM} resize-y`}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone">
        <p id={`${id}-count`}>
          {count.toLocaleString("en-US")} of {limits.answerCharacters.toLocaleString("en-US")} characters
        </p>
        <p role="status" aria-live="polite">{unsaved ? (status === "failed" ? "Not saved yet" : "Saving…") : status === "saved" ? "Saved" : ""}</p>
      </div>
      {short && <p role="alert" className="text-[13px] text-danger">Write a few sentences about work you&apos;ve done, so there is something to read.</p>}
      <div>
        <Button size="lg" loading={pending} onClick={() => void proceed()} className="w-full sm:w-auto">
          {pending ? "Saving…" : "Continue"}
        </Button>
      </div>
    </div>
  );
}
