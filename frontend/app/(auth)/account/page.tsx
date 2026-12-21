import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AuthCard, authLinkStyles } from "@/components/auth/AuthCard";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { SUPPORT_EMAIL } from "@/components/site/contact";
import { buttonStyles } from "@/components/ui/Button";
import { candidateCompletePath, places } from "@/lib/auth";
import { getServerAccessToken } from "@/lib/supabase-server";
import { ApiError, USE_MOCK_API } from "@/services/api";
import { getCurrentUser } from "@/services/me";
import type { CurrentUser, WorkspaceStatus } from "@/types/workspace";

export const metadata: Metadata = { title: "My Hirvello" };

function Support() {
  return (
    <p>
      Need help? Contact{" "}
      <a href={`mailto:${SUPPORT_EMAIL}`} className={authLinkStyles}>
        {SUPPORT_EMAIL}
      </a>
    </p>
  );
}

/** A page that says why there's nothing to open, with support and a way to sign out. */
function Status({ title, description, children, testId }: { title: string; description: ReactNode; children?: ReactNode; testId: string }) {
  return (
    <AuthCard title={title} description={description} footer={<Support />}>
      <div className="flex flex-col gap-3" data-testid={testId}>
        {children}
        <SignOutButton />
      </div>
    </AuthCard>
  );
}

const CLOSED: Record<Exclude<WorkspaceStatus, "active">, { title: string; text: (org: string) => string }> = {
  pending: {
    title: "Your organization is waiting for approval",
    text: (org) =>
      `Hirvello is verifying ${org}. We'll let you know as soon as your workspace is ready; there's nothing you need to do in the meantime.`,
  },
  suspended: {
    title: "This workspace is suspended",
    text: (org) => `Access to ${org}'s workspace has been paused. Contact Hirvello support to find out more.`,
  },
  rejected: {
    title: "This organization wasn't approved",
    text: (org) => `${org} wasn't approved for a Hirvello workspace. If you think this is a mistake, contact Hirvello support.`,
  },
};

/** Where someone signed in lands when they have more than one place, or none they may open. */
async function signedInUser(): Promise<CurrentUser | { problem: string }> {
  try {
    return await getCurrentUser();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/login?reason=expired&next=%2Faccount");
    if (error.status === 403) return { problem: error.code };
    throw error;
  }
}

/**
 * My Hirvello, signed in. The API says what the account may open (GET /me), and this sends them there: their one
 * place at once, a choice for someone with more than one (a Hirvello admin who's also on a team), and for everyone
 * else the reason there's nothing to open: a workspace waiting for approval, suspended or rejected, a disabled
 * account, or a sign-in no account uses yet. Nothing here is decided by the browser.
 */
export default async function AccountPage() {
  if (USE_MOCK_API) redirect("/recruiter");
  if (!(await getServerAccessToken())) redirect("/login?next=%2Faccount");
  const user = await signedInUser();

  if ("problem" in user) {
    if (user.problem === "account_disabled") {
      return (
        <Status
          testId="account-disabled"
          title="Your account has been disabled"
          description="You can't open Hirvello with this account right now. If you think this is a mistake, contact Hirvello support."
        />
      );
    }
    if (user.problem === "account_not_linked") {
      return (
        <AuthCard title="Finish setting up" description="You're signed in, but no Hirvello account uses this sign-in yet." footer={<Support />}>
          <div className="flex flex-col gap-3" data-testid="account-not-linked">
            <Link href={candidateCompletePath(null)} className={buttonStyles({ size: "lg", className: "w-full" })}>
              Create a candidate account
            </Link>
            <Link href="/onboarding/workspace" className={buttonStyles({ variant: "secondary", size: "lg", className: "w-full" })}>
              Set up your small business
            </Link>
            <Link href="/onboarding/recruiter" className={buttonStyles({ variant: "secondary", size: "lg", className: "w-full" })}>
              I&apos;m on a recruiting team
            </Link>
            <SignOutButton label="Use a different account" />
          </div>
        </AuthCard>
      );
    }
    redirect(`/login?reason=${encodeURIComponent(user.problem)}`);
  }

  const list = places(user);
  const workspace = user.workspace;
  if (workspace && workspace.status !== "active") {
    const closed = CLOSED[workspace.status];
    return (
      <Status testId={`workspace-${workspace.status}`} title={closed.title} description={closed.text(workspace.name)}>
        {list.map((place) => (
          <Link key={place.key} href={place.href} className={buttonStyles({ size: "lg", className: "w-full" })}>
            Open {place.label}
          </Link>
        ))}
      </Status>
    );
  }
  if (list.length === 1) redirect(list[0].href);
  if (list.length === 0) redirect("/onboarding/recruiter");

  return (
    <AuthCard title="Where to?" description={`Signed in as ${user.email}.`} footer={<Support />}>
      <ul className="flex flex-col gap-3" data-testid="account-chooser">
        {list.map((place) => (
          <li key={place.key}>
            <Link
              href={place.href}
              className="group flex items-center gap-4 rounded-[14px] border border-border/70 bg-glass-strong p-4 transition-colors duration-200 hover:border-accent/40 hover:bg-overlay"
            >
              <span className="flex-1">
                <span className="block text-[0.9375rem] font-semibold text-ink">{place.label}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-stone">{place.text}</span>
              </span>
              <ChevronRight aria-hidden className="size-4 text-faint transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-4">
        <SignOutButton />
      </div>
    </AuthCard>
  );
}
