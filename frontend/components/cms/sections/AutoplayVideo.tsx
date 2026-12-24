"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useDemoAutoplay, useOnScreen } from "@/components/motion/playback";

/**
 * A video an editor set to play by itself: muted and looping, and only while it's on screen and the tab is showing,
 * so it never plays to nobody. The poster fills its reserved space until then, so nothing shifts. A button over its
 * corner pauses it for good (WCAG 2.2.2) and plays it again when asked.
 *
 * It never starts by itself for a visitor who asks for less motion or to save data, inside a section the editor made
 * still, or when Design & Branding has demonstrations wait for a click: then it waits with its own controls.
 */
export function AutoplayVideo({ src, type, poster, label, width, height }: { src: string; type?: string; poster?: string; label: string; width: number; height: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const onScreen = useOnScreen(ref, "120px");
  // A still section, reduced motion or saving data can only be known in the browser: until then, its own controls.
  const auto = useDemoAutoplay(ref);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video || !auto) return;
    video.muted = true; // the property as well as the attribute: browsers autoplay only silent video
    if (onScreen && !paused) video.play().catch(() => (video.controls = true));
    else video.pause();
  }, [auto, onScreen, paused]);

  return (
    <div className="relative">
      <video
        ref={ref}
        muted
        loop
        playsInline
        controls={!auto}
        preload={auto ? "metadata" : "none"}
        poster={poster}
        aria-label={label}
        width={width}
        height={height}
        className="h-auto w-full rounded-[20px] bg-ink/5"
      >
        <source src={src} type={type} />
      </video>
      {auto && (
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          aria-label={paused ? `Play the video: ${label}` : `Pause the video: ${label}`}
          className="absolute bottom-3 left-3 grid size-9 cursor-pointer place-items-center rounded-full border border-ink/10 bg-surface-raised/85 text-ink shadow-soft backdrop-blur-sm transition-[background-color,transform] duration-200 hover:bg-surface-raised active:scale-95"
        >
          {paused ? <Play aria-hidden className="ml-px size-3.5 fill-current" strokeWidth={0} /> : <Pause aria-hidden className="size-3.5 fill-current" strokeWidth={0} />}
        </button>
      )}
    </div>
  );
}
