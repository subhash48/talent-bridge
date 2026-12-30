import { buildLegacyTheme } from "sanity";

/*
 * Hirvello's colours and type in the Studio (frontend/app/globals.css): ink, the approved deep blue, the neutral canvas, and
 * Manrope (self-hosted by @fontsource-variable/manrope, imported in sanity.config.ts).
 *
 * buildLegacyTheme works throughout Studio 7 (package.json pins ^7); Studio 8 removes it in favour of buildTheme from
 * @sanity/ui/theme, so this file changes with that upgrade. docs/marketing-studio.md notes it.
 */
export const hirvelloTheme = buildLegacyTheme({
  "--font-family-base": "'Manrope Variable', Manrope, ui-sans-serif, system-ui, sans-serif",
  "--font-family-monospace": "ui-monospace, SFMono-Regular, Menlo, monospace",
  "--black": "#0b2141",
  "--white": "#f3f9ff",
  "--gray": "#45596f",
  "--gray-base": "#45596f",
  "--brand-primary": "#0f4ba3",
  "--component-bg": "#fbfdff",
  "--component-text-color": "#0b2141",
  "--default-button-color": "#45596f",
  "--default-button-primary-color": "#0f4ba3",
  "--default-button-success-color": "#1d7a55",
  "--default-button-warning-color": "#8f5800",
  "--default-button-danger-color": "#bf2f2b",
  "--focus-color": "#0f4ba3",
  "--main-navigation-color": "#0b2141",
  "--main-navigation-color--inverted": "#f3f9ff",
  "--state-info-color": "#0f4ba3",
  "--state-success-color": "#1d7a55",
  "--state-warning-color": "#8f5800",
  "--state-danger-color": "#bf2f2b",
});
