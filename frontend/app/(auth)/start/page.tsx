import { ArrowRight, HandHelping, Store, UserRound, Users, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { AccentText } from "@/components/site/AccentText";
import { Concierge } from "@/components/site/Concierge";
import { Eyebrow } from "@/components/site/SectionIntro";
import { homePath } from "@/lib/auth";
import { getSignedInUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Create account" };

// Who it's for decides which account is made, so Create account asks first. Hiring someone personally (a tutor, a
// designer) uses the same account as looking for a job: it leads to posting a gig. Each is one card on the mist: what
// you're here for, the account that fits, and where it leads.
const ROLES: { href: string; icon: LucideIcon; who: string; title: string; text: string; action: string; simple?: boolean }[] = [
  {
    href: "/signup",
    icon: UserRound,
    who: "I'm looking for a job",
    title: "Candidate",
    text: "Follow your applications, messages and interviews in one portal.",
    action: "Continue as a candidate",
  },
  {
    href: "/signup?next=%2Fcandidate%2Fgigs%2Fnew",
    icon: HandHelping,
    who: "I need someone's help",
    title: "Hire someone personally",
    text: "Find a tutor, a coach or a designer. No company needed.",
    action: "Continue to post a request",
  },
  {
    href: "/signup/employer?mode=simple",
    icon: Store,
    who: "I run a small business",
    title: "Small business",
    text: "Post a job by describing it, see who applied and talk to them.",
    action: "Continue with Simple Hire",
    simple: true,
  },
  {
    href: "/signup/employer?mode=full",
    icon: Users,
    who: "I'm on a hiring team",
    title: "Recruiter or employer",
    text: "A workspace for your pipeline, with every candidate kept informed.",
    action: "Continue as a recruiter",
  },
];

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * The website's Get started: the logo, and four cards of the same size, one per way of using Hirvello. The whole card
 * is the link; the arrow at its foot only shows where it leads. Under them, for anyone who isn't sure, Bobby's concierge
 * reads a sentence and opens the right door. Arriving with what you need (?need=), the page says so and points at
 * Simple Hire, which posts that job.
 */
export default async function GetStartedPage({ searchParams }: Props) {
  const user = await getSignedInUser();
  if (user) redirect(homePath(user));
  const params = await searchParams;
  const need = typeof params.need === "string" ? params.need.trim().slice(0, 120) : "";

  return (
    <div className="sky-backdrop relative flex min-h-dvh flex-col">
      <main className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col items-center justify-center px-5 py-10 text-center sm:px-8 sm:py-14">
        <Link href="/" aria-label="Hirvello home" className="rounded-md">
          <HirvelloLogo size="lg" />
        </Link>
        <Eyebrow className="mt-10 justify-center">Create your account</Eyebrow>
        <h1 className="mt-5 text-[clamp(2.25rem,4.4vw,3.5rem)] leading-[1.04] font-normal tracking-[-0.04em] text-balance text-ink">
          <AccentText text="Get started with Hirvello" accent="with Hirvello" />
        </h1>
        <p className="mt-4 text-[1rem] leading-relaxed text-charcoal sm:text-[1.0625rem]">
          Choose how you&rsquo;ll use it, and we&rsquo;ll set up the right account.
        </p>
        {need && (
          <p className="sky-card mt-5 max-w-[52ch] rounded-full px-5 py-2.5 text-[0.9062rem] text-charcoal">
            Looking for <span className="font-semibold text-ink">{need}</span>? Simple Hire turns that into a job that&rsquo;s ready to post.
          </p>
        )}

        <ul className="mt-10 grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ROLES.map(({ href, icon: Icon, who, title, text, action, simple }) => (
            <li key={href} className="flex">
              <Link
                href={href}
                className={cn(
                  "group sky-card flex w-full flex-col items-center rounded-[24px] px-5 pt-7 pb-6 text-center transition-[transform,background-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:bg-surface-raised hover:shadow-raised sm:min-h-[16.25rem]",
                  need && simple && "ring-2 ring-brand/40",
                )}
              >
                <span className="flex size-14 items-center justify-center rounded-full bg-accent-soft text-brand-ink ring-1 ring-brand/10">
                  <Icon aria-hidden className="size-6" strokeWidth={1.6} />
                </span>
                <span className="mt-5 text-[11px] font-medium tracking-[0.14em] text-brand-ink uppercase">{who}</span>
                <span className="mt-2 text-[1.3125rem] leading-tight font-medium tracking-[-0.025em] text-ink">{title}</span>
                <span className="mt-2 max-w-[26ch] text-[0.9062rem] leading-snug text-charcoal">{text}</span>
                <span className="mt-auto flex pt-6">
                  <span className="flex size-10 items-center justify-center rounded-full bg-brand text-on-brand shadow-raised transition-transform duration-200 group-hover:translate-x-0.5">
                    <ArrowRight aria-hidden className="size-4.5" />
                    <span className="sr-only">{action}</span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>

        <p className="sky-card mt-8 rounded-full px-5 py-2.5 text-[0.9375rem] text-charcoal">
          Already have an account?{" "}
          <Link href="/signin" className="font-medium text-brand-ink underline underline-offset-4 transition-colors hover:text-ink">
            Sign in
          </Link>
        </p>

        <section aria-labelledby="concierge-title" className="mt-14 w-full border-t border-ink/[0.09] pt-12 sm:mt-16 sm:pt-14">
          <Concierge />
        </section>
      </main>
    </div>
  );
}
