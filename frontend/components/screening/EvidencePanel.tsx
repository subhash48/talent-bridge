"use client";

import { CalendarClock, EyeOff, FileText, History, Info, RotateCw, UserRound } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";

import { StatusBadge } from "@/components/copilot/parts";
import { Button } from "@/components/ui/Button";
import type { Identity, ScreeningDetail } from "@/types/screening";

type Props = {
  detail: ScreeningDetail;
  identity: Identity | null;
  onReveal: () => void;
  onRescreen: () => void;
  busy: boolean;
  /** Evidence-first review of the same application (the shortlist, each criterion's support and its sources),
   * shown straight after the heading and before the résumé. */
  children?: ReactNode;
};

/** Marks every quoted passage inside the résumé text, so a reviewer sees each finding where it was written. */
export function highlight(text: string, quotes: string[]): ReactNode[] {
  const wanted = [...new Set(quotes.filter((quote) => quote.length >= 4))].sort((a, b) => b.length - a.length);
  if (!wanted.length) return [text];
  const pattern = new RegExp(`(${wanted.map((quote) => quote.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(pattern).map((part, index) =>
    wanted.includes(part) ? <mark key={index} className="rounded-sm bg-sky/70 px-0.5 text-ink">{part}</mark> : <Fragment key={index}>{part}</Fragment>,
  );
}

/** Centre panel: who (or, in blind review, an anonymous label), the résumé with its evidence marked, the timeline,
 * what's worth clarifying, and the record of every screening run. */
export function EvidencePanel({ detail, identity, onReveal, onRescreen, busy, children }: Props) {
  const [showRuns, setShowRuns] = useState(false);
  const quotes = detail.results.flatMap((result) => result.evidence.map((item) => item.quote));
  const stale = detail.criteriaVersion !== null && detail.currentVersion !== null && detail.criteriaVersion !== detail.currentVersion;

  return (
    <section aria-label="Application" className="flex min-w-0 flex-col gap-4">
      <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[1.0625rem] font-semibold text-ink">
              {detail.blindReview && !identity ? <EyeOff aria-hidden className="size-4 text-stone" /> : <UserRound aria-hidden className="size-4 text-stone" />}
              {identity?.name ?? detail.name}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-stone">
              {[detail.stage[0].toUpperCase() + detail.stage.slice(1), `Applied ${new Date(detail.appliedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`,
                (identity?.location ?? detail.location) || null, detail.availability.length ? `Available ${detail.availability.map((day) => day.slice(0, 3)).join(", ")}` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {(identity?.email ?? detail.email) && <p className="mt-1 text-[12.5px] text-charcoal">{identity?.email ?? detail.email}{(identity?.phone ?? detail.phone) && ` · ${identity?.phone ?? detail.phone}`}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {detail.blindReview && !identity && (
              <Button size="sm" variant="secondary" onClick={onReveal}>Reveal identity</Button>
            )}
            <Button size="sm" variant="secondary" onClick={onRescreen} disabled={busy}>
              <RotateCw aria-hidden /> {detail.runs.length ? "Screen again" : "Screen"}
            </Button>
          </div>
        </div>
        {detail.blindReview && (
          <p className="mt-3 text-[12px] text-stone">
            Blind review: names, contact details and addresses are withheld by Hirvello{identity ? ". You revealed this applicant; that's recorded." : ". Revealing is recorded in the audit trail."}
          </p>
        )}
        {stale && (
          <p className="mt-3 rounded-[10px] bg-caution/[0.08] px-3 py-2 text-[12.5px] text-ink ring-1 ring-caution/20">
            Screened against criteria version {detail.criteriaVersion}; the current version is {detail.currentVersion}. Screen again to use it. The earlier result is kept.
          </p>
        )}
      </div>

      {children}

      {detail.experienceNote && (
        <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
          <h3 className="text-[13px] font-semibold text-ink">Their application answer</h3>
          <p className="mt-1 text-[13px] whitespace-pre-line text-charcoal">{detail.experienceNote}</p>
        </div>
      )}

      <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-ink"><FileText aria-hidden className="size-4 text-stone" /> Résumé</h3>
        {detail.resumeText ? (
          <pre className="mt-2 max-h-[32rem] overflow-y-auto font-sans text-[13px] leading-relaxed whitespace-pre-wrap text-charcoal">{highlight(detail.resumeText, quotes)}</pre>
        ) : (
          <p className="mt-2 text-[13px] text-stone">No readable résumé came with this application. Ask the candidate, or screen on what they wrote.</p>
        )}
        <p className="mt-2 text-[11.5px] text-stone">Highlighted passages are the evidence on the right. The résumé is shown as sent; it is never changed.</p>
      </div>

      {(detail.timeline.label || detail.conflicts.length > 0) && (
        <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
          <h3 className="flex items-center gap-2 text-[13px] font-semibold text-ink"><CalendarClock aria-hidden className="size-4 text-stone" /> Experience over time</h3>
          {detail.timeline.label && (
            <p className="mt-1 text-[13px] text-charcoal">
              {detail.timeline.label} of dated work, overlaps counted once.{detail.timeline.uncertain && " Some dates are years only, so months are approximate."}
            </p>
          )}
          {detail.timeline.overlaps?.map((overlap) => (
            <p key={`${overlap.first}-${overlap.second}`} className="mt-1 text-[12.5px] text-stone">
              {overlap.first} and {overlap.second} overlap by {overlap.months} months.
            </p>
          ))}
          <p className="mt-1 text-[11.5px] text-stone">Time between roles isn&apos;t shown or used.</p>
          {detail.conflicts.length > 0 && (
            <>
              <h4 className="mt-3 text-[12.5px] font-semibold text-ink">Worth clarifying</h4>
              <ul className="mt-1 flex flex-col gap-1.5">
                {detail.conflicts.map((conflict) => (
                  <li key={conflict.message} className="text-[12.5px] text-charcoal">
                    {conflict.message} <span className="text-stone">You could ask: &ldquo;{conflict.question}&rdquo;</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <div className="rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
        <button type="button" onClick={() => setShowRuns(!showRuns)} aria-expanded={showRuns} className="flex w-full items-center gap-2 text-left text-[13px] font-semibold text-ink">
          <History aria-hidden className="size-4 text-stone" /> Screening record ({detail.runs.length} run{detail.runs.length === 1 ? "" : "s"})
        </button>
        {showRuns && (
          <ul className="mt-2 flex flex-col gap-1.5 text-[12.5px] text-charcoal">
            {detail.runs.map((run) => (
              <li key={run.id}>
                {new Date(run.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · criteria v{run.criteriaVersion} · {run.parserVersion} · {run.model}
                {run.unsupportedClaims > 0 && ` · ${run.unsupportedClaims} AI claim${run.unsupportedClaims === 1 ? "" : "s"} dropped as unsupported`}
              </li>
            ))}
            {detail.audit.slice(0, 15).map((event) => (
              <li key={`${event.action}-${event.createdAt}`} className="flex items-start gap-1.5 text-stone">
                <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" /> {event.action.replace("screening.", "").replaceAll("_", " ")} by {event.actor ?? event.actorRole} · {new Date(event.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
              </li>
            ))}
          </ul>
        )}
      </div>

      {detail.results.length === 0 && (
        <p className="text-[13px] text-stone">Not screened yet. Choose Screen to read their material against the job&apos;s approved criteria.</p>
      )}
      {detail.results.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-stone">
          Statuses: {(["evidenced", "partially_evidenced", "related", "needs_verification", "not_evidenced"] as const).map((status) => <StatusBadge key={status} status={status} />)}
        </p>
      )}
    </section>
  );
}
