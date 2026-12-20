/*
 * Light and dark. The theme is an attribute on <html> (data-theme="light" | "dark") that globals.css reads. A
 * visitor's own choice is kept in localStorage; without one, the theme follows the device's setting and changes
 * with it. THEME_SCRIPT runs in <head> before the first paint (app/layout.tsx), so a dark page never flashes light.
 */

export type Theme = "light" | "dark";
/** What a visitor chose: a theme, or "system" to follow the device. */
export type ThemePreference = Theme | "system";

export const THEME_STORAGE_KEY = "hirvello-theme";
/** The colour behind the browser's own toolbar, per theme (the website's mist by day, the canvas at night). */
export const THEME_COLORS: Record<Theme, string> = { light: "#E2F2F8", dark: "#0A1417" };

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** A stored value read back safely: anything unexpected is "system". */
export function parsePreference(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

/** The theme a preference shows, given whether the device prefers dark. */
export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): Theme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/**
 * Inline in <head>: applies the stored or device theme before anything paints, and follows the device while no
 * choice is stored. Kept tiny and dependency-free; it mirrors parsePreference and resolveTheme above.
 */
export const THEME_SCRIPT = `(function(){try{var d=document.documentElement,k=${JSON.stringify(THEME_STORAGE_KEY)},m=window.matchMedia(${JSON.stringify(DARK_QUERY)});var a=function(){var p=localStorage.getItem(k);var t=p==="light"||p==="dark"?p:(m.matches?"dark":"light");d.dataset.theme=t;};a();m.addEventListener("change",a);}catch(e){}})();`;

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** Store a choice and show it at once. "system" forgets the choice and follows the device again. */
export function setThemePreference(preference: ThemePreference) {
  try {
    if (preference === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Private windows may refuse storage; the theme still changes for this page.
  }
  const prefersDark = window.matchMedia(DARK_QUERY).matches;
  document.documentElement.dataset.theme = resolveTheme(preference, prefersDark);
}

/** Calls back whenever the theme on <html> changes, from any toggle or the device. For useSyncExternalStore. */
export function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}
