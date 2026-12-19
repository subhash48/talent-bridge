"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AIMessageContent } from "@/components/ai/AIMessageContent";
import { BobbyThinking } from "@/components/ai/BobbyThinking";
import { BobbyAvatar } from "@/components/bobby/Bobby";
import { cn } from "@/lib/utils";

export type AIMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "thinking" | "streaming" | "done" | "error";
  sources?: { type: string; id: string; label: string }[];
};

export function AIThread({ messages, className }: { messages: AIMessage[]; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const last = messages.at(-1);
  const busy = last?.status === "thinking" || last?.status === "streaming";

  // Follow the answer as it streams in.
  useEffect(() => {
    const container = containerRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages.length, last?.content]);

  return (
    <div
      ref={containerRef}
      role="log"
      aria-label="Conversation with Bobby"
      aria-live="polite"
      aria-busy={busy}
      className={cn("flex flex-col gap-3.5 overflow-y-auto overscroll-contain pr-1", className)}
    >
      {messages.map((message) =>
        message.role === "user" ? (
          <p
            key={message.id}
            className="max-w-[85%] animate-rise self-end rounded-[18px] rounded-br-[6px] bg-brand px-3.5 py-2 text-sm leading-relaxed text-on-brand"
          >
            {message.content}
          </p>
        ) : (
          <AssistantMessage key={message.id} message={message} />
        ),
      )}
    </div>
  );
}

function AssistantMessage({ message }: { message: AIMessage }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content.replace(/\*\*/g, ""));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex animate-rise gap-2.5">
      <BobbyAvatar size="1.75rem" state={message.status === "thinking" ? "thinking" : message.status === "streaming" ? "speaking" : "idle"} />
      <div className="min-w-0 flex-1 pt-0.5 text-sm leading-relaxed text-charcoal">
        {message.status === "thinking" ? (
          <BobbyThinking />
        ) : message.status === "error" ? (
          <p className="text-danger">{message.content}</p>
        ) : (
          <AIMessageContent text={message.content} streaming={message.status === "streaming"} />
        )}

        {message.status === "done" && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-faint">
            {message.sources?.map((source) => (
              <span key={`${source.type}-${source.id}`} className="rounded-full bg-ink/[0.05] px-2 py-0.5 ring-1 ring-ink/10">
                {source.label}
              </span>
            ))}
            <button
              type="button"
              onClick={copy}
              className="ml-auto inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-stone transition-colors hover:bg-ink/[0.06] hover:text-ink"
            >
              {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
