import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/**
 * Hirvello's mark: the original forward-leaning H with a small flag at its top left, in deep teal (the approved
 * designs). Light is for the page (teal mark, ink words; both lift for the dark theme), dark for deep teal panels
 * (white), and mono takes the text colour around it.
 */
type Tone = "light" | "dark" | "mono";

/** The H's outline, on a 40 by 34 grid. Shared with app/icon.svg and the social card. */
export const MARK_PATHS = ["M8 2H17L14.5 13.2 25 10.4 27 2H36L29 32H20L23.8 15.8Q11 21 9.8 28L9 32H1Z", "M0 2H6L5 6Z"] as const;

type MarkProps = ComponentProps<"svg"> & { tone?: Tone };

const MARK_TONES: Record<Tone, string> = { light: "text-brand-ink", dark: "text-on-brand", mono: "" };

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

/** The wordmark: Hirvello, in Inter at a medium weight with a little tightening, as in the approved header. */
export function HirvelloWordmark({ tone = "light", className }: { tone?: Tone; className?: string }) {
  return (
    <span
      className={cn(
        "font-sans text-[1.4375rem] leading-none font-medium tracking-[-0.035em] whitespace-nowrap",
        tone === "light" && "text-ink",
        className,
      )}
    >
      Hirvello
    </span>
  );
}

const LOGO_SIZES = {
  // Sidebars, sign-in pages, the footer.
  md: { gap: "gap-2", mark: "h-[1.375rem]", word: "" },
  // The website's header, where the approved design sets the logo at about twice the links' size.
  lg: { gap: "gap-2.5", mark: "h-[2.05rem]", word: "text-[2.2rem] tracking-[-0.04em]" },
} as const;

/** The mark and the wordmark side by side, as on every header. */
export function HirvelloLogo({ tone = "light", size = "md", className }: { tone?: Tone; size?: keyof typeof LOGO_SIZES; className?: string }) {
  const sizes = LOGO_SIZES[size];
  return (
    <span className={cn("inline-flex items-center", sizes.gap, tone === "dark" ? "text-on-brand" : "text-ink", className)}>
      <HirvelloMark tone={tone} className={sizes.mark} />
      <HirvelloWordmark tone={tone} className={sizes.word} />
    </span>
  );
}
