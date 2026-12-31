"use client";

import { Camera, Circle, Mic, RotateCcw, Square, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { RecordingLoader } from "@/components/media/RecordingLoader";
import { RecordingPlayer } from "@/components/media/RecordingPlayer";
import { Button } from "@/components/ui/Button";
import { useRecorder, type Recorded } from "@/hooks/useRecorder";
import { baseType, clock, megabytes, retryable, sendParts, UploadStopped, type UploadFailure } from "@/lib/recording";
import { cn } from "@/lib/utils";
import { readyMedia, secondsLeft } from "@/lib/video-apply";
import { ApiError, errorMessage } from "@/services/api";
import { announceAnswer, answerRecording, completeAnswer, deleteAnswer, sendAnswerPart, type Applicant } from "@/services/video-applications";
import type { Media, MediaKind } from "@/types/intake";
import type { VideoAnswer, VideoDraft } from "@/types/video-application";

type Props = {
  who: Applicant;
  draft: VideoDraft;
  answer: VideoAnswer;
  number: number;
  onDraft: (draft: VideoDraft) => void;
  /** The answer is up: move on. */
  onDone: () => void;
};

type Item = { kind: MediaKind; blob: Blob; media: Media | null; sent: number; done: boolean };
type Upload = { phase: "none" } | { phase: "sending"; sent: number; total: number; state: "sending" | "retrying" | "offline" } | { phase: "failed"; message: string; canRetry: boolean };

const UPLOAD_GONE = new Set(["media_not_found", "upload_closed"]);

function failureOf(error: unknown): UploadFailure {
  return error instanceof ApiError ? { status: error.status, code: error.code, details: error.details } : { status: 0, code: "unknown" };
}

/**
 * One question's answer, recorded live: the camera and microphone preview, a 3-2-1 countdown, the time left, stop,
 * watch it back, record again, delete, or use it. Nothing is sent until "Use this answer", and then it goes up in
 * parts, so a dropped connection costs one part. There is no way to upload a file recorded somewhere else.
 */
export function QuestionRecorder({ who, draft, answer, number, onDraft, onDone }: Props) {
  const wanted = draft.method === "voice" ? "voice" : "video";
  const limit = draft.limits.answerSeconds;
  const recorder = useRecorder({ wanted, maxSeconds: limit, videoTypes: draft.limits.videoTypes, audioTypes: draft.limits.audioTypes });
  const [countdown, setCountdown] = useState<number | null>(null);
  const [upload, setUpload] = useState<Upload>({ phase: "none" });
  const [retaking, setRetaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const job = useRef<{ controller: AbortController; items: Item[]; running: boolean } | null>(null);
  const attached = readyMedia(answer);

  useEffect(() => {
    if (preview.current) preview.current.srcObject = recorder.stream;
  }, [recorder.stream, recorder.state]);

  // Leaving the page or the question stops an upload in flight and a countdown.
  useEffect(() => () => job.current?.controller.abort(), []);
  const startRecording = recorder.start;
  useEffect(() => {
    if (countdown === null) return;
    const timer = window.setTimeout(() => {
      if (countdown <= 1) {
        setCountdown(null);
        startRecording();
      } else {
        setCountdown(countdown - 1);
      }
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, startRecording]);

  function begin() {
    setNotice(null);
    setCountdown(draft.limits.countdownSeconds);
  }

  function itemsOf(recorded: Recorded): Item[] {
    const items: Item[] = [];
    if (recorded.video) items.push({ kind: "video", blob: recorded.video, media: null, sent: 0, done: false });
    items.push({ kind: "audio", blob: recorded.audio, media: null, sent: 0, done: false });
    return items;
  }

  async function send() {
    const recorded = recorder.recorded;
    if (!recorded || job.current?.running) return;
    const controller = new AbortController();
    const items = job.current?.items ?? itemsOf(recorded);
    job.current = { controller, items, running: true };
    const total = items.reduce((sum, item) => sum + item.blob.size, 0);
    setNotice(null);
    setUpload({ phase: "sending", sent: 0, total, state: "sending" });
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, ms);
        controller.signal.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
      });
    let latest: VideoDraft | null = null;
    try {
      latest = await uploadTake({
        items,
        durationMs: Math.min(recorded.durationMs, limit * 1000),
        announce: (input) => announceAnswer(who, draft.id, answer.id, input),
        part: (mediaId, index, blob) => sendAnswerPart(who, draft.id, mediaId, index, blob, controller.signal),
        complete: (mediaId) => completeAnswer(who, draft.id, mediaId),
        wait,
        aborted: () => controller.signal.aborted,
        onProgress: (sent, state) => setUpload({ phase: "sending", sent, total, state }),
      });
    } catch (error) {
      if (job.current) job.current.running = false;
      if (controller.signal.aborted) return setUpload({ phase: "none" });
      const failure = error instanceof UploadStopped ? error.failure : failureOf(error);
      if (failure && UPLOAD_GONE.has(failure.code)) forgetUploads(items);
      const dropped = failure === null || failure.status === 0;
      const message = dropped
        ? "The connection dropped before your answer finished uploading. It's still here: try again when you're back online."
        : error instanceof UploadStopped ? "The upload stopped. Your answer is still here: try again." : errorMessage(error);
      return setUpload({ phase: "failed", message, canRetry: dropped || (failure !== null && (retryable(failure) || UPLOAD_GONE.has(failure.code) || failure.code === "upload_incomplete")) });
    }
    job.current = null;
    setUpload({ phase: "none" });
    setRetaking(false);
    recorder.discard();
    if (latest) onDraft(latest);
    onDone();
  }

  async function remove() {
    setBusy(true);
    setNotice(null);
    try {
      onDraft(await deleteAnswer(who, draft.id, answer.id));
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function retake() {
    job.current?.controller.abort();
    job.current = null;
    setUpload({ phase: "none" });
    setRetaking(true);
    void recorder.open();
  }

  function cancel() {
    setCountdown(null);
    recorder.discard();
    setRetaking(false);
  }

  // An upload under way, or one that stopped.
  if (upload.phase !== "none") {
    const failed = upload.phase === "failed";
    return (
      <div className="flex flex-col gap-4">
        {failed ? (
          <AuthAlert>{upload.message}</AuthAlert>
        ) : (
          <div role="status" aria-live="polite" className="flex flex-col gap-2">
            <p className="text-sm font-medium text-ink">
              {upload.state === "offline" ? "You're offline. The upload carries on when you're back." : upload.state === "retrying" ? "The connection dropped. Trying again…" : `Uploading your answer to question ${number}…`}
            </p>
            <progress value={upload.sent} max={upload.total} aria-label="Upload progress" className="h-2 w-full overflow-hidden rounded-full accent-[var(--color-brand)]" />
            <p className="text-xs text-stone">{megabytes(upload.sent)} of {megabytes(upload.total)}. Keep this page open until it finishes.</p>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {failed && upload.canRetry && <Button size="lg" onClick={() => void send()} className="w-full sm:w-auto"><Upload aria-hidden /> Try again</Button>}
          <Button variant="secondary" size="lg" onClick={retake} className="w-full sm:w-auto"><RotateCcw aria-hidden /> Record again</Button>
        </div>
      </div>
    );
  }

  // Already answered, and not recording another take.
  if (attached && !retaking && recorder.state === "idle") {
    const recording = answerRecording(who, draft.id, attached.id);
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink">
          You&apos;ve answered this question{answer.durationMs ? ` (${clock(answer.durationMs)})` : ""}.
        </p>
        {notice && <AuthAlert>{notice}</AuthAlert>}
        <RecordingLoader path={recording.path} headers={recording.headers} kind={attached.kind} action="Watch it back" label={`Your answer to question ${number}`} />
        <div className="flex flex-wrap gap-3">
          <Button size="lg" onClick={onDone} className="w-full sm:w-auto">Next</Button>
          <Button variant="secondary" size="lg" onClick={retake} className="w-full sm:w-auto"><RotateCcw aria-hidden /> Record again</Button>
          <Button variant="ghost" size="lg" loading={busy} onClick={() => void remove()} className="w-full sm:w-auto"><Trash2 aria-hidden /> Delete</Button>
        </div>
      </div>
    );
  }

  const { state, problem } = recorder;
  const left = secondsLeft(recorder.elapsedMs, limit);
  return (
    <div className="flex flex-col gap-4">
      {notice && <AuthAlert>{notice}</AuthAlert>}
      {state === "idle" && (
        <>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-relaxed text-charcoal">
            <li>You have up to {limit} seconds. Recording stops by itself at the end.</li>
            <li>Watch it back before you use it, and record again as often as you like.</li>
            <li>Nothing is sent until you choose &ldquo;Use this answer&rdquo;.</li>
          </ul>
          <div className="flex flex-wrap gap-3">
            <Button size="lg" onClick={() => void recorder.open()} className="w-full sm:w-auto">
              {wanted === "video" ? <Camera aria-hidden /> : <Mic aria-hidden />} {wanted === "video" ? "Turn on camera and microphone" : "Turn on microphone"}
            </Button>
            {retaking && <Button variant="secondary" size="lg" onClick={cancel} className="w-full sm:w-auto">Keep my earlier answer</Button>}
          </div>
        </>
      )}

      {state === "asking" && <p role="status" className="text-sm text-charcoal">Your browser is asking for permission. Choose &ldquo;Allow&rdquo; to carry on.</p>}

      {(state === "ready" || state === "recording") && (
        <>
          <div className="relative">
            {wanted === "video" ? (
              <video ref={preview} autoPlay muted playsInline aria-label="Live preview of your camera" className="aspect-video w-full -scale-x-100 rounded-[12px] bg-ink object-cover" />
            ) : (
              <Levels levels={recorder.levels} />
            )}
            {countdown !== null && (
              <div className="absolute inset-0 flex items-center justify-center rounded-[12px] bg-ink/45">
                <span className="text-6xl font-semibold text-on-brand tabular-nums" aria-hidden>{countdown}</span>
              </div>
            )}
          </div>
          <p className="sr-only" role="status" aria-live="assertive">{countdown !== null ? `Recording starts in ${countdown}` : ""}</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm text-ink" role="status" aria-live="polite">
              {state === "recording" ? <><Circle aria-hidden className="size-3 fill-danger text-danger" /> Recording</> : countdown !== null ? "Get ready…" : "Check your picture and sound, then start"}
            </p>
            <p className={cn("font-mono text-sm tabular-nums", state === "recording" && left <= 10 ? "text-danger" : "text-ink")} aria-label={state === "recording" ? `${left} seconds left` : `Up to ${limit} seconds`}>
              {state === "recording" ? `${left}s left` : `${limit}s`}
            </p>
          </div>
          {state === "recording" && (
            <progress value={Math.min(recorder.elapsedMs, limit * 1000)} max={limit * 1000} aria-hidden className="h-1.5 w-full overflow-hidden rounded-full accent-[var(--color-brand)]" />
          )}
          {wanted === "video" && <Levels levels={recorder.levels} compact />}
          <div className="flex flex-wrap gap-3">
            {state === "ready" ? (
              <Button size="lg" onClick={begin} disabled={countdown !== null} className="w-full sm:w-auto"><Circle aria-hidden className="fill-current" /> Start recording</Button>
            ) : (
              <Button size="lg" onClick={recorder.stop} className="w-full sm:w-auto"><Square aria-hidden className="fill-current" /> Stop</Button>
            )}
            <Button variant="secondary" size="lg" onClick={cancel} className="w-full sm:w-auto">Cancel</Button>
          </div>
        </>
      )}

      {state === "recorded" && recorder.recorded && (
        <>
          <p className="text-sm text-ink">Watch or listen back. If you&apos;re happy with it, use it. If not, record again: this take is thrown away.</p>
          <RecordingPlayer blob={recorder.recorded.video ?? recorder.recorded.audio} kind={recorder.recorded.video ? "video" : "audio"} label={`Your answer to question ${number}, ${clock(recorder.recorded.durationMs)} long`} />
          <div className="flex flex-wrap gap-3">
            <Button size="lg" onClick={() => void send()} className="w-full sm:w-auto"><Upload aria-hidden /> Use this answer</Button>
            <Button variant="secondary" size="lg" onClick={retake} className="w-full sm:w-auto"><RotateCcw aria-hidden /> Record again</Button>
            <Button variant="ghost" size="lg" onClick={cancel} className="w-full sm:w-auto"><Trash2 aria-hidden /> Delete this take</Button>
          </div>
        </>
      )}

      {state === "problem" && problem && (
        <>
          <div role="alert" className="rounded-[12px] border border-danger/25 bg-danger/[0.07] px-3.5 py-3">
            <p className="text-sm font-medium text-ink">{problem.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-charcoal">{problem.message}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-charcoal">If you can&apos;t record, ask for an adjustment above: answer by voice only, or in writing.</p>
          </div>
          {problem.code !== "unsupported" && problem.code !== "insecure" && (
            <div><Button size="lg" onClick={() => void recorder.open()} className="w-full sm:w-auto">Try again</Button></div>
          )}
        </>
      )}
    </div>
  );
}

type TakeUpload = {
  items: Item[];
  durationMs: number;
  announce: (input: { kind: MediaKind; contentType: string; bytes: number; durationMs: number }) => Promise<Media>;
  part: (mediaId: string, index: number, blob: Blob) => Promise<Media>;
  complete: (mediaId: string) => Promise<VideoDraft>;
  wait: (ms: number) => Promise<void>;
  aborted: () => boolean;
  onProgress: (sentBytes: number, state: "sending" | "retrying" | "offline") => void;
};

/**
 * Sends a take's picture and sound, each announced, sent in parts and finished. What has already gone up is kept on
 * the items, so trying again after a dropped connection carries on where it stopped. Returns the draft after the last.
 */
async function uploadTake({ items, durationMs, announce, part, complete, wait, aborted, onProgress }: TakeUpload): Promise<VideoDraft | null> {
  let latest: VideoDraft | null = null;
  let before = 0;
  for (const item of items) {
    if (!item.done) {
      item.media ??= await announce({ kind: item.kind, contentType: baseType(item.blob.type), bytes: item.blob.size, durationMs });
      const media = item.media;
      const offset = before;
      await sendParts({
        bytes: item.blob.size,
        partBytes: media.partBytes,
        from: item.sent,
        send: async (index, start, end) => {
          await part(media.id, index, item.blob.slice(start, end));
          item.sent = index + 1;
        },
        failureOf,
        wait,
        online: () => navigator.onLine,
        aborted,
        onProgress: (sent, state) => onProgress(offset + sent, state),
      });
      latest = await complete(media.id);
      item.done = true;
    }
    before += item.blob.size;
  }
  return latest;
}

/** The upload the API knew about is gone (it expired, or was replaced): announce what isn't finished again. */
function forgetUploads(items: Item[]): void {
  for (const item of items) if (!item.done) Object.assign(item, { media: null, sent: 0 });
}

function Levels({ levels, compact = false }: { levels: number[]; compact?: boolean }) {
  const hearing = levels.slice(-8).some((level) => level > 0.06);
  return (
    <div className={cn("flex flex-col gap-1.5", !compact && "rounded-[12px] border border-border bg-surface-raised p-4")}>
      <div aria-hidden className={cn("flex items-end gap-[3px]", compact ? "h-6" : "h-16")}>
        {levels.map((level, index) => (
          <span key={index} className="w-full rounded-full bg-brand-ink/70" style={{ height: `${Math.max(6, Math.round(level * 100))}%` }} />
        ))}
      </div>
      <p className="text-xs text-stone">{hearing ? "Your microphone is picking up sound." : "No sound yet. Say something to check your microphone."}</p>
    </div>
  );
}
