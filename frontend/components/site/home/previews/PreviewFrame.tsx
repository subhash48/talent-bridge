import { UserRound } from "lucide-react";
import type { ReactNode } from "react";

import { HirvelloMark } from "@/components/shared/HirvelloLogo";
import { cn } from "@/lib/utils";

type PreviewFrameProps = {
  /** What the picture shows, for screen readers: the picture itself is drawn, not read. */
  label: string;
  /** The app's tabs, as that part of Hirvello names them, and the one this view is on. */
  tabs: readonly string[];
  active: string;
  children: ReactNode;
};

/**
 * A picture of one Hirvello screen for the home page: a quiet tile, 4:3, holding the app's window with its mark,
 * tabs and account button, and the view under them. Everything inside is sized in em off one font size that
 * follows the tile's width (cqw), so the pictures scale together and keep their proportions from a phone to a wide
 * screen. It's drawn with the site's own colours (so it follows light and dark), sample data only, and nothing in it
 * can be clicked.
 */
export function PreviewFrame({ label, tabs, active, children }: PreviewFrameProps) {
  return (
    <div className="@container">
      <figure
        role="img"
        aria-label={label}
        className="aspect-[4/3] overflow-hidden rounded-[22px] border border-border bg-muted p-[1.4em] text-[clamp(0.6562rem,3.15cqw,0.8125rem)] leading-snug text-ink select-none"
      >
        <div className="flex h-full flex-col overflow-hidden rounded-[14px] border border-border bg-surface-raised shadow-soft">
          <div className="flex items-center gap-[0.5em] border-b border-border px-[1em] py-[0.7em]">
            <HirvelloMark className="h-[1.2em]" />
            <span className="text-[1.1em] leading-none font-bold tracking-[-0.05em] @max-[360px]:hidden">Hirvello</span>
            <span className="ml-auto flex items-center gap-[0.15em]">
              {tabs.map((tab) => (
                <span
                  key={tab}
                  className={cn(
                    "rounded-full px-[0.6em] py-[0.3em] text-[0.82em] font-medium whitespace-nowrap",
                    tab === active ? "bg-brand-soft text-brand-ink" : "text-stone",
                  )}
                >
                  {tab}
                </span>
              ))}
            </span>
            <span className="flex size-[1.8em] shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
              <UserRound className="size-[1em]" strokeWidth={2} />
            </span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col px-[1em] py-[0.85em]">{children}</div>
        </div>
      </figure>
    </div>
  );
}
