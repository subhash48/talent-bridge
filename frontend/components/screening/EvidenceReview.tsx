"use client";

import { BadgeCheck, Lock, PlayCircle, Quote, Star, Undo2 } from "lucide-react";
import { Fragment, useCallback, useId, useState, type ReactNode } from "react";

import { RecordingLoader } from "@/components/media/RecordingLoader";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toaster";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { OWNERSHIP_SHORT, SUPPORT_MEANINGS, citedIn, markedRanges, supportLabel, supportTone, type Range } from "@/lib/evidence-review";
import { methodLabel } from "@/lib/intake";
import { clock } from "@/lib/recording";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api";
import * as evidence from "@/services/evidence";
import { SUPPORT_LEVELS, VERIFICATION_METHODS, type CriterionEvidence, type EvidenceDetail, type EvidenceRow, type StatementView, type VerificationMethod } from "@/types/evidence";

type Props = {
  applicationId: string;
  /** The shortlist or a verification changed: the list beside this shows it too. */
  onChanged: () => void;
};

const CARD = "rounded-[16px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]";
const TONES = {
  strong: "bg-success/[0.1] text-ink ring-success/30",
  some: "bg-caution/[0.1] text-ink ring-caution/30",
  none: "bg-ink/[0.04] text-charcoal ring-ink/10",
} as const;

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** A support level as words on a quiet badge. The words carry it; the tint only helps the eye find them. */
export function SupportBadge({ level, label }: { level: string; label: string }) {
  return <span className={cn("inline-flex min-h-6 shrink-0 items-center rounded-full px-2 text-[12px] font-medium ring-1 ring-inset", TONES[supportTone(level)])}>{label}</span>;
}

/**
 * What an applicant's own material supports for each of the job's approved criteria, with the exact words it rests
 * on, so a shortlist can be made by reading. The recording stays closed: it opens only after a person shortlists
 * the applicant, a recruiter asks, and the candidate agrees, and the API checks that again every time.
 */
export function EvidenceReview({ applicationId, onChanged }: Props) {
  const toast = useToast();
  const load = useCallback(() => evidence.evidenceDetail(applicationId), [applicationId]);
  const query = useLiveQuery(load, { intervalMs: 30_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [seek, setSeek] = useState<{ ms: number } | null>(null);
  const [recordingOpen, setRecordingOpen] = useState(false);
  const data = query.data;

  /** One action at a time. The page shows what the API answered, or says why it refused. */
  const act = useCallback(
    async (key: string, work: () => Promise<EvidenceDetail>, done?: string): Promise<boolean> => {
      setBusy(key);
      try {
        const next = await work();
        query.setData(() => next);
        if (done) toast({ title: done, tone: "success" });
        onChanged();
        return true;
      } catch (error) {
        toast({ title: "That didn't work", description: errorMessage(error), tone: "error" });
        void query.refresh();
        return false;
      } finally {
        setBusy(null);
      }
    },
    [onChanged, query, toast],
  );

  if (!data) {
    return query.error ? <p role="alert" className="text-[13px] text-danger">{query.error}</p> : <p className="text-[13px] text-stone">Loading the evidence…</p>;
  }
  const excerpts = data.criteria.flatMap((criterion) => criterion.rows.map((row) => row.excerpt));
  const lines = data.source.kind === "transcript" && data.source.segments.length > 0 ? data.source.segments.map((segment) => segment.text) : [data.source.text];
  const marks = markedRanges(lines, excerpts);
  const cited = citedIn(lines, excerpts);
  // Timestamps play from that moment once the recording is open on this page. Until then they are just times.
  const playFrom = recordingOpen && data.recording.canPlay ? (ms: number) => setSeek({ ms }) : undefined;

  return (
    <>
      <Shortlist data={data} busy={busy} act={act}>
        {data.method !== "resume" && data.method !== "text" && (
          <Recording data={data} busy={busy} act={act} seek={seek} onOpen={setRecordingOpen} onRefused={() => void query.refresh()} />
        )}
      </Shortlist>

      <div className={CARD}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="text-[13px] font-semibold text-ink">Evidence for each criterion</h3>
          <p className="text-[12px] text-stone">
            {methodLabel(data.method)}
            {data.submittedAt && ` · sent ${day(data.submittedAt)}`}
          </p>
        </div>
        {data.fixture && <p className="mt-1 text-[12px] text-stone">Demonstration data: the details were read by a local stand-in, not a hosted AI service.</p>}
        {data.stale && (
          <p className="mt-2 rounded-[10px] bg-caution/[0.08] px-3 py-2 text-[12.5px] text-ink ring-1 ring-caution/20">
            Read against criteria version {data.criteriaVersion}; the current version is {data.currentVersion}. Screen again to read it against the current one.
          </p>
        )}
        {!data.screened ? (
          <p className="mt-2 text-[13px] text-stone">Not screened yet. Choose Screen above to read this application against the job&apos;s approved criteria.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {data.criteria.map((criterion) => (
              <Criterion key={criterion.criterionId} criterion={criterion} busy={busy} applicationId={applicationId} act={act} onPlayFrom={playFrom} />
            ))}
          </ul>
        )}
        <details className="mt-3 text-[12.5px] text-charcoal">
          <summary className="min-h-8 cursor-pointer py-1.5 font-medium text-brand-ink underline-offset-4 hover:underline">What the five kinds of support mean</summary>
          <dl className="mt-1 flex flex-col gap-1.5">
            {SUPPORT_LEVELS.map((level) => (
              <div key={level}>
                <dt className="inline font-medium text-ink">{supportLabel(level, data.levels)}: </dt>
                <dd className="inline">{SUPPORT_MEANINGS[level]}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-stone">These name the kind of material found, in the applicant&apos;s own words. They are not a score, and nobody is ranked, moved or rejected by them.</p>
        </details>
      </div>

      {data.statements.length > 0 && (
        <div className={CARD}>
          <h3 className="text-[13px] font-semibold text-ink">Work they described</h3>
          <p className="mt-0.5 text-[12px] text-stone">As the applicant confirmed it before sending. Everything here is their own account.</p>
          <ul className="mt-3 flex flex-col gap-4">
            {data.statements.map((statement) => <Example key={statement.id} statement={statement} onPlayFrom={playFrom} />)}
          </ul>
          {data.skills.length > 0 && <p className="mt-4 text-[12.5px] text-charcoal"><span className="text-stone">Skills they listed (mentions only): </span>{data.skills.join(", ")}</p>}
        </div>
      )}

      {data.source.kind !== "none" && (
        <div className={CARD}>
          <h3 className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Quote aria-hidden className="size-4 text-stone" /> {data.source.kind === "transcript" ? "What they said, as text" : "What they wrote"}
            {data.source.durationMs ? <span className="font-normal text-stone">({clock(data.source.durationMs)})</span> : null}
          </h3>
          {data.redacted ? (
            <p className="mt-2 text-[13px] text-stone">The text of this application was deleted when its retention period ended.</p>
          ) : data.source.kind === "transcript" && data.source.segments.length > 0 ? (
            <ol className="mt-2 flex max-h-[28rem] flex-col gap-1.5 overflow-y-auto text-[13px] leading-relaxed text-charcoal">
              {data.source.segments.map((segment, index) => (
                <li key={`${segment.startMs}-${segment.endMs}`} className="flex gap-2.5">
                  {playFrom ? (
                    <button type="button" onClick={() => playFrom(segment.startMs)} aria-label={`Play from ${clock(segment.startMs)}`} className="shrink-0 font-mono text-[12px] tabular-nums text-brand-ink underline-offset-4 hover:underline">{clock(segment.startMs)}</button>
                  ) : (
                    <span className="shrink-0 font-mono text-[12px] tabular-nums text-stone">{clock(segment.startMs)}</span>
                  )}
                  <span className="min-w-0"><Marked text={segment.text} ranges={marks[index]} /></span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 max-h-[28rem] overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-charcoal"><Marked text={data.source.text} ranges={marks[0]} /></p>
          )}
          {!data.redacted && (
            <p className="mt-2 text-[11.5px] text-stone">
              {cited === "here" && "Highlighted passages are the excerpts cited above. "}
              {cited === "elsewhere" && "Nothing here is highlighted: the excerpts cited above come from other parts of the application, and each says where. "}
              {data.source.kind === "transcript" ? "The text was made from their recording and is shown as it was heard; where the applicant corrected a detail, the correction is marked on the detail." : "Shown as written."}
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** A text with the given ranges marked: the excerpts the criteria cite. */
function Marked({ text, ranges }: { text: string; ranges: Range[] }) {
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([from, to]) => {
    if (from > at) parts.push(<Fragment key={`t${at}`}>{text.slice(at, from)}</Fragment>);
    parts.push(<mark key={`m${from}`} className="rounded-sm bg-sky/70 px-0.5 text-ink">{text.slice(from, to)}</mark>);
    at = to;
  });
  if (at < text.length) parts.push(<Fragment key={`t${at}`}>{text.slice(at)}</Fragment>);
  return <>{parts}</>;
}

type Act = (key: string, work: () => Promise<EvidenceDetail>, done?: string) => Promise<boolean>;

/** The shortlist is a person's decision, recorded with who and when. It moves nothing and tells the candidate nothing. */
function Shortlist({ data, busy, act, children }: { data: EvidenceDetail; busy: string | null; act: Act; children?: ReactNode }) {
  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <Star aria-hidden className={cn("size-4", data.shortlisted ? "fill-brand text-brand" : "text-stone")} /> {data.shortlisted ? "On the shortlist" : "Not on the shortlist"}
          </h3>
          <p className="mt-0.5 text-[12px] text-stone">
            {data.shortlisted
              ? `Added${data.shortlistedBy ? ` by ${data.shortlistedBy}` : ""}${data.shortlistedAt ? ` on ${day(data.shortlistedAt)}` : ""}.`
              : data.withdrawn ? "The candidate withdrew this application." : "Your decision. It doesn't move the application or tell the candidate anything."}
          </p>
        </div>
        {!data.withdrawn && (
          data.shortlisted ? (
            <Button size="sm" variant="secondary" loading={busy === "shortlist"} disabled={busy !== null} onClick={() => void act("shortlist", () => evidence.unshortlist(data.applicationId), "Taken off the shortlist")} className="min-h-11 sm:min-h-8">
              Take off the shortlist
            </Button>
          ) : (
            <Button size="sm" loading={busy === "shortlist"} disabled={busy !== null} onClick={() => void act("shortlist", () => evidence.shortlist(data.applicationId), "Added to the shortlist")} className="min-h-11 sm:min-h-8">
              <Star aria-hidden /> Add to the shortlist
            </Button>
          )
        )}
      </div>
      {children}
    </div>
  );
}

type RecordingProps = { data: EvidenceDetail; busy: string | null; act: Act; seek: { ms: number } | null; onOpen: (open: boolean) => void; onRefused: () => void };

/** Where the applicant's recording stands for this team, in words, and the one thing that can be done about it now. */
function Recording({ data, busy, act, seek, onOpen, onRefused }: RecordingProps) {
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const recording = data.recording;
  const kind = recording.kind ?? "audio";
  const loaded = useCallback(() => onOpen(true), [onOpen]);
  const refused = useCallback(() => {
    onOpen(false);
    onRefused();
  }, [onOpen, onRefused]);

  return (
    <div className="mt-4 border-t border-border pt-3">
      <h4 className="flex items-center gap-2 text-[12.5px] font-semibold text-ink">
        <Lock aria-hidden className="size-3.5 text-stone" /> Recording
        {recording.exists && recording.durationMs ? <span className="font-normal text-stone">({kind === "video" ? "video" : "voice"}, {clock(recording.durationMs)})</span> : null}
      </h4>
      <p className="mt-1 text-[12.5px] leading-relaxed text-charcoal">{recording.why}</p>
      {recording.state === "approved" && recording.expiresAt && <p className="mt-0.5 text-[12px] text-stone">The candidate&apos;s approval lasts until {day(recording.expiresAt)}, and they can end it sooner.</p>}

      {recording.canPlay && (
        <div className="mt-2.5 flex flex-col gap-2.5">
          <RecordingLoader path={evidence.recordingPath(data.applicationId)} kind={kind} action={kind === "video" ? "Watch the recording" : "Listen to the recording"} label={`${data.name}'s recorded answer`} seek={seek} onLoaded={loaded} onRefused={refused} />
          <p className="text-[12px] text-stone">Opening it is recorded in the audit trail. There is no link to it, and it closes again when the candidate&apos;s approval ends.</p>
          <div>
            <Button size="sm" variant="ghost" loading={busy === "give-up"} disabled={busy !== null} onClick={() => { onOpen(false); void act("give-up", () => evidence.giveUpRecording(data.applicationId), "Access given up"); }} className="min-h-11 sm:min-h-8">
              <Undo2 aria-hidden /> We don&apos;t need it any more
            </Button>
          </div>
        </div>
      )}

      {recording.state === "requested" && (
        <div className="mt-2.5">
          <Button size="sm" variant="secondary" loading={busy === "give-up"} disabled={busy !== null} onClick={() => void act("give-up", () => evidence.giveUpRecording(data.applicationId), "Request taken back")} className="min-h-11 sm:min-h-8">
            Take the request back
          </Button>
        </div>
      )}

      {recording.canRequest && !asking && (
        <div className="mt-2.5">
          <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => setAsking(true)} className="min-h-11 sm:min-h-8">
            <PlayCircle aria-hidden /> Ask the candidate to share it
          </Button>
        </div>
      )}
      {recording.canRequest && asking && (
        <form
          className="mt-2.5 flex flex-col gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await act("request", () => evidence.requestRecording(data.applicationId, reason.trim() || null), "The candidate has been asked")) setAsking(false);
          }}
        >
          <label htmlFor={`${id}-reason`} className="text-[12.5px] font-medium text-ink">Why you&apos;d like to open it (optional, the candidate sees this)</label>
          <Textarea id={`${id}-reason`} rows={2} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
          <p className="text-[12px] text-stone">They can say no, and can take a yes back at any time. Their written evidence stays as it is either way.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={busy === "request"} disabled={busy !== null} className="min-h-11 sm:min-h-8">Send the request</Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)} disabled={busy !== null} className="min-h-11 sm:min-h-8">Cancel</Button>
          </div>
        </form>
      )}
    </div>
  );
}

function Criterion({ criterion, applicationId, busy, act, onPlayFrom }: { criterion: CriterionEvidence; applicationId: string; busy: string | null; act: Act; onPlayFrom?: (ms: number) => void }) {
  const id = useId();
  const [verifying, setVerifying] = useState(false);
  const [method, setMethod] = useState<VerificationMethod>("reference");
  const [note, setNote] = useState("");
  const [short, setShort] = useState(false);
  const active = criterion.verifications.filter((item) => !item.revokedAt);
  const key = `verify-${criterion.criterionId}`;

  return (
    <li className="rounded-[12px] border border-border p-3">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <p className="min-w-0 text-[13px] font-medium text-ink">
          {criterion.label} <span className="font-normal text-stone">({criterion.importance === "required" ? "required" : "preferred"})</span>
        </p>
        <SupportBadge level={criterion.supportLevel} label={criterion.supportLabel} />
      </div>
      {criterion.supportLevel === "independently_verified" && criterion.materialLevel !== criterion.supportLevel && (
        <p className="mt-1 text-[12px] text-stone">Their own material: {supportLabel(criterion.materialLevel).toLowerCase()}.</p>
      )}
      {criterion.rows.length === 0 ? (
        <p className="mt-1.5 text-[12.5px] text-stone">Nothing in their material speaks to this. That is unknown, not a no: you can ask them.</p>
      ) : (
        <details className="mt-1.5">
          <summary className="min-h-8 cursor-pointer py-1.5 text-[12.5px] font-medium text-brand-ink underline-offset-4 hover:underline">
            {criterion.rows.length === 1 ? "The excerpt it rests on" : `The ${criterion.rows.length} excerpts it rests on`}
          </summary>
          <ul className="mt-1 flex flex-col gap-3">
            {criterion.rows.map((row, index) => <Source key={`${row.sourceType}-${row.spanStart}-${index}`} row={row} onPlayFrom={onPlayFrom} />)}
          </ul>
        </details>
      )}
      {criterion.related.length > 0 && (
        <p className="mt-1.5 text-[12px] leading-relaxed text-stone">Related experience, for you to weigh (not counted as support): {criterion.related.join("; ")}</p>
      )}

      {active.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {active.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 rounded-[10px] bg-success/[0.07] px-2.5 py-2 text-[12.5px] text-charcoal ring-1 ring-success/20">
              <p className="min-w-0">
                <BadgeCheck aria-hidden className="mr-1 inline size-3.5 text-success" />
                <span className="font-medium text-ink">{VERIFICATION_METHODS.find((option) => option.value === item.method)?.label ?? "Verified"}</span>
                {` by ${item.verifiedBy} on ${day(item.verifiedAt)}: ${item.note}`}
              </p>
              <button type="button" disabled={busy !== null} onClick={() => void act(`revoke-${item.id}`, () => evidence.revokeVerification(applicationId, item.id), "Verification taken back")} className="min-h-8 shrink-0 text-[12px] font-medium text-brand-ink underline-offset-4 hover:underline disabled:opacity-50">
                Take back
              </button>
            </li>
          ))}
        </ul>
      )}
      {verifying ? (
        <form
          className="mt-2 flex flex-col gap-2 rounded-[10px] bg-ink/[0.03] p-2.5"
          onSubmit={async (event) => {
            event.preventDefault();
            if (note.trim().length < 10) return setShort(true);
            if (await act(key, () => evidence.recordVerification(applicationId, criterion.criterionId, { method, note: note.trim() }), "Verification recorded")) {
              setVerifying(false);
              setNote("");
            }
          }}
        >
          <label htmlFor={`${id}-method`} className="text-[12.5px] font-medium text-ink">How you verified it</label>
          <Select id={`${id}-method`} value={method} onChange={(event) => setMethod(event.target.value as VerificationMethod)} className="h-9 text-[13px]">
            {VERIFICATION_METHODS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
          <label htmlFor={`${id}-note`} className="text-[12.5px] font-medium text-ink">What you checked, and what you found</label>
          <Textarea id={`${id}-note`} rows={2} maxLength={1000} value={note} aria-invalid={short || undefined} onChange={(event) => { setNote(event.target.value); setShort(false); }} />
          {short && <p role="alert" className="text-[12px] text-danger">Say in a sentence what you checked.</p>}
          <p className="text-[12px] text-stone">Recorded under your name. Only this makes a criterion &ldquo;independently verified&rdquo;: a link or a claim alone never does.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={busy === key} disabled={busy !== null} className="min-h-11 sm:min-h-8">Record verification</Button>
            <Button size="sm" variant="ghost" onClick={() => setVerifying(false)} disabled={busy !== null} className="min-h-11 sm:min-h-8">Cancel</Button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setVerifying(true)} className="mt-1.5 inline-flex min-h-8 items-center gap-1 text-[12px] font-medium text-brand-ink underline-offset-4 hover:underline">
          <BadgeCheck aria-hidden className="size-3.5" /> Record that you verified this
        </button>
      )}
    </li>
  );
}

function Time({ startMs, onPlayFrom }: { startMs: number | null; onPlayFrom?: (ms: number) => void }) {
  if (startMs === null) return null;
  return onPlayFrom ? (
    <button type="button" onClick={() => onPlayFrom(startMs)} className="font-medium text-brand-ink underline-offset-4 hover:underline">Play from {clock(startMs)}</button>
  ) : (
    <span>at {clock(startMs)} in the recording</span>
  );
}

/** One excerpt, word for word, with where it comes from and what it does and doesn't state. */
function Source({ row, onPlayFrom }: { row: EvidenceRow; onPlayFrom?: (ms: number) => void }) {
  const facts: [string, string | null][] = [
    ["What they did themselves", row.individualAction],
    ["Situation", row.context],
    ["Tools and methods", row.tools.length ? row.tools.join(", ") : null],
    ["Result, as they state it", row.outcome],
    ["How it was measured", row.metric],
  ];
  return (
    <li>
      <blockquote className="border-l-2 border-brand/30 pl-3 text-[13px] leading-relaxed text-charcoal">{row.excerpt}</blockquote>
      <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-stone">
        <span>{row.sourceLabel}</span>
        {row.documentLocation && <span>· {row.documentLocation}</span>}
        {row.tStartMs !== null && <span>· <Time startMs={row.tStartMs} onPlayFrom={onPlayFrom} /></span>}
        <span>· {row.selfReported ? "Self-reported" : "Recorded by the team"}</span>
        <span>· {row.mappedBy === "ai" ? "Matched to this criterion by AI, and checked against their words" : "Matched to this criterion by fixed rules"}</span>
        {row.candidateCorrected && <span>· Corrected by the applicant before sending</span>}
      </p>
      <dl className="mt-1.5 flex flex-col gap-0.5 text-[12.5px]">
        {facts.filter(([, value]) => value).map(([label, value]) => (
          <div key={label} className="flex flex-col sm:flex-row sm:gap-2">
            <dt className="shrink-0 text-stone sm:w-44">{label}</dt>
            <dd className="min-w-0 break-words text-charcoal">{value}</dd>
          </div>
        ))}
        {/* A bare mention describes no work, so there is nobody to say did it. */}
        {row.supportLevel !== "mentioned_only" && (
          <div className="flex flex-col sm:flex-row sm:gap-2">
            <dt className="shrink-0 text-stone sm:w-44">Whose work</dt>
            <dd className="min-w-0 text-charcoal">{OWNERSHIP_SHORT[row.ownership]}</dd>
          </div>
        )}
      </dl>
      {row.unresolvedGaps.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5 text-[12.5px] text-charcoal">
          {row.unresolvedGaps.map((gap) => <li key={gap}><span className="text-stone">Not stated: </span>{gap}</li>)}
        </ul>
      )}
    </li>
  );
}

const DETAILS: [string, string][] = [
  ["role", "Role"],
  ["employer", "Where"],
  ["period", "When"],
  ["context", "Situation"],
  ["action", "What they did themselves"],
  ["outcome", "Result, as they state it"],
  ["metric", "How it was measured"],
  ["artifactUrl", "Link they supplied"],
];

/** A work example as the applicant described and confirmed it, with what they changed kept beside what was read. */
function Example({ statement, onPlayFrom }: { statement: StatementView; onPlayFrom?: (ms: number) => void }) {
  return (
    <li>
      <p className="text-[13px] font-medium text-ink">{statement.summary}</p>
      <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-stone">
        <span>{statement.ownershipLabel}</span>
        {statement.tStartMs !== null && <span>· <Time startMs={statement.tStartMs} onPlayFrom={onPlayFrom} /></span>}
      </p>
      {statement.excerpt && <blockquote className="mt-1.5 border-l-2 border-brand/30 pl-3 text-[13px] leading-relaxed text-charcoal">{statement.excerpt}</blockquote>}
      <dl className="mt-1.5 flex flex-col gap-1 text-[12.5px]">
        {DETAILS.filter(([name]) => statement.fields[name]?.value).map(([name, label]) => {
          const field = statement.fields[name];
          return (
            <div key={name} className="flex flex-col sm:flex-row sm:gap-2">
              <dt className="shrink-0 text-stone sm:w-44">{label}</dt>
              <dd className="min-w-0 break-words text-charcoal">
                {field.value}
                <span className="block text-[12px] text-stone">
                  {field.corrected ? `Corrected by the applicant. What was read: \u201c${field.original ?? ""}\u201d` : field.sourceLabel}
                </span>
              </dd>
            </div>
          );
        })}
        {statement.tools.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:gap-2">
            <dt className="shrink-0 text-stone sm:w-44">Tools and methods</dt>
            <dd className="min-w-0 break-words text-charcoal">{statement.tools.join(", ")}{statement.toolsCorrected && <span className="block text-[12px] text-stone">Corrected by the applicant</span>}</dd>
          </div>
        )}
        {statement.claimedImpact && (
          <div className="flex flex-col sm:flex-row sm:gap-2">
            <dt className="shrink-0 text-stone sm:w-44">Claimed impact</dt>
            <dd className="min-w-0 break-words text-charcoal">{statement.claimedImpact}<span className="block text-[12px] text-stone">Self-reported, not verified</span></dd>
          </div>
        )}
      </dl>
      {statement.gaps.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5 text-[12.5px] text-charcoal">
          {statement.gaps.map((gap) => <li key={gap}><span className="text-stone">Not stated: </span>{gap}</li>)}
        </ul>
      )}
      {statement.followUps.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1 text-[12.5px]">
          {statement.followUps.map((item) => (
            <li key={item.question}>
              <span className="text-stone">Asked: {item.question}</span>
              <span className="block text-charcoal">Their reply: {item.answer}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
