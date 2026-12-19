import { buildLegacyTheme } from "sanity";

/*
 * Hirvello's colours and type in the Studio (frontend/app/globals.css): navy ink, the brand blue, the mist canvas, and
 * Manrope (self-hosted by @fontsource-variable/manrope, imported in sanity.config.ts).
 *
 * buildLegacyTheme works throughout Studio 7 (package.json pins ^7); Studio 8 removes it in favour of buildTheme from
 * @sanity/ui/theme, so this file changes with that upgrade. docs/marketing-studio.md notes it.
 */
export const hirvelloTheme = buildLegacyTheme({
  "--font-family-base": "'Manrope Variable', Manrope, ui-sans-serif, system-ui, sans-serif",
  "--font-family-monospace": "ui-monospace, SFMono-Regular, Menlo, monospace",
  "--black": "#10213d",
  "--white": "#f4f8fc",
  "--gray": "#5b6b82",
  "--gray-base": "#5b6b82",
  "--brand-primary": "#3266ff",
  "--component-bg": "#f9fbfe",
  "--component-text-color": "#10213d",
  "--default-button-color": "#5b6b82",
  "--default-button-primary-color": "#3266ff",
  "--default-button-success-color": "#1f8a5b",
  "--default-button-warning-color": "#b7791f",
  "--default-button-danger-color": "#d14343",
  "--focus-color": "#3266ff",
  "--main-navigation-color": "#10213d",
  "--main-navigation-color--inverted": "#f4f8fc",
  "--state-info-color": "#3266ff",
  "--state-success-color": "#1f8a5b",
  "--state-warning-color": "#b7791f",
  "--state-danger-color": "#d14343",
});
