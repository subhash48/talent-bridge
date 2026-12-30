/*
 * Hirvello's type, as in the approved skyline hero (2026-12-30): DM Sans for everything (headlines at a regular
 * weight, body text, labels and the product's screens), and Playfair Display Italic for a headline's accent words,
 * such as "real ones." in the hero.
 *
 * DM Sans is loaded variable in weight, at its default optical size: the open, evenly spaced text cut the approved
 * hero uses at every size, headline included (its display cut would set the headline narrower and tighter).
 * Playfair Display is loaded in italic only, the one style used.
 */
import { DM_Sans, Playfair_Display } from "next/font/google";

export const sans = DM_Sans({ subsets: ["latin"], variable: "--font-hirvello", display: "swap" });
export const serif = Playfair_Display({ subsets: ["latin"], style: "italic", variable: "--font-playfair", display: "swap" });
