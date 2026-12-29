"use client";

import { Trash2, Undo2 } from "lucide-react";
import { useId } from "react";

import { NO_ZOOM } from "@/components/careers/applyFields";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { exampleTitle, FIELD_LABELS, gapNote, provenance } from "@/lib/intake";
import { clock } from "@/lib/recording";
import { cn } from "@/lib/utils";
import { STATEMENT_FIELDS, type Statement, type StatementField } from "@/types/intake";

/** What the person has changed on this page and not yet seen saved: typed text per detail, tools as typed, include. */
export type ExampleEdit = { include?: boolean; fields?: Partial<Record<StatementField, string>>; tools?: string };

// The API's limits (backend/app/services/intake/statements.py LIMITS).
const LIMITS: Record<StatementField, number> = { title: 160, role: 160, employer: 160, period: 80, context: 1200, action: 1200, outcome: 800, metric: 400, artifactUrl: 500 };

type Props = {
  statement: Statement;
  number: number;
  edit: ExampleEdit | undefined;
  onEdit: (edit: ExampleEdit) => void;
  /** Only an example the person added themselves can be removed; the others are left out instead. */
  onRemove?: () => void;
  /** In the career profile nothing is being sent: no "Send this example" box, and no note of where each detail came from. */
  profile?: boolean;
};

/**
 * One work example, every detail editable. Each detail says whose words it is (read from the answer, a reply to a
 * follow-up, typed in here), and one that was changed keeps what was read beside it, with a way to put it back.
 */
export function ExampleCard({ statement, number, edit, onEdit, onRemove, profile = false }: Props) {
  const id = useId();
  const included = profile || (edit?.include ?? statement.include);
  const tools = edit?.tools ?? statement.tools.value.join(", ");
  const valueOf = (name: StatementField) => edit?.fields?.[name] ?? statement.fields[name]?.value ?? "";
  const setField = (name: StatementField, value: string) => onEdit({ ...edit, fields: { ...edit?.fields, [name]: value } });
  const title = valueOf("title").trim() || exampleTitle(statement);

  return (
    <li className={cn("rounded-[16px] border p-4 sm:p-5", included ? "border-border bg-surface-raised" : "border-dashed border-border bg-transparent")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 text-[0.9375rem] font-semibold text-ink">
          <span className="text-stone">Example {number}: </span>
          <span className="break-words">{title}</span>
        </h3>
        {!profile && (
          <label htmlFor={`${id}-include`} className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 text-[13px] text-charcoal sm:min-h-0">
            <input id={`${id}-include`} type="checkbox" checked={included} onChange={(event) => onEdit({ ...edit, include: event.target.checked })} className="size-4 accent-[var(--color-brand)]" />
            Send this example
          </label>
        )}
      </div>

      {!included ? (
        <p className="mt-2 text-[13px] text-stone">Left out. It won&apos;t be part of this application.</p>
      ) : (
        <>
          {statement.quote && (
            <figure className="mt-3">
              <figcaption className="text-xs font-medium text-stone">
                From this part of your answer
                {statement.quote.startMs !== null && ` (at ${clock(statement.quote.startMs)})`}
              </figcaption>
              <blockquote className="mt-1 border-l-2 border-brand/30 pl-3 text-[13px] leading-relaxed text-charcoal">{statement.quote.text}</blockquote>
            </figure>
          )}
          {statement.gaps.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1.5">
              {statement.gaps.map((gap) => (
                <li key={gap} className="rounded-[10px] bg-ink/[0.04] px-3 py-2 text-[13px] leading-relaxed text-charcoal">{gapNote(gap)}</li>
              ))}
            </ul>
          )}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {STATEMENT_FIELDS.map((name) => {
              const meta = FIELD_LABELS[name];
              const field = statement.fields[name];
              const value = valueOf(name);
              const tag = value.trim() && !profile ? provenance(field) : null;
              const control = { id: `${id}-${name}`, value, maxLength: LIMITS[name], "aria-describedby": `${id}-${name}-hint`, className: NO_ZOOM, onChange: (event: { target: { value: string } }) => setField(name, event.target.value) };
              return (
                <div key={name} className={cn("flex min-w-0 flex-col gap-1.5", meta.long && "sm:col-span-2")}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <label htmlFor={control.id} className="text-[13px] font-medium text-ink">{meta.label}</label>
                    {tag && <span className="text-xs text-stone">{tag}</span>}
                  </div>
                  {meta.long ? <Textarea rows={3} {...control} className={`${NO_ZOOM} resize-y`} /> : <Input type={name === "artifactUrl" ? "url" : "text"} {...control} />}
                  <p id={`${id}-${name}-hint`} className="text-xs leading-relaxed text-stone">{meta.hint}</p>
                  {field?.edited && field.original && (
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-charcoal">
                      <span className="min-w-0 break-words">What was read: &ldquo;{field.original}&rdquo;</span>
                      <button type="button" onClick={() => setField(name, field.original ?? "")} className="inline-flex min-h-11 items-center gap-1 font-medium text-brand-ink underline-offset-4 hover:underline sm:min-h-0">
                        <Undo2 aria-hidden className="size-3.5" /> Put it back
                      </button>
                    </p>
                  )}
                </div>
              );
            })}
            <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <label htmlFor={`${id}-tools`} className="text-[13px] font-medium text-ink">Tools and methods you used</label>
                {tools.trim() && !profile && <span className="text-xs text-stone">{provenance(statement.tools)}</span>}
              </div>
              <Input id={`${id}-tools`} value={tools} maxLength={600} aria-describedby={`${id}-tools-hint`} className={NO_ZOOM} onChange={(event) => onEdit({ ...edit, tools: event.target.value })} />
              <p id={`${id}-tools-hint`} className="text-xs leading-relaxed text-stone">Separate them with commas. Only the ones you used in this piece of work.</p>
            </div>
          </div>
          {onRemove && (
            <div className="mt-4">
              <Button variant="ghost" size="sm" onClick={onRemove} className="min-h-11 sm:min-h-8">
                <Trash2 aria-hidden /> {profile ? "Remove from my profile" : "Remove this example"}
              </Button>
            </div>
          )}
        </>
      )}
    </li>
  );
}
