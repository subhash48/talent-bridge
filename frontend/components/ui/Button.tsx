import { LoaderCircle } from "lucide-react";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const VARIANTS = {
  // Deep blue: the one action that matters most wherever it appears. A faint lighter top edge and a soft blue
  // shadow, as on the approved designs' Get started.
  primary:
    "bg-brand bg-[linear-gradient(180deg,rgb(255_255_255/0.07),rgb(255_255_255/0))] text-on-brand shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(11_21_25/0.12),0_10px_22px_-12px_rgb(11_93_133/0.7)] hover:bg-brand-hover hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(11_21_25/0.12),0_14px_26px_-12px_rgb(11_93_133/0.75)]",
  // A near-white pill with a hairline: the second action beside a primary one.
  secondary: "border border-border-strong bg-surface-raised text-ink shadow-[0_1px_2px_rgb(11_21_25/0.05)] hover:border-ink/30 hover:bg-surface",
  ghost: "text-stone hover:bg-muted hover:text-ink",
  ai: "border border-accent/20 bg-brand-soft text-brand-ink hover:border-accent/40 hover:bg-accent-soft",
  danger: "border border-danger/25 bg-danger/[0.06] text-danger hover:bg-danger/[0.12]",
  // On a picture or a tinted panel: the surface at 80%, with a hairline.
  glass: "bg-glass text-ink ring-1 ring-ink/10 hover:bg-surface-raised",
} as const;

// 14 to 15px, medium weight, pill-shaped, and never taller than 44px. The marketing pages' Design & Branding can set
// another button shape (--radius-button, lib/cms/design.ts); everywhere else the variable is unset and buttons stay pills.
const SIZES = {
  sm: "h-8 gap-1.5 rounded-[var(--radius-button,9999px)] px-3 text-[13px] [&_svg]:size-3.5",
  md: "h-9 gap-2 rounded-[var(--radius-button,9999px)] px-4 text-[0.875rem] [&_svg]:size-4",
  lg: "h-11 gap-2 rounded-[var(--radius-button,9999px)] px-5 text-[0.9375rem] [&_svg]:size-4",
  icon: "size-9 rounded-full [&_svg]:size-[1.0625rem]",
  "icon-sm": "size-8 rounded-full [&_svg]:size-3.5",
} as const;

export type ButtonVariant = keyof typeof VARIANTS;
export type ButtonSize = keyof typeof SIZES;

type StyleOptions = { variant?: ButtonVariant; size?: ButtonSize; className?: string };

/**
 * Button classes, also used to style links that look like buttons. `ui-button` marks it for the marketing pages' small
 * lift on hover and settle on press (globals.css, only inside .cms-site); the product's own screens don't move.
 */
export function buttonStyles({ variant = "primary", size = "md", className }: StyleOptions = {}) {
  return cn(
    "ui-button inline-flex shrink-0 items-center justify-center font-medium tracking-[-0.005em] whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out select-none active:scale-[0.98] disabled:pointer-events-none disabled:not-aria-busy:opacity-50 [&_svg]:shrink-0",
    VARIANTS[variant],
    SIZES[size],
    className,
  );
}

type ButtonProps = ComponentProps<"button"> &
  StyleOptions & {
    /** Working: a spinner replaces the leading icon, the button can't be pressed again, and it says so (aria-busy). */
    loading?: boolean;
  };

export function Button({ variant, size, type = "button", className, loading = false, disabled, children, ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonStyles({ variant, size, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <LoaderCircle aria-hidden className="animate-spin" />}
      {children}
    </button>
  );
}
