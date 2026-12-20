import { Check } from "lucide-react";

import { Bobby } from "@/components/bobby/Bobby";
import { cn } from "@/lib/utils";

import styles from "./hero-orbit.module.css";

/**
 * The hero's picture, drawn in code: Bobby (the glossy teal orb) at the centre of two tilted orbits, with the three
 * things he works with floating around him: a candidate's profile, an interview day on the calendar, and a done
 * tick. Everything is placed in percentages of one box (863 by 488, the approved layout's proportions) and sized in
 * container units, so the whole picture scales as one. The cards drift a few pixels, out of step; reduced motion
 * keeps them still. Decorative: the headline beside it says what it means.
 */
export function HeroOrbit({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn(styles.stage, className)}>
      <svg className={styles.orbits} viewBox="0 0 863 488" fill="none" preserveAspectRatio="none">
        <ellipse cx="432" cy="238" rx="430" ry="122" transform="rotate(-13.4 432 238)" className={styles.orbitFront} />
        <ellipse cx="458" cy="243" rx="384" ry="116" transform="rotate(34 458 243)" className={styles.orbitBack} />
        <circle cx="553" cy="61" r="4.5" className={styles.dot} />
        <circle cx="83" cy="235" r="4.5" className={styles.dot} />
        <circle cx="731" cy="383" r="4.5" className={styles.dot} />
      </svg>

      {/* A candidate's profile: a person and two lines of what they've done. */}
      <div className={cn(styles.card, styles.profile)}>
        <svg viewBox="0 0 160 132" className="size-full">
          <circle cx="40" cy="44" r="10" className={styles.person} />
          <path d="M23 70c2-10 9-15 17-15s15 5 17 15z" className={styles.person} />
          <rect x="68" y="58" width="64" height="9" rx="4.5" className={styles.lineStrong} />
          <rect x="44" y="78" width="88" height="9" rx="4.5" className={styles.lineSoft} />
          <rect x="44" y="96" width="56" height="9" rx="4.5" className={styles.lineSoft} />
        </svg>
      </div>

      {/* The interview day. */}
      <div className={cn(styles.card, styles.calendar)}>
        <span className={styles.calendarHead}>Mon</span>
        <span className={styles.calendarDay}>17</span>
      </div>

      {/* Done. */}
      <div className={styles.check}>
        <Check strokeWidth={2.6} className="size-[46%]" />
      </div>

      <div className={styles.bobby}>
        <Bobby size="min(32cqw, 15.5rem)" grounded interactive preload />
      </div>
    </div>
  );
}
