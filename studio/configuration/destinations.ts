/*
 * Where a button or a menu link may lead: the website's own pages, by their fixed address, plus the landing pages and
 * articles editors publish. Nothing else: no address can be typed, so a button can't point at another site or at a
 * part of the product a page has no business linking to. frontend/lib/cms/destinations.ts resolves the same list, and
 * its tests check the two agree. No imports, so both sides' tests can read it.
 */

export const APPROVED_DESTINATIONS = [
  { value: "/", title: "Home page" },
  { value: "/#how-it-works", title: "How it works (on the home page)" },
  { value: "/business", title: "Business HQ" },
  { value: "/product", title: "Product" },
  { value: "/pricing", title: "Pricing" },
  { value: "/for-recruiters", title: "For recruiters" },
  { value: "/for-candidates", title: "For candidates" },
  { value: "/for-small-businesses", title: "For small businesses" },
  { value: "/jobs", title: "Job board" },
  { value: "/gigs", title: "Gig board" },
  { value: "/blog", title: "Blog" },
  { value: "/about", title: "About" },
  { value: "/about/careers", title: "Careers at Hirvello" },
  { value: "/contact", title: "Contact" },
  { value: "/privacy", title: "Privacy" },
  { value: "/terms", title: "Terms" },
  { value: "/start", title: "Get started (the three ways in)" },
  { value: "/login", title: "Sign in" },
  { value: "/signup", title: "Create a candidate account" },
  { value: "/signup/business", title: "Start Simple Hire" },
  { value: "demo", title: "Book a demo (the team's calendar, in a new tab)" },
] as const;

export type Destination = (typeof APPROVED_DESTINATIONS)[number]["value"];

export const isApprovedDestination = (value: unknown): value is Destination =>
  typeof value === "string" && APPROVED_DESTINATIONS.some((destination) => destination.value === value);
