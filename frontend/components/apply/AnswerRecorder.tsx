"use client";

import { Camera, Circle, Mic, RotateCcw, Square, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AnswerText } from "@/components/apply/AnswerText";
import { AuthAlert } from "@/components/auth/AuthAlert";
import { RecordingLoader } from "@/components/media/RecordingLoader";
import { RecordingPlayer } from "@/components/media/RecordingPlayer";
import { Button } from "@/components/ui/Button";
import { useRecorder, type Recorded } from "@/hooks/useRecorder";
import { readyRecording } from "@/lib/intake";
import { baseType, clock, megabytes, recorderView, retryable, sendParts, UploadStopped, type UploadFailure } from "@/lib/recording";
import { cn } from "@/lib/utils";
import { ApiError, errorMessage } from "@/services/api";
import { announceMedia, completeMedia, deleteMedia, myRecordingPath, processDraft, readDraft, sendPart } from "@/services/intake";
import type { Draft, DraftChanges, Limits, Media, MediaKind, SaveOptions } from "@/types/intake";

type Props = {
  draft: Draft;
  limits: Limits;
  onDraft: (draft: Draft) => void;
  save: (changes: DraftChanges, options?: SaveOptions) => Promise<Draft | null>;
  /** Answer another way instead. */
  onSwitch: () => void;
  /** Shown when the person came back to an answer that has been read: keep it as it is. */
  onKeep?: () => void;
};

type Item = { kind: MediaKind; blob: Blob; media: Media | null; sent: number; done: boolean };
type Sending = { phase: "sending"; sent: number; total: number; state: "sending" | "retrying" | "offline" };
type UploadState = { phase: "none" } | Sending | { phase: "failed"; message: string; canRetry: boolean } | { phase: "sent" };

// Codes that mean the recording couldn't be turned into text: the person types what they said, and it stays attached.
const NEEDS_TYPING = new Set(["transcription_unavailable", "transcription_failed", "no_speech", "recording_missing"]);
// The upload the API knew about is gone (it expired, or was replaced): announce it again from the first part.
const UPLOAD_GONE = new Set(["media_not_found", "upload_closed"]);

function failureOf(error: unknown): UploadFailure {
  return error instanceof ApiError ? { status: error.status, code: error.code, details: error.details } : { status: 0, code: "unknown" };
}

/**
 * Recording an answer: permission, a live preview, record, stop, watch it back, record again or use it. Nothing is
 * sent until "Use this recording", and then it goes up in parts, so a dropped connection costs one part.
 */
export function AnswerRecorder({ draft, limits, onDraft, save, onSwitch, onKeep }: Props) {
  const wanted = draft.method === "video" ? "video" : "voice";
  const recorder = useRecorder({ wanted, maxSeconds: limits.maxSeconds, videoTypes: limits.videoTypes, audioTypes: limits.audioTypes });
  const [upload, setUpload] = useState<UploadState>({ phase: "none" });
  const [retaking, setRetaking] = useState(false);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const job = useRef<{ controller: AbortController; items: Item[]; running: boolean } | null>(null);
  const attached = readyRecording(draft);
  const playable = readyRecording(draft, wanted === "video" ? "video" : "audio") ?? attached;
  const limit = clock(limits.maxSeconds * 1000);
  const what = wanted === "video" ? "video" : "voice recording";

  // The live preview: the camera's picture, muted so the person doesn't hear themselves back.
  useEffect(() => {
    if (preview.current) preview.current.srcObject = recorder.stream;
  }, [recorder.stream, recorder.state]);

  // Leaving the page stops an upload in flight.
  useEffect(() => () => job.current?.controller.abort(), []);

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
    try {
      let before = 0;
      for (const item of items) {
        if (!item.done) {
          item.media ??= await announceMedia(draft.id, { kind: item.kind, contentType: baseType(item.blob.type), bytes: item.blob.size, durationMs: recorded.durationMs });
          const media = item.media;
          const offset = before;
          await sendParts({
            bytes: item.blob.size,
            partBytes: media.partBytes,
            from: item.sent,
            send: async (index, start, end) => {
              await sendPart(draft.id, media.id, index, item.blob.slice(start, end), controller.signal);
              item.sent = index + 1;
            },
            failureOf,
            wait,
            online: () => navigator.onLine,
            aborted: () => controller.signal.aborted,
            onProgress: (sent, state) => setUpload({ phase: "sending", sent: offset + sent, total, state }),
          });
          await completeMedia(draft.id, media.id);
          item.done = true;
        }
        before += item.blob.size;
      }
    } catch (error) {
      if (job.current) job.current.running = false;
      if (controller.signal.aborted) return setUpload({ phase: "none" });
      const failure = error instanceof UploadStopped ? error.failure : failureOf(error);
      if (failure && UPLOAD_GONE.has(failure.code)) {
        for (const item of items) if (!item.done) Object.assign(item, { media: null, sent: 0 });
      }
      const dropped = failure === null || failure.status === 0;
      const message = dropped
        ? "The connection dropped before your recording finished uploading. It's still here: try again when you're back online."
        : error instanceof UploadStopped ? "The upload stopped. Your recording is still here: try again." : errorMessage(error);
      return setUpload({ phase: "failed", message, canRetry: failure === null || failure.status === 0 || retryable(failure) || UPLOAD_GONE.has(failure.code) || failure.code === "upload_incomplete" });
    }
    job.current = null;
    setUpload({ phase: "sent" }); // says so until the reading takes over (recorderView)
    setRetaking(false);
    recorder.discard(); // the copy on this device isn't needed any more
    await read();
    setUpload({ phase: "none" }); // still here: reading didn't start, and the attached recording says why
  }

  /** Have the attached recording turned into text and read. */
  async function read() {
    if (reading) return;
    setReading(true);
    setNotice(null);
    try {
      onDraft(await processDraft(draft.id));
    } catch (error) {
      setNotice(errorMessage(error));
      const fresh = await readDraft(draft.id).catch(() => null);
      if (fresh) onDraft(fresh);
    } finally {
      setReading(false);
    }
  }

  async function cancelUpload() {
    const current = job.current;
    if (!current) return;
    current.controller.abort();
    job.current = null;
    setUpload({ phase: "none" });
    // What already went up is removed, so nothing half-sent is left behind.
    for (const item of current.items) {
      if (item.media) await deleteMedia(draft.id, item.media.id).catch(() => undefined);
    }
  }

  function retake() {
    job.current = null;
    setUpload({ phase: "none" });
    setRetaking(true);
    void recorder.open();
  }

  const view = recorderView({ attached: attached !== null, retaking, recorderIdle: recorder.state === "idle", upload: upload.phase, recorded: recorder.recorded !== null });

  // Sent: the reading starts in a moment, and the page moves on to it.
  if (view === "sent") {
    return (
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        <p className="text-sm font-medium text-ink">Uploaded. Starting to read your answer…</p>
        <progress value={1} max={1} aria-label="Upload progress" className="h-2 w-full overflow-hidden rounded-full accent-[var(--color-brand)]" />
      </div>
    );
  }

  // An answer is attached and the person isn't recording another: read it, play it back, or record again.
  if (view === "attached" && attached) {
    const typing = NEEDS_TYPING.has(draft.processingCode ?? "");
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink">
          Your {what} is attached{attached.durationMs ? ` (${clock(attached.durationMs)})` : ""}.
        </p>
        {draft.processingMessage && <AuthAlert tone="info">{draft.processingMessage}</AuthAlert>}
        {notice && <AuthAlert>{notice}</AuthAlert>}
        {playable && (
          <RecordingLoader path={myRecordingPath(playable.id)} kind={playable.kind} action={`Play my ${what}`} label={`Your recorded answer${playable.durationMs ? `, ${clock(playable.durationMs)} long` : ""}`} />
        )}
        {typing ? (
          <AnswerText draft={draft} limits={limits} save={save} onContinue={read} afterRecording />
        ) : (
          <div>
            <Button size="lg" loading={reading} onClick={() => void read()} className="w-full sm:w-auto">
              {reading ? "Starting…" : draft.processing === "failed" || draft.processingCode ? "Try reading it again" : "Read my answer"}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {onKeep && <LinkButton onClick={onKeep}>Keep this answer and go back</LinkButton>}
          <LinkButton onClick={retake}><RotateCcw aria-hidden className="size-3.5" /> Record again</LinkButton>
          <LinkButton onClick={onSwitch}>Answer another way</LinkButton>
        </div>
      </div>
    );
  }

  if (view === "uploading" && (upload.phase === "sending" || upload.phase === "failed")) {
    const failed = upload.phase === "failed";
    return (
      <div className="flex flex-col gap-4">
        {failed ? (
          <AuthAlert>{upload.message}</AuthAlert>
        ) : (
          <div role="status" aria-live="polite" className="flex flex-col gap-2">
            <p className="text-sm font-medium text-ink">
              {upload.state === "offline" ? "You're offline. The upload will carry on when you're back." : upload.state === "retrying" ? "The connection dropped. Trying again…" : "Uploading your recording…"}
            </p>
            <progress value={upload.sent} max={upload.total} aria-label="Upload progress" className="h-2 w-full overflow-hidden rounded-full accent-[var(--color-brand)]" />
            <p className="text-xs text-stone">
              {megabytes(upload.sent)} of {megabytes(upload.total)}. Keep this page open until it finishes.
            </p>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {failed && upload.canRetry && <Button size="lg" onClick={() => void send()} className="w-full sm:w-auto"><Upload aria-hidden /> Try again</Button>}
          {failed && <Button variant="secondary" size="lg" onClick={retake} className="w-full sm:w-auto"><RotateCcw aria-hidden /> Record again</Button>}
          {!failed && <Button variant="secondary" size="lg" onClick={() => void cancelUpload()} className="w-full sm:w-auto">Cancel upload</Button>}
        </div>
        {failed && <div><LinkButton onClick={onSwitch}>Answer another way</LinkButton></div>}
      </div>
    );
  }

  const { state, problem } = recorder;
  return (
    <div className="flex flex-col gap-4">
      {state === "idle" && (
        <>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[13px] leading-relaxed text-charcoal">
            <li>Talk about one or two pieces of work: the situation, what you did yourself, and what came of it.</li>
            <li>You have up to {limit}. You can watch it back and record again as often as you like.</li>
            <li>Nothing is sent until you choose &ldquo;Use this recording&rdquo;.</li>
          </ul>
          <div className="flex flex-wrap gap-3">
            <Button size="lg" onClick={() => void recorder.open()} className="w-full sm:w-auto">
              {wanted === "video" ? <Camera aria-hidden /> : <Mic aria-hidden />} {wanted === "video" ? "Turn on camera and microphone" : "Turn on microphone"}
            </Button>
            {retaking && <Button variant="secondary" size="lg" onClick={() => { recorder.discard(); setRetaking(false); }} className="w-full sm:w-auto">Keep my earlier recording</Button>}
          </div>
          <div><LinkButton onClick={onSwitch}>Answer another way</LinkButton></div>
        </>
      )}

      {state === "asking" && (
        <p role="status" className="text-sm text-charcoal">
          Your browser is asking for permission. Choose &ldquo;Allow&rdquo; to carry on.
        </p>
      )}

      {(state === "ready" || state === "recording") && (
        <>
          {wanted === "video" ? (
            <video ref={preview} autoPlay muted playsInline aria-label="Live preview of your camera" className="aspect-video w-full -scale-x-100 rounded-[12px] bg-ink object-cover" />
          ) : (
            <Levels levels={recorder.levels} />
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm text-ink" role="status" aria-live="polite">
              {state === "recording" ? (
                <>
                  <Circle aria-hidden className="size-3 fill-danger text-danger" /> Recording
                </>
              ) : (
                "Ready when you are"
              )}
            </p>
            <p className="font-mono text-sm tabular-nums text-ink" aria-label={state === "recording" ? `${clock(recorder.elapsedMs)} recorded, of ${limit}` : `Up to ${limit}`}>
              {clock(recorder.elapsedMs)} / {limit}
            </p>
          </div>
          {wanted === "video" && <Levels levels={recorder.levels} compact />}
          <div className="flex flex-wrap gap-3">
            {state === "ready" ? (
              <Button size="lg" onClick={recorder.start} className="w-full sm:w-auto"><Circle aria-hidden className="fill-current" /> Start recording</Button>
            ) : (
              <Button size="lg" onClick={recorder.stop} className="w-full sm:w-auto"><Square aria-hidden className="fill-current" /> Stop</Button>
            )}
            <Button variant="secondary" size="lg" onClick={() => { recorder.discard(); setRetaking(false); }} className="w-full sm:w-auto">Cancel</Button>
          </div>
          {state === "recording" && <p className="text-xs text-stone">Recording stops by itself at {limit}.</p>}
        </>
      )}

      {state === "recorded" && recorder.recorded && (
        <>
          <p className="text-sm text-ink">Watch or listen back. If you&apos;re happy with it, use it. If not, record again: the earlier take is thrown away.</p>
          <RecordingPlayer blob={recorder.recorded.video ?? recorder.recorded.audio} kind={recorder.recorded.video ? "video" : "audio"} label={`Your recording, ${clock(recorder.recorded.durationMs)} long`} />
          <div className="flex flex-wrap gap-3">
            <Button size="lg" onClick={() => void send()} className="w-full sm:w-auto"><Upload aria-hidden /> Use this recording</Button>
            <Button variant="secondary" size="lg" onClick={retake} className="w-full sm:w-auto"><RotateCcw aria-hidden /> Record again</Button>
            <Button variant="ghost" size="lg" onClick={() => { recorder.discard(); setRetaking(false); }} className="w-full sm:w-auto"><Trash2 aria-hidden /> Discard</Button>
          </div>
        </>
      )}

      {state === "problem" && problem && (
        <>
          <div role="alert" className="rounded-[12px] border border-danger/25 bg-danger/[0.07] px-3.5 py-3">
            <p className="text-sm font-medium text-ink">{problem.title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-charcoal">{problem.message}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {problem.code !== "unsupported" && problem.code !== "insecure" && (
              <Button size="lg" onClick={() => void recorder.open()} className="w-full sm:w-auto">Try again</Button>
            )}
            <Button variant="secondary" size="lg" onClick={onSwitch} className="w-full sm:w-auto">Answer another way</Button>
          </div>
        </>
      )}
    </div>
  );
}

/** The microphone's level over the last few seconds, so it's plain that sound is being picked up. */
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

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-brand-ink underline-offset-4 hover:underline sm:min-h-8">
      {children}
    </button>
  );
}
