"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

import { DropdownMenuItem } from "@/components/ui/DropdownMenu";
import { currentTheme, setThemePreference, subscribeToTheme, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

// The server can't know the visitor's theme; it renders the light label, and the browser corrects it on hydration.
const serverTheme = (): Theme => "light";

/** The theme shown right now, kept current as any toggle (or the device) changes it. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeToTheme, currentTheme, serverTheme);
}

type ThemeToggleProps = {
  /** icon: a round button for a header. row: icon and words, for a menu or a sidebar's foot. */
  variant?: "icon" | "row";
  className?: string;
};

/**
 * Switches between light and dark. It says what it will do ("Dark mode" while the page is light), and remembers the
 * choice on this device (lib/theme.ts).
 */
export function ThemeToggle({ variant = "icon", className }: ThemeToggleProps) {
  const theme = useTheme();
  const next: Theme = theme === "dark" ? "light" : "dark";
  const label = next === "dark" ? "Dark mode" : "Light mode";
  const Icon = next === "dark" ? Moon : Sun;

  if (variant === "row") {
    return (
      <button
        type="button"
        onClick={() => setThemePreference(next)}
        className={cn(
          "flex h-10 w-full items-center gap-2.5 rounded-[10px] px-3 text-[0.875rem] font-medium text-stone transition-colors duration-200 hover:bg-muted hover:text-ink",
          className,
        )}
      >
        <Icon aria-hidden className="size-4" strokeWidth={1.9} />
        {label}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setThemePreference(next)}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-stone transition-[background-color,color,transform] duration-200 hover:bg-muted hover:text-ink active:scale-95",
        className,
      )}
    >
      <Icon aria-hidden className="size-[1.0625rem]" strokeWidth={1.9} />
    </button>
  );
}

/** The same switch as an item in an account menu, beside Sign out. */
export function ThemeMenuItem() {
  const theme = useTheme();
  const next: Theme = theme === "dark" ? "light" : "dark";
  const Icon = next === "dark" ? Moon : Sun;
  return (
    <DropdownMenuItem onSelect={() => setThemePreference(next)}>
      <Icon aria-hidden /> {next === "dark" ? "Dark mode" : "Light mode"}
    </DropdownMenuItem>
  );
}
