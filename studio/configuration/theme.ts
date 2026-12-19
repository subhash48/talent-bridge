import { buildLegacyTheme } from "sanity";

/*
 * Hirvello's colours and type in the Studio (frontend/app/globals.css): ink, the approved deep teal, the neutral canvas, and
 * Manrope (self-hosted by @fontsource-variable/manrope, imported in sanity.config.ts).
 *
 * buildLegacyTheme works throughout Studio 7 (package.json pins ^7); Studio 8 removes it in favour of buildTheme from
 * @sanity/ui/theme, so this file changes with that upgrade. docs/marketing-studio.md notes it.
 */
export const hirvelloTheme = buildLegacyTheme({
  "--font-family-base": "'Manrope Variable', Manrope, ui-sans-serif, system-ui, sans-serif",
  "--font-family-monospace": "ui-monospace, SFMono-Regular, Menlo, monospace",
  "--black": "#0b1519",
  "--white": "#f3f7f8",
  "--gray": "#4c626c",
  "--gray-base": "#4c626c",
  "--brand-primary": "#08636c",
  "--component-bg": "#fbfdfd",
  "--component-text-color": "#0b1519",
  "--default-button-color": "#4c626c",
  "--default-button-primary-color": "#08636c",
  "--default-button-success-color": "#1d7a55",
  "--default-button-warning-color": "#8f5800",
  "--default-button-danger-color": "#bf2f2b",
  "--focus-color": "#08636c",
  "--main-navigation-color": "#0b1519",
  "--main-navigation-color--inverted": "#f3f7f8",
  "--state-info-color": "#08636c",
  "--state-success-color": "#1d7a55",
  "--state-warning-color": "#8f5800",
  "--state-danger-color": "#bf2f2b",
});
