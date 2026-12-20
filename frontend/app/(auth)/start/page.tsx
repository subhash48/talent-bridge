import { ArrowUpRight, Store, UserRound, Users, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthShell, authLinkStyles } from "@/components/auth/AuthCard";
import { AccentText } from "@/components/site/AccentText";
import { Concierge } from "@/components/site/Concierge";
import { NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { Eyebrow } from "@/components/site/SectionIntro";
import { buttonStyles } from "@/components/ui/Button";
import { homePath, localPath, loginPath } from "@/lib/auth";
import { DEMO_BOOKING_URL } from "@/lib/booking";
import { getSignedInUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Get started" };

type Way = {
  key: "candidate" | "business" | "recruiter";
  icon: LucideIcon;
  label: string;
  title: string;
  text: string;
  primary: { href: string; label: string };
  secondary: { lead: string; href: string; label: string; external?: boolean };
};

/**
 * The three ways into Hirvello. Candidates and small businesses make their own accounts; recruiting teams are set up
 * by Hirvello after a demo and invited, so their card signs in and books a demo instead (no one makes a recruiter
 * workspace for themselves). Hiring someone personally (a gig) is still there for candidates, from their portal.
 */
function ways(next: string | null): Way[] {
  const withNext = (path: string) => (next ? `${path}?next=${encodeURIComponent(next)}` : path);
  return [
    {
      key: "candidate",
      icon: UserRound,
      label: "I'm looking for a job",
      title: "Candidate",
      text: "Discover opportunities, manage applications, and track interviews in one place.",
      primary: { href: withNext("/signup"), label: "Get started" },
      secondary: { lead: "Already have an account?", href: loginPath({ audience: "candidate", next }), label: "Sign in" },
    },
    {
      key: "business",
      icon: Store,
      label: "I run a small business",
      title: "Small Business",
      text: "Post jobs, manage applicants, and simplify hiring with Bobby, your AI hiring assistant.",
      primary: { href: "/signup/business", label: "Get started" },
      secondary: { lead: "Already have an account?", href: loginPath({ audience: "business" }), label: "Sign in" },
    },
    {
      key: "recruiter",
      icon: Users,
      label: "I'm on a hiring team",
      title: "Recruiter",
      text: "Manage recruitment pipelines, evaluate candidates, and streamline interviews.",
      primary: { href: loginPath({ audience: "recruiter", next }), label: "Sign in" },
      secondary: { lead: "New organization?", href: DEMO_BOOKING_URL, label: "Book a demo", external: true },
    },
  ];
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Get started, and My Hirvello for anyone signed out: three cards of the same size, one per way in, each with the
 * same parts in the same places (icon, who it's for, what it does, the main button at the foot and the second way in
 * under it). Under them, for anyone who isn't sure, Bobby's concierge reads a sentence and opens the right door.
 * Arriving with what you need (?need=), the page says so and points at Simple Hire, which posts that job.
 */
export default async function GetStartedPage({ searchParams }: Props) {
  const user = await getSignedInUser();
  if (user) redirect(homePath(user));
  const params = await searchParams;
  const need = typeof params.need === "string" ? params.need.trim().slice(0, 120) : "";
  const next = localPath(typeof params.next === "string" ? params.next : null);

  return (
    <AuthShell width="full">
      <div className="flex flex-col items-center text-center">
        <Eyebrow className="justify-center">My Hirvello</Eyebrow>
        <h1 className="mt-5 text-[clamp(2.25rem,4.4vw,3.5rem)] leading-[1.04] font-normal tracking-[-0.04em] text-balance text-ink">
          <AccentText text="How will you use Hirvello?" accent="Hirvello?" />
        </h1>
        <p className="mt-4 max-w-[56ch] text-[1rem] leading-relaxed text-charcoal sm:text-[1.0625rem]">
          Choose your way in. We&rsquo;ll take you to the right place.
        </p>
        {need && (
          <p className="sky-card mt-5 max-w-[52ch] rounded-full px-5 py-2.5 text-[0.9062rem] text-charcoal">
            Looking for <span className="font-semibold text-ink">{need}</span>? Simple Hire turns that into a job that&rsquo;s ready to post.
          </p>
        )}

        <ul className="mt-10 grid w-full grid-cols-1 gap-4 md:grid-cols-3 md:gap-5" data-testid="ways-in">
          {ways(next).map(({ key, icon: Icon, label, title, text, primary, secondary }) => (
            <li
              key={key}
              data-way={key}
              className={cn(
                "sky-card flex flex-col items-center rounded-[24px] px-6 pt-8 pb-7 text-center",
                need && key === "business" && "ring-2 ring-brand/40",
              )}
            >
              <span className="flex size-14 items-center justify-center rounded-full bg-accent-soft text-brand-ink ring-1 ring-brand/10">
                <Icon aria-hidden className="size-6" strokeWidth={1.6} />
              </span>
              <p className="mt-5 text-[11px] font-medium tracking-[0.14em] text-brand-ink uppercase">{label}</p>
              <h2 className="mt-2 text-[1.3125rem] leading-tight font-medium tracking-[-0.025em] text-ink">{title}</h2>
              <p className="mt-2 max-w-[30ch] text-[0.9375rem] leading-snug text-charcoal">{text}</p>
              <div className="mt-auto flex w-full flex-col items-center gap-3 pt-7">
                <Link href={primary.href} className={buttonStyles({ size: "lg", className: "h-11 w-full text-[0.9375rem]" })}>
                  {primary.label}
                </Link>
                <p className="min-h-[1.5rem] text-[0.875rem] text-stone">
                  {secondary.lead}{" "}
                  {secondary.external ? (
                    <a href={secondary.href} {...NEW_TAB} className={cn(authLinkStyles, "inline-flex items-center gap-0.5")}>
                      {secondary.label}
                      <ArrowUpRight aria-hidden className="size-3.5" />
                      <span className="sr-only">{NEW_TAB_NOTE}</span>
                    </a>
                  ) : (
                    <Link href={secondary.href} className={authLinkStyles}>
                      {secondary.label}
                    </Link>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ul>

        <p className="mt-6 max-w-[64ch] text-[0.875rem] leading-relaxed text-stone">
          Recruiter workspaces are for verified organizations: Hirvello sets yours up after a demo and invites your team.
        </p>

        <section aria-labelledby="concierge-title" className="mt-14 w-full border-t border-ink/[0.09] pt-12 sm:mt-16 sm:pt-14">
          <Concierge />
        </section>
      </div>
    </AuthShell>
  );
}
