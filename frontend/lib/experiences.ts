/*
 * Hirvello's two experiences, as the website names them. Personal is for someone looking for work: the job board,
 * Career Copilot and the candidate portal. Business HQ is for anyone hiring: Simple Hire for small businesses and the
 * workspace for recruiting teams. The home page shows one at a time (/ and /business), with Bobby's sample
 * conversation for it.
 *
 * Bobby's lines are a sample, labelled as one on the page: they show how he talks and what Hirvello does (roles
 * from employer career sites, what a résumé says against a job, drafts a person approves), never a real search.
 */

export type ExperienceId = "personal" | "business";

export type BobbyExchange = {
  /** The suggestion a visitor can press. */
  question: string;
  /** What Bobby says back. */
  answer: string;
};

export type Experience = {
  id: ExperienceId;
  /** The name in the switch. */
  label: string;
  path: "/" | "/business";
  /** Bobby's hello, the headline's two lines (the second in blue) and the line under them. */
  hello: string;
  headline: [string, string];
  lede: string;
  /** Under the buttons, in small print. */
  disclosure: string;
  /** Bobby's first line, before anyone asks anything. */
  opening: string;
  exchanges: readonly BobbyExchange[];
  meta: { title: string; description: string };
};

export const EXPERIENCES: Record<ExperienceId, Experience> = {
  personal: {
    id: "personal",
    label: "Personal",
    path: "/",
    hello: "Hi, I’m Bobby.",
    headline: ["Job hunting?", "I’m on it."],
    lede: "I gather roles from employer career sites and show what your résumé says against each one. You pick the ones worth applying to.",
    disclosure: "Free while Hirvello is in beta. Bobby never applies without you.",
    opening: "Good morning. I found a paid Electrical Apprentice opening on a Fort Worth contractor’s careers page.",
    exchanges: [
      {
        question: "What did you find?",
        answer: "An Electrical Apprentice role, posted yesterday on the contractor’s own careers page. Your résumé already shows the OSHA 10 training they ask for. Want to see the rest?",
      },
      {
        question: "Firefighter jobs?",
        answer: "Three fire departments within 25 miles are hiring. The closest one closes Friday. I’ll lay out what each asks for next to what your résumé says.",
      },
      {
        question: "Accounting jobs?",
        answer: "Five staff accountant roles went up this week. Two ask for month-end close experience, which your résumé covers. I’ve saved them for you to look at.",
      },
    ],
    meta: {
      title: "Hirvello Personal: job hunting, with Bobby on it",
      description:
        "Bobby gathers roles from employer career sites and shows what your résumé says against each one. Follow every application in one place.",
    },
  },
  business: {
    id: "business",
    label: "Business HQ",
    path: "/business",
    hello: "Hi, I’m Bobby.",
    headline: ["Busy day?", "I’ve got you."],
    lede: "Tell me who you need in a sentence. I draft the job, show who applied with evidence in their own words, and keep every applicant informed.",
    disclosure: "You approve every post and every message before it goes out.",
    opening: "Morning. Six people applied for the weekend cashier job overnight. Three say they’re free on Saturdays.",
    exchanges: [
      {
        question: "Who applied?",
        answer: "Maria, John and Amina are free on weekends and mention customer service in their own words. Want me to draft a note asking about Tuesday afternoon?",
      },
      {
        question: "Post a job",
        answer: "Tell me in a sentence, like “cashier, $16 an hour, weekends”. I’ll draft the post, and you check it before it goes live.",
      },
      {
        question: "Anyone waiting on us?",
        answer: "Two applicants haven’t heard from you in five days. I’ve drafted a short update for each. Nothing is sent until you approve it.",
      },
    ],
    meta: {
      title: "Hirvello Business HQ: hiring, with Bobby on it",
      description:
        "Post a job in a sentence, see who applied with evidence in their own words, and keep every applicant informed. You approve everything Bobby drafts.",
    },
  },
};

export const EXPERIENCE_LIST: readonly Experience[] = [EXPERIENCES.personal, EXPERIENCES.business];

/** The experience a path belongs to: /business is Business HQ, everything else Personal. */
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
