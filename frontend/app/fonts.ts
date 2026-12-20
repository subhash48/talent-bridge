/*
 * Hirvello's typeface is Inter, as in the December 2026 approved designs: regular-weight headlines with tight
 * tracking, and the same family for body text, labels and the product's screens.
 *
 * Inter is variable in weight and in optical size (opsz 14 to 32). With the opsz axis loaded, the browser picks the
 * optical size from the font size by itself (font-optical-sizing: auto), so a 64px headline gets Inter's display
 * cut, tighter and finer, while 14px text keeps the sturdier text cut. One file, every size.
 */
import { Inter } from "next/font/google";

export const sans = Inter({ subsets: ["latin"], axes: ["opsz"], variable: "--font-hirvello", display: "swap" });
