import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AUDIENCE_EYEBROW, authLinkStyles } from "@/components/auth/AuthCard";
import { LoginCard } from "@/components/auth/LoginCard";
import { LoginForm } from "@/components/auth/LoginForm";
import { NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { audienceLanding, landingPath, localPath, parseAudience, places, type Audience } from "@/lib/auth";
import { DEMO_BOOKING_URL } from "@/lib/booking";
import { getSignedInUser } from "@/lib/session";
import { USE_MOCK_API } from "@/services/api";

export const metadata: Metadata = { title: "Sign in" };

type LoginPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// What the page says for whoever it's for. The account decides what opens; these are only words.
const DESCRIPTION: Record<Audience | "anyone", string> = {
  candidate: "Sign in to follow your applications, messages and interviews.",
  business: "Sign in to Simple Hire to manage your jobs and applicants.",
  recruiter: "Sign in to your team's recruiter workspace.",
  anyone: "Sign in to your Hirvello account.",
};

// The account a sign-in page asks for, when someone arrives signed in with another kind.
const ACCOUNT_FOR: Record<Audience, string> = {
  candidate: "candidate account",
  business: "small business account",
  recruiter: "recruiter account",
};

/**
 * Above the form when someone signed in with one kind of account opens another side's sign-in page (a candidate
 * following the header's Recruiters link): who they're signed in as, what this page needs, and the way back.
 */
function SignedInElsewhere({ email, audience, home }: { email: string; audience: Audience; home: { href: string; label: string } }) {
  return (
    <div
      role="status"
      data-testid="signed-in-elsewhere"
      className="mb-6 rounded-[14px] border border-border bg-muted px-4 py-3 text-[0.875rem] leading-relaxed text-charcoal"
    >
      You&apos;re signed in as <span className="font-medium break-all text-ink">{email}</span>. To continue here, sign in with your{" "}
      {ACCOUNT_FOR[audience]}, or{" "}
      <Link href={home.href} className={authLinkStyles}>
        go back to {home.label}
      </Link>
      .
    </div>
  );
}

/** "Lead? Link" on one line of the card's footer. */
function FooterLine({ lead, href, link, external }: { lead: string; href: string; link: string; external?: boolean }) {
  return (
    <p>
      {lead}{" "}
      {external ? (
        <a href={href} {...NEW_TAB} className={`${authLinkStyles} inline-flex items-center gap-0.5`}>
          {link}
          <ArrowUpRight aria-hidden className="size-3.5" />
          <span className="sr-only">{NEW_TAB_NOTE}</span>
        </a>
      ) : (
        <Link href={href} className={authLinkStyles}>
          {link}
        </Link>
      )}
    </p>
  );
}

/**
 * The one sign-in page, for everyone: Google, or email and password, with the page they came for (?as=) and where
 * they were going (?next=) kept through it. Signed-in people go straight to their place, so nobody picks a role each
 * time; on another side's page (?as=) only if their account opens that side too, otherwise the page asks for the
 * right account. Recruiters have no "create an account": their workspaces come from Hirvello, after a demo.
 */
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const next = localPath(typeof params.next === "string" ? params.next : null);
  const reason = typeof params.reason === "string" ? params.reason : null;
  const audience = parseAudience(params.as);
  // Mock mode previews the workspace with fake data and no sign-in.
  if (USE_MOCK_API) redirect("/recruiter");
  // Already signed in with a working account: straight to their place, unless this page is for a side their account
  // doesn't open (a candidate on the recruiter sign-in), where they're asked to sign in with the right account.
  const user = await getSignedInUser();
  const own = user ? places(user) : [];
  if (user && (!audience || own.length === 0)) redirect(landingPath(user, next));
  const landing = user && audience ? audienceLanding(user, audience, next) : null;
  if (landing) redirect(landing);
  const withNext = (path: string) => (next ? `${path}?next=${encodeURIComponent(next)}` : path);

  const footer =
    audience === "recruiter" ? (
      <>
        <FooterLine lead="New organization?" href={DEMO_BOOKING_URL} link="Book a demo" external />
        <p className="text-[13px] text-faint">Recruiter accounts are by invitation, once Hirvello has verified your organization.</p>
      </>
    ) : audience === "business" ? (
      <FooterLine lead="New to Hirvello?" href="/signup/business" link="Create an account" />
    ) : audience === "candidate" ? (
      <FooterLine lead="New to Hirvello?" href={withNext("/signup")} link="Create an account" />
    ) : (
      <FooterLine lead="New to Hirvello?" href={withNext("/start")} link="Create an account" />
    );

  return (
    <LoginCard
      eyebrow={audience ? AUDIENCE_EYEBROW[audience] : undefined}
      title="Welcome back"
      description={DESCRIPTION[audience ?? "anyone"]}
      footer={footer}
    >
      {user && audience && (
        <SignedInElsewhere
          email={user.email}
          audience={audience}
          home={own.length === 1 ? { href: own[0].href, label: `your ${own[0].label}` } : { href: "/account", label: "My Hirvello" }}
        />
      )}
      <LoginForm next={next} reason={reason} audience={audience} emailLink={audience !== "candidate"} />
    </LoginCard>
  );
}
