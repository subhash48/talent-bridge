import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { HirvelloMark } from "@/components/shared/HirvelloLogo";
import { cn } from "@/lib/utils";

export type WindowNavItem = { label: string; icon: LucideIcon };

/**
 * A drawing of a Hirvello screen for the website: a title bar with the logo, a Workspace sidebar with one place
 * highlighted, and the page. Not the real app: the walkthrough, Meet Bobby and the inner pages use it to show what a
 * screen looks like, with sample content, and say so beside it. The sidebar folds away when the window is narrow.
 */
export function AppWindow({
  nav,
  active,
  children,
  className,
}: {
  nav: readonly WindowNavItem[];
  active: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("@container flex h-full flex-col overflow-hidden rounded-[14px] border border-border bg-surface-raised shadow-window", className)}>
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-4">
        <span className="flex items-center gap-1.5 text-[13px] font-medium tracking-[-0.01em] text-ink">
          <HirvelloMark className="h-3.5" />
          Hirvello
        </span>
        <span aria-hidden className="flex gap-1">
          {[0, 1, 2].map((dot) => (
            <i key={dot} className="size-1.5 rounded-full bg-line/70" />
          ))}
        </span>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="hidden w-[9.25rem] shrink-0 border-r border-border bg-canvas/50 px-2.5 py-4 @[30rem]:block">
          <p className="px-2 text-[10px] tracking-[0.14em] text-faint uppercase">Workspace</p>
          <ul className="mt-2.5 flex flex-col gap-0.5">
            {nav.map(({ label, icon: Icon }) => (
              <li
                key={label}
                className={cn(
                  "flex h-8 items-center gap-2 rounded-[8px] px-2 text-[12px] whitespace-nowrap",
                  label === active ? "bg-accent-soft font-medium text-brand-ink" : "text-stone",
                )}
              >
                <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={1.8} />
                {label}
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0 flex-1 px-4 py-4 @[30rem]:px-5 @[30rem]:py-5">{children}</div>
      </div>
    </div>
  );
}

/** A page's heading inside a window: a small teal label, the title and one quiet line. */
export function WindowHeading({ label, title, line }: { label: string; title: string; line?: string }) {
  return (
    <div>
      <p className="text-[11px] text-brand-ink">{label}</p>
      <p className="mt-1 text-[1.25rem] leading-tight tracking-[-0.02em] text-ink">{title}</p>
      {line && <p className="mt-1 text-[11px] text-stone">{line}</p>}
    </div>
  );
}

/** A row in a window: initials on a pale tile, a title and a line, and a tag on the right. */
export function WindowRow({ initials, title, line, tag, tone = "teal" }: { initials?: string; title: string; line: string; tag?: string; tone?: "teal" | "neutral" | "success" | "caution" }) {
  return (
    <div className="flex items-center gap-3 rounded-[10px] border border-border bg-surface px-3 py-2.5">
      {initials && (
        <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-accent-soft/80 text-[11px] font-medium text-brand-ink">{initials}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-medium text-ink">{title}</span>
        <span className="block truncate text-[11px] text-stone">{line}</span>
      </span>
      {tag && <WindowTag tone={tone}>{tag}</WindowTag>}
    </div>
  );
}

const TAG_TONES = {
  teal: "bg-accent-soft/80 text-brand-ink",
  neutral: "bg-muted text-charcoal",
  success: "bg-success/[0.1] text-success",
  caution: "bg-caution/[0.1] text-caution",
} as const;

export function WindowTag({ children, tone = "teal" }: { children: ReactNode; tone?: keyof typeof TAG_TONES }) {
  return <span className={cn("shrink-0 rounded-[6px] px-2 py-1 text-[10.5px] leading-none font-medium whitespace-nowrap", TAG_TONES[tone])}>{children}</span>;
}
