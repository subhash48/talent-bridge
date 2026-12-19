import Link from "next/link";

import { EXPERIENCE_LIST, type ExperienceId } from "@/lib/experiences";
import { cn } from "@/lib/utils";

type ExperienceSwitchProps = {
  /** The experience on screen; none on pages that aren't either home page. */
  active?: ExperienceId;
  /** tabs: words with a blue line under the one you're on (the header). segmented: a pill with a sliding thumb (phones). */
  variant?: "tabs" | "segmented";
  className?: string;
  onNavigate?: () => void;
};

/**
 * Personal or Business HQ: the two home pages (/ and /business). They're links, so each experience has its own
 * address to share and search engines see both, and switching works without any script.
 */
export function ExperienceSwitch({ active, variant = "tabs", className, onNavigate }: ExperienceSwitchProps) {
  if (variant === "segmented") {
    return (
      <nav aria-label="Experience" className={cn("inline-flex rounded-full border border-border bg-surface p-1 shadow-soft", className)}>
        {EXPERIENCE_LIST.map(({ id, label, path }) => (
          <Link
            key={id}
            href={path}
            onClick={onNavigate}
            aria-current={active === id ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center rounded-full px-4 text-[0.875rem] font-semibold whitespace-nowrap transition-[background-color,color,box-shadow] duration-200",
              active === id ? "bg-ink text-canvas shadow-soft" : "text-stone hover:text-ink",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <nav aria-label="Experience" className={cn("flex items-center gap-8", className)}>
      {EXPERIENCE_LIST.map(({ id, label, path }) => (
        <Link
          key={id}
          href={path}
          onClick={onNavigate}
          aria-current={active === id ? "page" : undefined}
          className={cn(
            "relative inline-flex h-10 items-center text-[0.96875rem] font-semibold tracking-[-0.01em] whitespace-nowrap transition-colors duration-200",
            "after:absolute after:inset-x-0 after:bottom-0.5 after:h-[2px] after:origin-center after:scale-x-0 after:rounded-full after:bg-accent after:transition-transform after:duration-300 after:ease-out",
            active === id ? "text-ink after:scale-x-100" : "text-stone hover:text-ink hover:after:scale-x-50",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
