"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useDemoAutoplay } from "@/components/motion/playback";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";

/** Calls back once the browser is idle (soon after in Safari, which can't say) and returns how to cancel. */
function whenIdle(callback: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(callback, { timeout: 2000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(callback, 200);
  return () => window.clearTimeout(id);
}

/**
 * The product demo on the hero laptop's display: ten seconds of the recruiter workspace, silent and looping, filling
 * the display (media/hero-demo renders it). It plays over the picture of its first frame and fades in once it runs,
 * so nothing jumps. `onVideo` hands the video to the orbit (HeroOrbit), which keeps time with it.
 *
 * Not at all for reduced motion: the picture stays. When the browser asks to save data, or Design & Branding has
 * product demonstrations wait for a click, the picture stays with a play button on it. Otherwise it is fetched after
 * the page has loaded, once the browser is idle and the laptop is on or near the screen, so it never competes with the
 * page itself. It pauses off screen and in a background tab, and the button on the display pauses it, and the cards
 * with it, for good (WCAG 2.2.2): it plays again only when asked.
 */
export function HeroDemoVideo({ onVideo }: { onVideo?: (video: HTMLVideoElement | null) => void }) {
  // False on the server and while hydrating: the page starts with the picture alone.
  const motion = useMediaQuery("(prefers-reduced-motion: no-preference)");
  const [wanted, setWanted] = useState(false);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  // Whether it may start by itself (lib/motion: the site's choice, saving data); otherwise it waits for the button.
  const auto = useDemoAutoplay(box);
  const shown = motion && wanted;

  useEffect(() => {
    const element = box.current;
    if (!motion || !element || !auto) return;
    let observer: IntersectionObserver | undefined;
    let cancelIdle = () => {};
    const watch = () => {
      cancelIdle = whenIdle(() => {
        observer = new IntersectionObserver(
          (entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            observer?.disconnect();
            setWanted(true);
          },
          { rootMargin: "200px" },
        );
        observer.observe(element);
      });
    };
    if (document.readyState === "complete") watch();
    else window.addEventListener("load", watch, { once: true });
    return () => {
      window.removeEventListener("load", watch);
      cancelIdle();
      observer?.disconnect();
    };
  }, [motion, auto]);

  useEffect(() => {
    const element = video.current;
    if (!shown || !element) return;
    element.muted = true; // the property as well as the attribute: browsers autoplay only silent video
    let inView = false;
    const update = () => {
      if (inView && !paused && document.visibilityState === "visible") element.play().catch(() => {});
      else element.pause();
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [shown, paused]);

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    setPaused(!paused);
    if (paused) element.play().catch(() => {});
    else element.pause();
  };

  return (
    <>
      <div ref={box} className="absolute inset-0">
        {shown && (
          <video
            ref={(element) => {
              video.current = element;
              onVideo?.(element);
              return () => onVideo?.(null);
            }}
            aria-hidden
            muted
            loop
            playsInline
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            onPlaying={() => setRunning(true)}
            className={cn("size-full object-fill transition-opacity duration-500", running ? "opacity-100" : "opacity-0")}
          >
            <source src="/videos/hero-screen.webm" type="video/webm" />
            <source src="/videos/hero-screen.mp4" type="video/mp4" />
          </video>
        )}
      </div>
      {motion && !auto && !wanted && (
        <button
          type="button"
          onClick={() => setWanted(true)}
          aria-label="Play the product demo"
          title="Play the demo"
          className="absolute bottom-[3%] left-[2%] z-[3] grid size-8 cursor-pointer place-items-center rounded-full border border-ink/10 bg-surface-raised/85 text-ink shadow-soft backdrop-blur-sm transition-colors duration-200 hover:bg-surface-raised"
        >
          <Play aria-hidden className="ml-px size-3.5 fill-current" strokeWidth={0} />
        </button>
      )}
      {shown && running && (
        <button
          type="button"
          onClick={toggle}
          aria-label={paused ? "Play the product demo" : "Pause the product demo"}
          title={paused ? "Play the demo" : "Pause the demo"}
          className="absolute bottom-[3%] left-[2%] z-[3] grid size-8 place-items-center rounded-full border border-ink/10 bg-surface-raised/85 text-ink shadow-soft backdrop-blur-sm transition-colors duration-200 hover:bg-surface-raised"
        >
          {paused ? (
            <Play aria-hidden className="ml-px size-3.5 fill-current" strokeWidth={0} />
          ) : (
            <Pause aria-hidden className="size-3.5 fill-current" strokeWidth={0} />
          )}
        </button>
      )}
    </>
  );
}
