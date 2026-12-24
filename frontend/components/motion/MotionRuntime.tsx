"use client";

import { useLayoutEffect, useRef } from "react";

// Set once the first page of this visit has started its motion: later pages arrive by a move within the site.
let visited = false;

/** The mode this page's motion runs in, or null when it stays still. */
function modeOf(root: HTMLElement): "once" | "scroll" | null {
  if (root.dataset.motion !== "on" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  if (root.dataset.motionMobile === "off" && window.matchMedia("(max-width: 767px)").matches) return null;
  if (root.dataset.motionScroll === "scroll" && CSS.supports("animation-timeline: view()")) return "scroll";
  return "once";
}

/**
 * Starts the motion of the marketing page it sits in (its closest `.cms-site`): each part marked data-reveal comes in
 * as it scrolls into view, once (lib/motion.ts, app/globals.css). It runs before the browser paints, and first marks
 * what is already on screen as there, so nothing on screen blinks out: the page as the server sent it is the page as
 * it stays. After a move from another page of the site, what's on screen comes in too, as the new page's arrival.
 *
 * With the "follow the scroll" choice in a browser that ties animations to the scroll, the CSS does it all. Parts added
 * later (the Studio's Preview re-rendering a section) are picked up as they appear. Leaving the page stops it all.
 */
export function MotionRuntime() {
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const root = marker.current?.closest<HTMLElement>(".cms-site");
    if (!root) return;
    const html = document.documentElement;
    const mode = modeOf(root);
    const arrived = visited;
    visited = true;
    if (!mode) return;
    html.dataset.motionReady = mode;
    if (mode === "scroll") return () => void delete html.dataset.motionReady;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.revealed = "in";
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    const frames: number[] = [];
    const take = (elements: Iterable<HTMLElement>, onArrival: boolean) => {
      const onScreen: HTMLElement[] = [];
      for (const element of elements) {
        if (element.dataset.revealed) continue;
        // In a section the editor made still: simply there.
        if (element.closest("[data-still]")) {
          element.dataset.revealed = "instant";
          continue;
        }
        // On screen or already above it: there as the page was sent, or coming in now as a new page arrives.
        if (element.getBoundingClientRect().top < window.innerHeight * 0.92) onScreen.push(element);
        else observer.observe(element);
      }
      if (!onArrival) {
        for (const element of onScreen) element.dataset.revealed = "instant";
        return;
      }
      // Two frames: the first paints them hidden, the second lets them come in.
      frames.push(requestAnimationFrame(() => frames.push(requestAnimationFrame(() => onScreen.forEach((element) => (element.dataset.revealed = "in"))))));
    };
    take(root.querySelectorAll<HTMLElement>("[data-reveal]"), arrived);

    const watcher = new MutationObserver((records) => {
      const added: HTMLElement[] = [];
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          if (node.matches("[data-reveal]")) added.push(node);
          added.push(...node.querySelectorAll<HTMLElement>("[data-reveal]"));
        });
      }
      if (added.length) take(added, false);
    });
    watcher.observe(root, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      watcher.disconnect();
      frames.forEach(cancelAnimationFrame);
      delete html.dataset.motionReady;
    };
  }, []);
  return <span ref={marker} hidden />;
}
