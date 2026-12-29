"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

type Props = {
  /** The recording, already in this page's memory. It is given a temporary address that only this page can use. */
  blob: Blob;
  kind: "video" | "audio";
  /** What this is, for people who can't see it: "Your recorded answer". */
  label: string;
  /** Play from here (a source excerpt's timestamp). A new object each time, so the same place can be chosen twice. */
  seek?: { ms: number } | null;
  className?: string;
};

/**
 * Plays a recording with the browser's own controls (keyboard, captions menu, speed). It never autoplays, never
 * offers a download and never shows in picture-in-picture, and the temporary address is taken back as soon as the
 * player leaves the page. The words are always on the page beside it, so nobody has to listen to know what was said.
 */
export function RecordingPlayer({ blob, kind, label, seek, className }: Props) {
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);

  useEffect(() => {
    const element = player.current;
    if (!element) return;
    const url = URL.createObjectURL(blob);
    element.src = url;
    // A recording made in the browser carries no length, so the player can't seek until it has been told one:
    // jumping far past the end makes the browser work it out, then playback returns to the start.
    let measuring = false;
    const onMetadata = () => {
      if (Number.isFinite(element.duration)) return;
      measuring = true;
      element.currentTime = Number.MAX_SAFE_INTEGER;
    };
    const onDuration = () => {
      if (!measuring || !Number.isFinite(element.duration)) return;
      measuring = false;
      element.currentTime = 0;
    };
    element.addEventListener("loadedmetadata", onMetadata);
    element.addEventListener("durationchange", onDuration);
    return () => {
      element.removeEventListener("loadedmetadata", onMetadata);
      element.removeEventListener("durationchange", onDuration);
      element.pause();
      element.removeAttribute("src");
      element.load();
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  useEffect(() => {
    const element = player.current;
    if (!element || !seek) return;
    element.currentTime = seek.ms / 1000;
    void element.play().catch(() => undefined); // the browser may want a click first: the controls are right there
  }, [seek]);

  const shared = {
    ref: player,
    controls: true,
    preload: "metadata" as const,
    controlsList: "nodownload noremoteplayback",
    "aria-label": label,
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
  };
  if (kind === "audio") return <audio {...shared} className={cn("w-full", className)} />;
  return <video {...shared} playsInline disablePictureInPicture className={cn("aspect-video w-full rounded-[12px] bg-ink object-contain", className)} />;
}
