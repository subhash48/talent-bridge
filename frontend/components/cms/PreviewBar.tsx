import { Eye } from "lucide-react";

import { PreviewEditing } from "@/components/cms/PreviewEditing";
import { isPreview } from "@/lib/cms/fetch";

/**
 * Shown only in preview mode: a bar along the bottom saying the page has unpublished changes, with a way out. Everyone
 * else gets nothing from this component (no markup, no script).
 */
export async function PreviewBar({ path = "/" }: { path?: string }) {
  if (!(await isPreview())) return null;
  return (
    <>
      <div
        role="status"
        className="fixed inset-x-0 bottom-0 z-[70] flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-ink px-4 py-2.5 text-[0.875rem] text-on-brand dark:border-t dark:border-border-strong dark:bg-overlay dark:text-ink"
      >
        <span className="inline-flex items-center gap-2 font-semibold">
          <Eye aria-hidden className="size-4" />
          Preview: unpublished changes are showing
        </span>
        {/* A plain link, not next/link: a prefetch would leave preview mode by itself. */}
        <a href={`/api/draft-mode/disable?redirect=${encodeURIComponent(path)}`} className="rounded underline underline-offset-4 hover:text-sky dark:hover:text-brand-ink">
          Exit preview
        </a>
      </div>
      <PreviewEditing />
    </>
  );
}
