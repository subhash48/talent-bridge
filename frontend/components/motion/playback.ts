"use client";

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

/**
 * Whether a product demonstration (a video, the evidence demo, Bobby's samples) may start by itself: never for a
 * visitor who asks for less motion, never inside a section the editor made still, and only when Design & Branding
 * lets demonstrations play by themselves (the page root's data-motion-demos, which is "click" whenever motion is off or
 * the Studio's Preview keeps the page still). Outside the marketing pages, yes.
 */
export function demosMayPlay(element: Element | null | undefined): boolean {
  if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (element.closest("[data-still]")) return false;
  const root = element.closest<HTMLElement>(".cms-site");
  return !root || root.dataset.motionDemos !== "click";
}

/** Whether the visitor's device asks to save data (a phone on a metered connection, for example). */
export const savesData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/**
 * Whether the element is on screen (within `margin`), and whether the tab is showing: false on the server, while
 * hydrating, and once it scrolls away or the tab is hidden, so a demonstration can pause whenever nobody can see it.
 */
export function useOnScreen(ref: RefObject<Element | null>, margin = "0px"): boolean {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let intersecting = false;
    const update = () => setOnScreen(intersecting && document.visibilityState === "visible");
    const observer = new IntersectionObserver(
      ([entry]) => {
        intersecting = entry.isIntersecting;
        update();
      },
      { rootMargin: margin },
    );
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [ref, margin]);
  return onScreen;
}

const subscribeToMotionPreference = (onChange: () => void) => {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/**
 * demosMayPlay() for the element in `ref` (and not when saving data), as React state: false on the server and while
 * hydrating, then the browser's answer, kept up to date if the visitor changes their motion preference.
 */
export function useDemoAutoplay(ref: RefObject<Element | null>): boolean {
  return useSyncExternalStore(
    subscribeToMotionPreference,
    () => demosMayPlay(ref.current) && !savesData(),
    () => false,
  );
}
