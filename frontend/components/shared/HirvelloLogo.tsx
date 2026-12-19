import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/**
 * Hirvello's mark: a forward-leaning H in blue with a small flag at its top left, as on hirvello.com.
 * Light is for the page (blue mark, navy words; both lift for the dark theme), dark for blue panels (white), and mono
 * takes the text colour around it.
 */
type Tone = "light" | "dark" | "mono";

/** The H's outline, on a 40 by 34 grid. Shared with app/icon.svg and the social card. */
export const MARK_PATHS = ["M8 2H17L14.5 13.2 25 10.4 27 2H36L29 32H20L23.8 15.8Q11 21 9.8 28L9 32H1Z", "M0 2H6L5 6Z"] as const;

type MarkProps = ComponentProps<"svg"> & { tone?: Tone };

const MARK_TONES: Record<Tone, string> = { light: "text-accent", dark: "text-on-brand", mono: "" };

export function HirvelloMark({ tone = "light", className, ...props }: MarkProps) {
  return (
    <svg
      viewBox="0 0 40 34"
      aria-hidden="true"
      focusable="false"
      className={cn("h-6 w-auto shrink-0", MARK_TONES[tone], className)}
      {...props}
    >
      {MARK_PATHS.map((d) => (
        <path key={d} fill="currentColor" d={d} />
      ))}
    </svg>
  );
}

/** The wordmark: Hirvello, tight and heavy. */
export function HirvelloWordmark({ tone = "light", className }: { tone?: Tone; className?: string }) {
  return (
    <span
      className={cn(
        "font-sans text-[1.375rem] leading-none font-bold tracking-[-0.055em] whitespace-nowrap",
        tone === "light" && "text-ink",
        className,
      )}
    >
      Hirvello
    </span>
  );
}

/** The mark and the wordmark side by side, as on every header. */
export function HirvelloLogo({ tone = "light", className }: { tone?: Tone; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", tone === "dark" ? "text-on-brand" : "text-ink", className)}>
      <HirvelloMark tone={tone} className="h-[1.3rem]" />
      <HirvelloWordmark tone={tone} />
    </span>
  );
}
