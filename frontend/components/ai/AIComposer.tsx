"use client";

import { LoaderCircle, SendHorizontal, Square } from "lucide-react";
import { useState, type ReactNode, type Ref } from "react";

import { Textarea } from "@/components/ui/Textarea";
import { cn } from "@/lib/utils";

type AIComposerProps = {
  id: string;
  label: string;
  placeholder: string;
  suggestions: string[];
  pending: boolean;
  onSend: (prompt: string) => void;
  /** Stop the answer being written. Without it, the button shows progress while pending. */
  onStop?: () => void;
  textareaRef?: Ref<HTMLTextAreaElement>;
  /** More controls beside the send button, e.g. the recruiter assistant's microphone. */
  extraActions?: ReactNode;
  className?: string;
};

/** A suggested prompt. Also used for shortcuts into Ask AI, so they look the same everywhere. */
export const suggestionChipStyles =
  "inline-flex h-8 items-center rounded-full border border-border-strong bg-surface-raised px-3.5 text-[13px] font-medium text-charcoal transition-[background-color,border-color,color,transform] duration-200 hover:-translate-y-px hover:border-accent/60 hover:text-brand-ink active:translate-y-0 disabled:pointer-events-none disabled:opacity-50";

/** Prompt box with quick actions. Enter sends, Shift+Enter adds a line, quick actions send at once. */
export function AIComposer({ id, label, placeholder, suggestions, pending, onSend, onStop, textareaRef, extraActions, className }: AIComposerProps) {
  const [value, setValue] = useState("");

  function submit() {
    const prompt = value.trim();
    if (!prompt || pending) return;
    onSend(prompt);
    setValue("");
  }

  return (
    <form
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Textarea
        id={id}
        ref={textareaRef}
        rows={2}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder}
        aria-describedby={`${id}-hint`}
        className="field-sizing-content max-h-40 min-h-[3.75rem] rounded-[14px] px-3.5 py-2.5"
      />
      <p id={`${id}-hint`} className="sr-only">
        Press Enter to send and Shift plus Enter for a new line.
      </p>
      <div className="mt-3 flex items-end gap-3">
        <div role="group" aria-label="Suggested prompts" className="flex flex-1 flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={pending}
              onClick={() => onSend(suggestion)}
              className={suggestionChipStyles}
            >
              {suggestion}
            </button>
          ))}
        </div>
        {extraActions}
        <button
          type={pending ? "button" : "submit"}
          onClick={pending ? onStop : undefined}
          disabled={pending ? !onStop : !value.trim()}
          aria-label={pending ? (onStop ? "Stop generating" : "Working…") : "Send"}
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-full border border-brand bg-brand text-on-brand shadow-[0_6px_16px_-8px_rgb(47_107_255/0.8)] transition-[border-color,background-color,opacity,transform] duration-200 hover:border-brand-hover hover:bg-brand-hover active:scale-95 disabled:opacity-40 disabled:shadow-none",
            pending && "border-brand-hover bg-brand-hover",
          )}
        >
          {pending ? (
            onStop ? (
              <Square aria-hidden className="size-3.5 fill-current" />
            ) : (
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
            )
          ) : (
            <SendHorizontal aria-hidden className="size-4" />
          )}
        </button>
      </div>
    </form>
  );
}
