"use client";

import { ChevronLeft, ChevronRight, Columns3, Flag, MessageCircleQuestion, SlidersHorizontal, Star } from "lucide-react";
import { useId } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { MAX_COMPARED, supportSummary } from "@/lib/evidence-review";
import { methodLabel } from "@/lib/intake";
import { cn } from "@/lib/utils";
import { STATUS_LABELS } from "@/types/career";
import type { QueueFilters, QueueItem, QueuePage, ScreeningCriterion } from "@/types/screening";

const STAGES = ["sourced", "screening", "interview", "offer", "hired"];
const DOT: Record<string, string> = {
  evidenced: "bg-success",
  partially_evidenced: "bg-caution",
  related: "bg-brand",
  needs_verification: "bg-caution",
  not_evidenced: "bg-ink/20",
};
const DECISIONS = { advance: "Advance", hold: "Hold", decline: "Decline" } as const;

type Props = {
  page: QueuePage | undefined;
  loading: boolean;
  error?: string;
  filters: QueueFilters;
  onFilters: (filters: QueueFilters) => void;
  criteria: ScreeningCriterion[];
  selected: string | null;
  onSelect: (applicationId: string) => void;
  /** The applicants chosen to be read side by side (up to four), and what choosing one and opening the view do. */
  compared: string[];
  onCompare: (applicationId: string) => void;
  onOpenCompare: () => void;
};

/**
 * Left panel: the job's applicants, filtered and explained, 5, 10 or 20 at a time. The filters start closed, so the
 * people are what you see first; the note above the list says in words which ones are on.
 */
export function QueuePanel({ page, loading, error, filters, onFilters, criteria, selected, onSelect, compared, onCompare, onOpenCompare }: Props) {
  const id = useId();
  const change = (update: Partial<QueueFilters>) => onFilters({ ...filters, ...update, page: update.page ?? 1 });
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  const pages = page ? Math.max(1, Math.ceil(page.total / page.pageSize)) : 1;

  return (
    <section aria-label="Applicants" className="flex min-w-0 flex-col gap-3">
      <details className="rounded-[14px] bg-overlay/70 ring-1 ring-ink/[0.06]">
        <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium text-ink">
          <SlidersHorizontal aria-hidden className="size-4 text-stone" /> Filters and order
        </summary>
        <div className="flex flex-col gap-3 px-4 pb-4">
          {!page?.blindReview && (
            <div>
              <label htmlFor={`${id}-q`} className="text-[12.5px] font-medium text-ink">Name</label>
              <Input id={`${id}-q`} value={filters.q} onChange={(event) => change({ q: event.target.value })} className="mt-1 h-9" />
            </div>
          )}
          <fieldset>
            <legend className="text-[12.5px] font-medium text-ink">Stage</legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {STAGES.map((stage) => (
                <Chip key={stage} pressed={filters.stage.includes(stage)} onClick={() => change({ stage: toggle(filters.stage, stage) })}>
                  {stage[0].toUpperCase() + stage.slice(1)}
                </Chip>
              ))}
            </div>
          </fieldset>
          {criteria.length > 0 && (
            <fieldset>
              <legend className="text-[12.5px] font-medium text-ink">Evidence</legend>
              <ul className="mt-1 flex flex-col gap-1">
                {criteria.map((criterion) => {
                  const value = filters.described.includes(criterion.id) ? "described" : filters.evidenced.includes(criterion.id) ? "shows" : filters.missing.includes(criterion.id) ? "missing" : "";
                  return (
                    <li key={criterion.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                      <label htmlFor={`${id}-${criterion.id}`} className="min-w-0 truncate text-charcoal">{criterion.label}</label>
                      <Select
                        id={`${id}-${criterion.id}`}
                        value={value}
                        className="h-8 w-36 text-[12px]"
                        onChange={(event) => {
                          const without = (list: string[]) => list.filter((item) => item !== criterion.id);
                          const choice = event.target.value;
                          change({
                            evidenced: choice === "shows" ? [...without(filters.evidenced), criterion.id] : without(filters.evidenced),
                            missing: choice === "missing" ? [...without(filters.missing), criterion.id] : without(filters.missing),
                            described: choice === "described" ? [...without(filters.described), criterion.id] : without(filters.described),
                          });
                        }}
                      >
                        <option value="">Any</option>
                        <option value="shows">Shows it</option>
                        <option value="described">Described an example</option>
                        <option value="missing">Doesn&apos;t show it</option>
                      </Select>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
          <div className="flex flex-wrap gap-1.5">
            <Chip pressed={filters.shortlisted} onClick={() => change({ shortlisted: !filters.shortlisted })}>Shortlisted</Chip>
            <Chip pressed={filters.unreviewed} onClick={() => change({ unreviewed: !filters.unreviewed })}>No decision yet</Chip>
            <Chip pressed={filters.hasConflicts} onClick={() => change({ hasConflicts: !filters.hasConflicts })}>Worth clarifying</Chip>
            <Chip pressed={filters.flagged} onClick={() => change({ flagged: !filters.flagged })}>Flagged</Chip>
            <Chip pressed={filters.assigned === "me"} onClick={() => change({ assigned: filters.assigned === "me" ? null : "me" })}>Assigned to me</Chip>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={`${id}-after`} className="text-[12.5px] font-medium text-ink">Applied from</label>
              <Input id={`${id}-after`} type="date" value={filters.appliedAfter} onChange={(event) => change({ appliedAfter: event.target.value })} className="mt-1 h-9" />
            </div>
            <div>
              <label htmlFor={`${id}-before`} className="text-[12.5px] font-medium text-ink">Applied to</label>
              <Input id={`${id}-before`} type="date" value={filters.appliedBefore} onChange={(event) => change({ appliedBefore: event.target.value })} className="mt-1 h-9" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={`${id}-order`} className="text-[12.5px] font-medium text-ink">Order</label>
              <Select id={`${id}-order`} value={filters.order} className="mt-1 h-9 text-[13px]" onChange={(event) => change({ order: event.target.value as QueueFilters["order"] })}>
                <option value="applied">Applied first</option>
                <option value="criteria_shown">Most criteria shown</option>
              </Select>
            </div>
            <div>
              <label htmlFor={`${id}-size`} className="text-[12.5px] font-medium text-ink">Show</label>
              <Select id={`${id}-size`} value={String(filters.pageSize)} className="mt-1 h-9 text-[13px]" onChange={(event) => change({ pageSize: Number(event.target.value) as QueueFilters["pageSize"] })}>
                <option value="5">5</option>
                <option value="10">10</option>
                <option value="20">20</option>
              </Select>
            </div>
          </div>
        </div>
      </details>

      {page && (
        <div aria-live="polite" className="rounded-[12px] bg-accent-soft/60 px-3.5 py-2.5 text-[12.5px] text-ink ring-1 ring-brand-ink/10">
          <p className="font-medium">{page.total} applicant{page.total === 1 ? "" : "s"}</p>
          <ul className="mt-1 list-disc pl-4 text-charcoal">{page.explanation.map((line) => <li key={line}>{line}</li>)}</ul>
          <p className="mt-1 text-stone">{page.order}</p>
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      {loading && !page && <p className="text-[13px] text-stone">Loading applicants…</p>}

      {page && page.items.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-stone" aria-live="polite">
            {compared.length ? `${compared.length} chosen to compare (up to ${MAX_COMPARED}).` : `Tick up to ${MAX_COMPARED} applicants to read them side by side.`}
          </p>
          <Button size="sm" variant="secondary" disabled={compared.length < 2} onClick={onOpenCompare} className="min-h-11 sm:min-h-8">
            <Columns3 aria-hidden /> Compare
          </Button>
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {page?.items.map((item) => {
          const chosen = compared.includes(item.applicationId);
          return (
            <li key={item.applicationId}>
              <QueueRow
                item={item}
                active={item.applicationId === selected}
                onSelect={() => onSelect(item.applicationId)}
                summary={item.screened ? supportSummary(item.support, criteria.map((criterion) => criterion.id), page.supportLevels) : ""}
              />
              {page.items.length > 1 && (
                <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 px-3.5 text-[12px] text-charcoal sm:min-h-7">
                  <input
                    type="checkbox"
                    checked={chosen}
                    disabled={!chosen && compared.length >= MAX_COMPARED}
                    onChange={() => onCompare(item.applicationId)}
                    className="size-4 accent-[var(--color-brand)]"
                  />
                  Compare <span className="sr-only">{item.name}</span>
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {page && page.items.length === 0 && <p className="rounded-[12px] border border-dashed border-border-strong/60 px-4 py-6 text-center text-[13px] text-stone">No applicants match these filters.</p>}

      {page && pages > 1 && (
        <nav aria-label="Applicant pages" className="flex items-center justify-between">
          <Button size="sm" variant="ghost" disabled={filters.page <= 1} onClick={() => change({ page: filters.page - 1 })}><ChevronLeft aria-hidden /> Previous</Button>
          <span className="text-[12.5px] text-stone">Page {filters.page} of {pages}</span>
          <Button size="sm" variant="ghost" disabled={filters.page >= pages} onClick={() => change({ page: filters.page + 1 })}>Next <ChevronRight aria-hidden /></Button>
        </nav>
      )}
    </section>
  );
}

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "min-h-8 rounded-full px-3 text-[12.5px] font-medium ring-1 transition-colors",
        pressed ? "bg-brand text-on-brand ring-brand" : "bg-overlay text-charcoal ring-ink/10 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function QueueRow({ item, active, onSelect, summary }: { item: QueueItem; active: boolean; onSelect: () => void; summary: string }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={active || undefined}
      className={cn(
        "flex w-full flex-col gap-2 rounded-[14px] px-3.5 py-3 text-left ring-1 transition-[background-color,box-shadow]",
        active ? "bg-glass-strong shadow-soft ring-brand/40" : "bg-overlay/70 ring-ink/[0.06] hover:bg-overlay",
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{item.name}</span>
          <span className="block text-[12px] text-stone">
            {item.stage[0].toUpperCase() + item.stage.slice(1)} · Applied {new Date(item.appliedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            {item.assignedName && ` · ${item.assignedName}`}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {item.shortlisted && (
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[11.5px] font-medium text-brand-ink">
              <Star aria-hidden className="size-3 fill-current" /> Shortlisted
            </span>
          )}
          {item.decision && <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11.5px] font-medium text-charcoal">{DECISIONS[item.decision]}</span>}
        </span>
      </span>
      {item.method !== "resume" && <span className="text-[12px] text-charcoal">{methodLabel(item.method)}{item.hasRecording && " · recording kept private"}</span>}
      {item.screened ? (
        <span className="flex flex-wrap gap-1" aria-label={item.criteria.map((result) => `${result.label}: ${STATUS_LABELS[result.override ?? result.status]}`).join(", ")}>
          {item.criteria.map((result) => (
            <span key={result.criterionId} aria-hidden title={`${result.label}: ${STATUS_LABELS[result.override ?? result.status]}`} className={cn("size-2.5 rounded-full", DOT[result.override ?? result.status])} />
          ))}
        </span>
      ) : (
        <span className="text-[12px] text-stone">Not screened yet</span>
      )}
      {summary && <span className="text-[12px] leading-snug text-charcoal">{summary}</span>}
      {(item.stale || item.reviewFlag || item.openClarifications > 0 || item.pendingSubmissions > 0) && (
        <span className="flex flex-wrap gap-2 text-[11.5px] text-charcoal">
          {item.stale && <span>Screened on an earlier version</span>}
          {item.reviewFlag && <span className="inline-flex items-center gap-1"><Flag aria-hidden className="size-3" /> Flagged</span>}
          {item.openClarifications > 0 && <span className="inline-flex items-center gap-1"><MessageCircleQuestion aria-hidden className="size-3" /> Awaiting answer</span>}
          {item.pendingSubmissions > 0 && <span>New material to review</span>}
        </span>
      )}
    </button>
  );
}
