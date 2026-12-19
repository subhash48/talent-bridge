/*
 * Hirvello's two home pages, as the website names them. The home page (/) is for everyone: the hiring agent that
 * finds the real ones, with a walkthrough of what candidates see. Business HQ (/business) is the same page for anyone
 * hiring, from a café to a recruiting team: its hero, walkthrough and Bobby's first sample speak to employers.
 *
 * Only the words differ; the sections, their order and the design are the same (components/site/home). The Marketing
 * Studio's Home page document can reword the home page (/); Business HQ's words stay here.
 */

export type ExperienceId = "personal" | "business";

export type HeroCopy = {
  /** The pill above the headline, after "New". */
  badge: string;
  /** The whole headline, with a line break before the part in teal. */
  title: string;
  /** The part of the title shown in teal. */
  accent: string;
  lede: string;
};

export type Experience = {
  id: ExperienceId;
  /** How the site names it (the header's Employers menu, the footer). */
  label: string;
  path: "/" | "/business";
  hero: HeroCopy;
  /** Which of Bobby's sample conversations (lib/bobby-scenarios.ts) Meet Bobby opens on. */
  bobbyScenario: "create-job" | "review-candidates" | "explore-jobs";
  meta: { title: string; description: string };
};

export const EXPERIENCES: Record<ExperienceId, Experience> = {
  personal: {
    id: "personal",
    label: "Home",
    path: "/",
    hero: {
      badge: "Meet Hirvello AI",
      title: "The hiring agent that finds the\nreal ones.",
      accent: "real ones.",
      lede: "AI that screens, shortlists, and helps you hire the right talent, faster.",
    },
    bobbyScenario: "create-job",
    meta: {
      title: "Hirvello: the hiring agent that finds the real ones",
      description:
        "AI that screens, shortlists and helps you hire the right talent, faster. Candidates see the evidence behind every match and what happens next.",
    },
  },
  business: {
    id: "business",
    label: "Business HQ",
    path: "/business",
    hero: {
      badge: "Hirvello Business HQ",
      title: "Busy day?\nBobby’s got you.",
      accent: "Bobby’s got you.",
      lede: "Tell Bobby who you need in a sentence. He drafts the job, shows who applied with evidence in their own words, and keeps every applicant informed.",
    },
    bobbyScenario: "review-candidates",
    meta: {
      title: "Hirvello Business HQ: hiring, with Bobby on it",
      description:
        "Post a job in a sentence, see who applied with evidence in their own words, and keep every applicant informed. You approve everything Bobby drafts.",
    },
  },
};

export const EXPERIENCE_LIST: readonly Experience[] = [EXPERIENCES.personal, EXPERIENCES.business];

/** The experience a path belongs to: /business is Business HQ, everything else the home page. */
export function experienceForPath(pathname: string): ExperienceId {
  return pathname === "/business" || pathname.startsWith("/business/") ? "business" : "personal";
}

/**
 * How long Bobby takes to "type" a line, in milliseconds per character, so a short line and a long one both land in
 * about a second and a half. Reduced motion skips typing entirely (the caller shows the whole line).
 */
export function typingDelay(text: string) {
  return Math.max(12, Math.min(28, Math.round(1500 / Math.max(1, text.length))));
}
