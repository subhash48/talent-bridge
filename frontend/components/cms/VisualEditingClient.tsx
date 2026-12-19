"use client";

import type { HistoryAdapter, HistoryAdapterNavigate } from "@sanity/visual-editing";
import { VisualEditing } from "@sanity/visual-editing/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";

/**
 * Connects a previewed page to the Studio's Presentation tool: the Studio follows the editor's clicks around the site,
 * and the page re-renders (with the latest drafts) when they edit. Loaded only in preview mode (PreviewEditing), so
 * no visitor ever downloads it.
 */
export default function VisualEditingClient() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const navigateRef = useRef<HistoryAdapterNavigate | undefined>(undefined);

  const history = useMemo<HistoryAdapter>(
    () => ({
      subscribe(navigate) {
        navigateRef.current = navigate;
        return () => {
          navigateRef.current = undefined;
        };
      },
      update(update) {
        if (update.type === "push") router.push(update.url);
        else if (update.type === "replace") router.replace(update.url);
        else if (update.type === "pop") router.back();
      },
    }),
    [router],
  );

  useEffect(() => {
    navigateRef.current?.({ type: "push", url: `${pathname}${search ? `?${search}` : ""}` });
  }, [pathname, search]);

  return (
    <VisualEditing
      portal
      history={history}
      refresh={() => {
        router.refresh();
        return Promise.resolve();
      }}
    />
  );
}
