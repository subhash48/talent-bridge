"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { suggestionChipStyles } from "@/components/ai/AIComposer";
import { BobbyAvatar } from "@/components/bobby/Bobby";
import { buttonStyles } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { rememberAskAIQuestion } from "@/lib/ask-ai";
import { cn } from "@/lib/utils";

type AskAIEntryProps = {
  title?: string;
  description: string;
  /** Suggested questions (from lib/ask-ai.ts); each opens Ask AI and asks it. */
  prompts: readonly string[];
  className?: string;
};

/** A small way into Ask Bobby. The conversation itself has its own page. */
export function AskAIEntry({ title = "Ask Bobby", description, prompts, className }: AskAIEntryProps) {
  return (
    <Card className={cn("flex flex-col gap-3 p-5 sm:p-5 xl:flex-row xl:items-center xl:justify-between", className)}>
      <div className="flex items-center gap-3">
        <BobbyAvatar size="2.5rem" />
        <div className="min-w-0">
          <h2 className="text-base font-bold tracking-[-0.015em] text-ink">{title}</h2>
          <p className="text-[13px] text-stone">{description}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 xl:justify-end">
        {prompts.map((prompt) => (
          <Link key={prompt} href="/candidate/ai" onClick={() => rememberAskAIQuestion(prompt)} className={suggestionChipStyles}>
            {prompt}
          </Link>
        ))}
        <Link href="/candidate/ai" className={buttonStyles({ variant: "ai", size: "sm" })}>
          Ask Bobby <ArrowRight />
        </Link>
      </div>
    </Card>
  );
}
