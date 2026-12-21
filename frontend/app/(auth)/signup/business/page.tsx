import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AUDIENCE_EYEBROW, AuthCard, authLinkStyles } from "@/components/auth/AuthCard";
import { BusinessSignupForm } from "@/components/auth/BusinessSignupForm";
import { homePath, loginPath } from "@/lib/auth";
import { getSignedInUser } from "@/lib/session";

export const metadata: Metadata = { title: "Start hiring with Simple Hire" };

// Small businesses make their own account: a sign-in, then the business's details, then Simple Hire. No demo needed.
// Candidates make theirs at /signup; recruiting teams are invited by Hirvello.
export default async function BusinessSignupPage() {
  const user = await getSignedInUser();
  if (user) redirect(homePath(user));

  return (
    <AuthCard
      eyebrow={AUDIENCE_EYEBROW.business}
      title="Start hiring with Simple Hire"
      description="Post jobs, manage applicants, and hire with Bobby, your AI hiring assistant."
      footer={
        <>
          <p>
            Already have an account?{" "}
            <Link href={loginPath({ audience: "business" })} className={authLinkStyles}>
              Sign in
            </Link>
          </p>
          <p>
            On a recruiting team?{" "}
            <Link href="/onboarding/recruiter" className={authLinkStyles}>
              See how teams get started
            </Link>
          </p>
        </>
      }
    >
      <BusinessSignupForm />
    </AuthCard>
  );
}
