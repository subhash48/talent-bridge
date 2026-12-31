"use client";

import { ArrowDown, ArrowUp, Eye, Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { addQuestion, countAdvice, localIssues, move } from "@/lib/application-questions";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api";
import { checkQuestions, questionLibrary, suggestQuestions } from "@/services/application-questions";
import type { Issue, QuestionItem, QuestionLibrary, Suggestion, SuggestInput } from "@/types/application-questions";

let libraryRequest: Promise<QuestionLibrary | null> | null = null;

/** The question library, read once per page. Null when it can't be read: the editor stays hidden. */
export function useQuestionLibrary(): QuestionLibrary | null {
  const [library, setLibrary] = useState<QuestionLibrary | null>(null);
  useEffect(() => {
    libraryRequest ??= questionLibrary().catch(() => {
      libraryRequest = null;
      return null;
    });
    let live = true;
    void libraryRequest.then((found) => live && setLibrary(found));
    return () => {
      live = false;
    };
  }, []);
  return library;
}

type Props = {
  library: QuestionLibrary;
  value: QuestionItem[];
  onChange: (items: QuestionItem[]) => void;
  /** What Bobby suggests questions from. */
  job: SuggestInput;
  disabled?: boolean;
};

/**
 * The questions a job's applicants answer on video, one recording each: from the library, suggested by Bobby, or the
 * employer's own. Each can be edited, made optional, moved or removed, and the whole list previewed as an applicant
 * sees it. The safeguards say at once when a question can't be asked (age, family, health, religion, origin and the
 * like); the API refuses those however they arrive.
 */
export function QuestionsEditor({ library, value, onChange, job, disabled = false }: Props) {
  const id = useId();
  const [checked, setChecked] = useState<{ prompts: string[]; issues: Issue[][]; set: Issue[] } | null>(null);
  const [custom, setCustom] = useState("");
  const [category, setCategory] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const prompts = value.map((item) => item.prompt.trim());
  const key = JSON.stringify(prompts);

  // The safeguards' view of the list, a moment after the last change.
  useEffect(() => {
    const list = JSON.parse(key) as string[];
    if (!list.length) return;
    let live = true;
    const timer = window.setTimeout(() => {
      checkQuestions(list)
        .then((result) => {
          if (!live) return;
          const issues = list.map((_, index) => result.questions.find((item) => item.index === index)?.issues ?? []);
          setChecked({ prompts: list, issues, set: result.set });
        })
        .catch(() => undefined);
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [key]);

  const current = checked && JSON.stringify(checked.prompts) === key ? checked : null;
  const issuesOf = (index: number): Issue[] => {
    const local = localIssues(value[index].prompt);
    return local.length ? local : (current?.issues[index] ?? []);
  };
  const inList = new Set(value.map((item) => item.prompt.trim().toLowerCase()));
  const categories = Array.from(new Map(library.library.map((item) => [item.category, item.categoryLabel])).entries());
  const shown = library.library.filter((item) => (!category || item.category === category) && !inList.has(item.prompt.toLowerCase()));
  const full = value.length >= library.maxQuestions;

  function update(index: number, change: Partial<QuestionItem>) {
    onChange(value.map((item, at) => (at === index ? { ...item, ...change, ...(change.prompt !== undefined && item.source === "library" ? { source: "custom" as const, libraryKey: null } : {}) } : item)));
  }

  async function suggest() {
    setSuggesting(true);
    setSuggestError(null);
    try {
      const found = await suggestQuestions({ ...job, existing: prompts.filter(Boolean) });
      setSuggestions(found.suggestions);
    } catch (error) {
      setSuggestError(errorMessage(error, "Bobby couldn't suggest questions just now."));
    } finally {
      setSuggesting(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <div>
        <h3 id={`${id}-title`} className="text-[0.9375rem] font-semibold text-ink">Application questions</h3>
        <p className="mt-0.5 text-sm text-stone">{countAdvice(value.length, library.recommendedMin, library.recommendedMax, library.maxQuestions, library.answerSeconds)}</p>
      </div>

      {value.length > 0 && (
        <ol className="flex flex-col gap-2">
          {value.map((item, index) => {
            const issues = issuesOf(index);
            const blocked = issues.some((issue) => issue.severity === "blocked");
            return (
              <li key={`${item.id ?? "new"}-${index}`} className={cn("rounded-[12px] border bg-surface-raised p-3", blocked ? "border-danger/50" : "border-border")}>
                <div className="flex items-start gap-2">
                  <span className="mt-2.5 w-5 shrink-0 text-sm font-medium text-stone">{index + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <label htmlFor={`${id}-q${index}`} className="sr-only">Question {index + 1}</label>
                    <Input
                      id={`${id}-q${index}`}
                      value={item.prompt}
                      maxLength={library.maxLength + 50}
                      disabled={disabled}
                      aria-invalid={blocked || undefined}
                      aria-describedby={issues.length ? `${id}-q${index}-issues` : undefined}
                      onChange={(event) => update(index, { prompt: event.target.value })}
                    />
                    {issues.length > 0 && (
                      <ul id={`${id}-q${index}-issues`} className="mt-1.5 flex flex-col gap-0.5">
                        {issues.map((issue) => (
                          <li key={issue.code} className={cn("text-[13px]", issue.severity === "blocked" ? "text-danger" : "text-caution")}>{issue.message}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <label className="inline-flex min-h-8 items-center gap-2 text-[13px] text-charcoal">
                        <input type="checkbox" checked={item.required} disabled={disabled} onChange={(event) => update(index, { required: event.target.checked })} className="size-4 accent-[var(--color-brand)]" />
                        Required
                      </label>
                      <span className="text-xs text-faint">{item.source === "library" ? "From the library" : item.source === "bobby" ? "Suggested by Bobby" : "Your question"}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-0.5">
                    <Button variant="ghost" size="icon-sm" disabled={disabled || index === 0} onClick={() => onChange(move(value, index, -1))} aria-label={`Move question ${index + 1} up`}><ArrowUp aria-hidden /></Button>
                    <Button variant="ghost" size="icon-sm" disabled={disabled || index === value.length - 1} onClick={() => onChange(move(value, index, 1))} aria-label={`Move question ${index + 1} down`}><ArrowDown aria-hidden /></Button>
                    <Button variant="ghost" size="icon-sm" disabled={disabled} onClick={() => onChange(value.filter((_, at) => at !== index))} aria-label={`Remove question ${index + 1}`}><Trash2 aria-hidden /></Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {current?.set.map((issue) => (
        <p key={issue.code} className={cn("text-[13px]", issue.severity === "blocked" ? "text-danger" : "text-stone")}>{issue.message}</p>
      ))}

      {!disabled && !full && (
        <div className="flex flex-col gap-3 rounded-[12px] border border-dashed border-border p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor={`${id}-library`} className="text-xs font-medium text-charcoal">From the library</label>
              <div className="mt-1 flex flex-wrap gap-2">
                <Select id={`${id}-library-category`} aria-label="Library topic" value={category} onChange={(event) => setCategory(event.target.value)} className="h-9 w-auto text-sm">
                  <option value="">All topics</option>
                  {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </Select>
                <Select
                  id={`${id}-library`}
                  value=""
                  onChange={(event) => {
                    const chosen = library.library.find((item) => item.key === event.target.value);
                    if (chosen) onChange(addQuestion(value, { prompt: chosen.prompt, required: true, source: "library", libraryKey: chosen.key }));
                  }}
                  className="h-9 min-w-0 flex-1 text-sm"
                >
                  <option value="">Choose a question…</option>
                  {shown.map((item) => <option key={item.key} value={item.key}>{item.prompt}</option>)}
                </Select>
              </div>
            </div>
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!custom.trim()) return;
              onChange(addQuestion(value, { prompt: custom, required: true, source: "custom" }));
              setCustom("");
            }}
          >
            <div className="min-w-0 flex-1">
              <label htmlFor={`${id}-custom`} className="text-xs font-medium text-charcoal">Your own question</label>
              <Input id={`${id}-custom`} value={custom} maxLength={library.maxLength} onChange={(event) => setCustom(event.target.value)} placeholder="e.g. Tell us about a time you opened or closed a shop." className="mt-1" />
            </div>
            <Button type="submit" variant="secondary" disabled={!custom.trim()}><Plus aria-hidden /> Add</Button>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ai" onClick={() => void suggest()} loading={suggesting} disabled={!job.title.trim()}><Sparkles aria-hidden /> Ask Bobby to suggest questions</Button>
            {suggestError && <span role="alert" className="text-[13px] text-danger">{suggestError}</span>}
          </div>
          {suggestions && (
            <ul className="flex flex-col gap-2" aria-label="Bobby's suggestions">
              {suggestions.length === 0 && <li className="text-sm text-stone">No new suggestions. Your list already covers the basics.</li>}
              {suggestions.filter((item) => !inList.has(item.prompt.toLowerCase())).map((item) => (
                <li key={item.prompt} className="flex items-start justify-between gap-3 rounded-[10px] bg-brand-soft/60 p-2.5">
                  <span className="min-w-0 text-sm text-ink">
                    {item.prompt}
                    {item.why && <span className="block text-xs text-stone">{item.why}</span>}
                  </span>
                  <Button size="sm" variant="secondary" onClick={() => onChange(addQuestion(value, { prompt: item.prompt, required: true, source: item.source, libraryKey: item.libraryKey }))}>
                    <Plus aria-hidden /> Add
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {value.length > 0 && (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setPreviewing(true)}><Eye aria-hidden /> Preview what applicants see</Button>
        </div>
      )}
      <Modal open={previewing} onClose={() => setPreviewing(false)} title="What applicants see" description={`They see every question first, then answer each one in a video of up to ${library.answerSeconds} seconds. They can watch each answer back and record it again before sending.`}>
        <ol className="flex flex-col gap-3">
          {value.map((item, index) => (
            <li key={`${index}-${item.prompt}`} className="rounded-[12px] border border-border p-3">
              <p className="text-xs font-medium text-brand-ink">Question {index + 1} of {value.length}{item.required ? "" : " · optional"}</p>
              <p className="mt-1 text-[0.9375rem] font-semibold text-ink">{item.prompt || "(empty)"}</p>
              <p className="mt-0.5 text-xs text-stone">Up to {library.answerSeconds} seconds</p>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex justify-end"><Button onClick={() => setPreviewing(false)}>Close</Button></div>
      </Modal>
    </section>
  );
}
