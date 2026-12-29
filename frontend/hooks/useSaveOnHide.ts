"use client";

import { useEffect, useRef } from "react";

/**
 * Save at once when the page stops being shown: a tab switched away from, a phone's browser sent to the background,
 * a page being closed or refreshed. A pause in typing saves too, but this is the last moment a page is sure to get,
 * so nothing typed in the seconds before it is lost. `save` is called with nothing to save as well: it must cope.
 */
export function useSaveOnHide(save: () => void): void {
  const latest = useRef(save);
  useEffect(() => {
    latest.current = save;
  });
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") latest.current();
    };
    const leaving = () => latest.current();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leaving);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leaving);
    };
  }, []);
}
