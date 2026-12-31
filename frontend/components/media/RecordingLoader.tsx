"use client";

import { Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { RecordingPlayer } from "@/components/media/RecordingPlayer";
import { Button } from "@/components/ui/Button";
import { megabytes } from "@/lib/recording";
import { errorMessage } from "@/services/api";
import { readRecording } from "@/services/recordings";

type Props = {
  /** The API path the recording is read from, with the reader's own sign-in. */
  path: string;
  kind: "video" | "audio";
  /** "Play my recording" */
  action: string;
  /** For people who can't see the player: "Your recorded answer". */
  label: string;
  seek?: { ms: number } | null;
  /** Sent with every range: a guest's application token. */
  headers?: Record<string, string>;
  /** The API refused or failed: the page may want to refresh what it knows (an approval that ended, say). */
  onRefused?: (error: unknown) => void;
  onLoaded?: () => void;
};

type State = { phase: "idle" } | { phase: "loading"; read: number; total: number | null } | { phase: "ready"; blob: Blob } | { phase: "failed"; message: string };

/**
 * A recording that isn't fetched until someone asks for it. It is read into this page's memory, range by range, and
 * dropped again when the page is left: there is no address to copy, bookmark or pass on.
 */
export function RecordingLoader({ path, kind, action, label, seek, headers, onRefused, onLoaded }: Props) {
  const [state, setState] = useState<State>({ phase: "idle" });
  const request = useRef<AbortController | null>(null);

  // Another recording (or the same one after access changed) starts closed again.
  const [shown, setShown] = useState(path);
  if (shown !== path) {
    setShown(path);
    setState({ phase: "idle" });
  }
  useEffect(() => () => request.current?.abort(), [path]);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState({ phase: "loading", read: 0, total: null });
    try {
      const blob = await readRecording(path, {
        signal: controller.signal,
        headers,
        onProgress: (read, total) => !controller.signal.aborted && setState({ phase: "loading", read, total }),
      });
      if (controller.signal.aborted) return;
      setState({ phase: "ready", blob });
      onLoaded?.();
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({ phase: "failed", message: errorMessage(error, "The recording couldn't be opened. Try again.") });
      onRefused?.(error);
    }
  }, [path, headers, onLoaded, onRefused]);

  if (state.phase === "ready") return <RecordingPlayer blob={state.blob} kind={kind} label={label} seek={seek} />;
  const loading = state.phase === "loading";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="md" loading={loading} onClick={() => void load()} className="min-h-11 sm:min-h-9">
          {!loading && <Play aria-hidden />} {loading ? "Opening…" : state.phase === "failed" ? "Try again" : action}
        </Button>
        {loading && (
          <progress
            className="h-1.5 w-40 max-w-full overflow-hidden rounded-full accent-[var(--color-brand)]"
            aria-label="Opening the recording"
            {...(state.total ? { value: state.read, max: state.total } : {})}
          />
        )}
        {loading && state.total !== null && <span className="text-xs text-stone">{megabytes(state.read)} of {megabytes(state.total)}</span>}
      </div>
      {state.phase === "failed" && <p role="alert" className="text-[13px] text-danger">{state.message}</p>}
    </div>
  );
}
