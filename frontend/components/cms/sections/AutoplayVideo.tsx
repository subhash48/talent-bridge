"use client";

import { useEffect, useRef } from "react";

/**
 * A muted, looping video that starts by itself, unless the visitor's device asks for less motion: then it waits, with
 * its controls, for a press of play. The poster fills its reserved space until then, so nothing shifts.
 */
export function AutoplayVideo({ src, type, poster, label, width, height }: { src: string; type?: string; poster?: string; label: string; width: number; height: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    video.controls = reduce;
    if (!reduce) void video.play().catch(() => (video.controls = true));
  }, []);
  return (
    <video ref={ref} muted loop playsInline preload="metadata" poster={poster} aria-label={label} width={width} height={height} className="h-auto w-full rounded-[20px] bg-ink/5">
      <source src={src} type={type} />
    </video>
  );
}
