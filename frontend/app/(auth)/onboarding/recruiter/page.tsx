import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AUDIENCE_EYEBROW, AuthCard, authLinkStyles } from "@/components/auth/AuthCard";
import { SUPPORT_EMAIL } from "@/components/site/contact";
import { NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { loginPath, places } from "@/lib/auth";
import { DEMO_BOOKING_URL } from "@/lib/booking";
import { getSignedInUser } from "@/lib/session";

export const metadata: Metadata = { title: "Get your team onboarded" };

const STEPS = [
  "Book a demo with the Hirvello team.",
  "We verify your organization.",
  "We set up your workspace and invite your team.",
  "Everyone signs in with the email they were invited with.",
];

/**
 * Where the recruiter sign-in sends someone with no recruiter workspace: signed in with an account no organization
 * has invited, or not signed in at all. Nothing is made and nothing is granted; it explains that recruiter workspaces
 * are for verified organizations and offers the demo. Someone whose workspace is open goes straight in; one waiting
 * for approval or closed goes to /account, which says so.
 */
export default async function RecruiterOnboardingPage() {
  const user = await getSignedInUser();
  if (user) {
    if (places(user).some((place) => place.key === "recruiter")) redirect("/recruiter");
    if (user.workspace && user.workspace.status !== "active") redirect("/account");
  }

  return (
    <AuthCard
      eyebrow={AUDIENCE_EYEBROW.recruiter}
      title="Let's get your team onboarded."
      description="Recruiter workspaces are available to verified organizations. Schedule a personalized demo with our team to get started."
      footer={
        <>
          <p>
            Already invited?{" "}
            <Link href={loginPath({ audience: "recruiter" })} className={authLinkStyles}>
              Sign in
            </Link>
          </p>
          <p>
            Questions? Contact{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className={authLinkStyles}>
              {SUPPORT_EMAIL}
            </a>
          </p>
        </>
      }
    >
      <div className="flex flex-col gap-6" data-testid="recruiter-onboarding">
        <a href={DEMO_BOOKING_URL} {...NEW_TAB} className={buttonStyles({ size: "lg", className: "h-11 w-full text-[0.9375rem]" })}>
          Book a demo
          <ArrowUpRight aria-hidden className="size-4" />
          <span className="sr-only">{NEW_TAB_NOTE}</span>
        </a>
        <div>
          <p className="text-sm font-medium text-ink">How teams get started</p>
          <ol className="mt-3 flex flex-col gap-2.5">
            {STEPS.map((step, index) => (
              <li key={step} className="flex items-start gap-3 text-sm leading-snug text-charcoal">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-brand-ink">
                  {index + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="text-[13px] leading-relaxed text-stone">
          Hiring for a small business instead?{" "}
          <Link href="/signup/business" className={authLinkStyles}>
            Start with Simple Hire
          </Link>
          , no demo needed.
        </p>
      </div>
    </AuthCard>
  );
}
