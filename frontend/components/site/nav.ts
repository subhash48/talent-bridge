import { Store, UserRound, Users, type LucideIcon } from "lucide-react";

import { loginPath, type Audience } from "@/lib/auth";
import { DEMO_BOOKING_URL } from "@/lib/booking";

/*
 * The public website's places. The header: Product, How it works, Recruiters, Small Business, Candidates, Pricing,
 * then My Hirvello, the one way into an account. The phone menu adds the job and gig boards; the footer spells everything
 * out (product and pricing, hiring and Book a demo, candidates, the company, the policies, and where to follow
 * Hirvello). Careers here is working at Hirvello (/about/careers): the job
 * board, the open roles of every company hiring with Hirvello, is /jobs (the old /careers paths redirect there).
 */

export const HOME_LINK = { href: "/", label: "Home" } as const;
/** The public job board: open roles from recruiters and small businesses, no account needed to look. */
export const JOBS_LINK = { href: "/jobs", label: "Find Jobs" } as const;
export const PRODUCT_LINK = { href: "/product", label: "Product" } as const;
export const HOW_IT_WORKS_LINK = { href: "/#how-it-works", label: "How it works" } as const;
export const PRICING_LINK = { href: "/pricing", label: "Pricing" } as const;
/** The gig board: short paid jobs posted by people and small businesses. */
export const GIGS_LINK = { href: "/gigs", label: "Find gigs" } as const;

/** The three audience pages, by the names the approved header gives them. */
export const RECRUITERS_LINK = { href: "/for-recruiters", label: "Recruiters" } as const;
export const SMALL_BUSINESS_LINK = { href: "/for-small-businesses", label: "Small Business" } as const;
export const CANDIDATES_LINK = { href: "/for-candidates", label: "Candidates" } as const;
/**
 * The header's places. Signed out, the three audience links open their pages. Signed in, each is that side's door:
 * its sign-in page, which opens the account's own side straight away and, on the others, asks them to sign in with
 * the account for it (a candidate following Recruiters isn't shown the recruiters' sales page as if signed out).
 */
export function headerPlaces(signedIn: boolean) {
  const door = (link: { href: string; label: string }, audience: Audience) =>
    signedIn ? { href: loginPath({ audience }), label: link.label } : link;
  return [
    PRODUCT_LINK,
    HOW_IT_WORKS_LINK,
    door(RECRUITERS_LINK, "recruiter"),
    door(SMALL_BUSINESS_LINK, "business"),
    door(CANDIDATES_LINK, "candidate"),
    PRICING_LINK,
  ];
}

/**
 * The header's places from the Studio's Navigation (already resolved), with the same rule: signed in, the three
 * audience pages lead to their side's sign-in.
 */
export function withDoors(links: readonly { href: string; label: string; external?: boolean }[], signedIn: boolean) {
  const doors: Record<string, Audience> = { [RECRUITERS_LINK.href]: "recruiter", [SMALL_BUSINESS_LINK.href]: "business", [CANDIDATES_LINK.href]: "candidate" };
  return links.map((link) => (signedIn && doors[link.href] ? { ...link, href: loginPath({ audience: doors[link.href] }) } : link));
}

/**
 * Business HQ (/business): the overview page for anyone hiring. It's no longer in the header or footer, but the page,
 * its CMS content and the links to it from other pages stay.
 */
export const BUSINESS_HQ_LINK = { href: "/business", label: "Business HQ" } as const;

/** The solutions: who Hirvello is for, each with its page and a line on what it does for them (the footer's For you). */
export const SOLUTIONS: { href: string; label: string; short: string; text: string; icon: LucideIcon }[] = [
  { href: "/for-recruiters", label: "For Recruiters", short: "Recruiters", text: "Manage hiring and candidate communication.", icon: Users },
  {
    href: "/for-candidates",
    label: "For Candidates",
    short: "Candidates",
    text: "Track applications and prepare for interviews.",
    icon: UserRound,
  },
  {
    href: "/for-small-businesses",
    label: "For Small Businesses",
    short: "Small business",
    text: "Hire easily with an AI assistant.",
    icon: Store,
  },
];

export const COMPANY_LINKS = [
  { href: "/about", label: "About" },
  { href: "/about/careers", label: "Careers" },
  { href: "/contact", label: "Contact" },
] as const;

export const POLICY_LINKS = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
] as const;

/**
 * The ways into an account from the website. /start shows the three ways in (candidate, small business, recruiting
 * team), each with its own sign-in and how to get started; /login is the one sign-in page, for anyone.
 */
export const LOGIN_LINK = { href: "/login", label: "Sign in" } as const;
/** The hero's and the closing panels' main button. */
export const GET_STARTED_LINK = { href: "/start", label: "Get started" } as const;

/**
 * The header's My Hirvello: signed out, the three ways in (/start); signed in, /account, which opens their portal or
 * workspace (or lets someone with more than one choose). Whether they're signed in only picks the link: /account asks
 * the API what the account may open.
 */
export function myHirvelloLink(signedIn: boolean) {
  return { href: signedIn ? "/account" : "/start", label: "My Hirvello" } as const;
}

/**
 * Book a demo: the Google Calendar booking page (lib/booking.ts), in a new tab (NEW_TAB). /book-a-demo redirects there
 * too (next.config.ts), for older links.
 */
export const DEMO_LINK = { href: DEMO_BOOKING_URL, label: "Book a demo" } as const;

/** An outside page in a new tab, without handing it this window (window.opener) or the page's address. */
export const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;
/** Said to screen readers after a link that opens in a new tab. */
export const NEW_TAB_NOTE = " (opens in a new tab)";
