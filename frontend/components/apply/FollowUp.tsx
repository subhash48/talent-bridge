"use client";

import { useId, useState } from "react";

import { NO_ZOOM } from "@/components/careers/applyFields";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import type { FollowUpQuestion } from "@/types/intake";

type Choice = "answer" | "skip" | "unknown";

type Props = {
  question: FollowUpQuestion;
  /** Resolves to whether the reply was saved. */
  onReply: (choice: Choice, answer?: string) => Promise<boolean>;
};

/**
 * One short question about something the answer left unsaid, such as which part the person did themselves. At
 * most three are ever asked, one at a time, and each can be skipped: a skipped fact simply stays unknown.
 */
export function FollowUp({ question, onReply }: Props) {
  const id = useId();
  const [answer, setAnswer] = useState("");
  const [empty, setEmpty] = useState(false);
  const [pending, setPending] = useState<Choice | null>(null);

  async function reply(choice: Choice) {
    if (pending) return;
    if (choice === "answer" && !answer.trim()) return setEmpty(true);
    setPending(choice);
    const saved = await onReply(choice, choice === "answer" ? answer.trim() : undefined);
    setPending(null);
    if (saved) setAnswer("");
  }

  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); void reply("answer"); }} className="flex flex-col gap-3">
      <p className="text-xs font-medium text-stone">
        Question {question.number} of {question.of}
      </p>
      {question.about && <p className="border-l-2 border-brand/30 pl-3 text-[13px] leading-relaxed text-charcoal">About: {question.about}</p>}
      <label htmlFor={`${id}-reply`} className="text-base font-medium text-ink">
        {question.question}
      </label>
      <Textarea
        id={`${id}-reply`}
        rows={4}
        maxLength={2000}
        value={answer}
        onChange={(event) => { setAnswer(event.target.value); setEmpty(false); }}
        readOnly={pending !== null}
        aria-invalid={empty || undefined}
        aria-describedby={`${id}-help`}
        className={`${NO_ZOOM} resize-y`}
      />
      {empty && <p role="alert" className="text-[13px] text-danger">Write your answer, or skip the question.</p>}
      <p id={`${id}-help`} className="text-[13px] leading-relaxed text-charcoal">
        Answer in your own words, without numbers you aren&apos;t sure of. Skipping is fine: nothing is guessed for you, and the hiring team simply sees that it isn&apos;t stated.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" loading={pending === "answer"} disabled={pending !== null} className="w-full sm:w-auto">
          Save answer
        </Button>
        <Button variant="secondary" size="lg" loading={pending === "skip"} disabled={pending !== null} onClick={() => void reply("skip")} className="w-full sm:w-auto">
          Skip
        </Button>
        <Button variant="secondary" size="lg" loading={pending === "unknown"} disabled={pending !== null} onClick={() => void reply("unknown")} className="w-full sm:w-auto">
          I don&apos;t know or can&apos;t share
        </Button>
      </div>
    </form>
  );
}
