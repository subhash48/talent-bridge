import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";

import { AdminSignOut } from "@/components/admin/AdminSignOut";
import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { SessionWatcher } from "@/components/shared/SessionWatcher";
import { requirePlatformAdmin } from "@/lib/session";
import { THEMED_VIEWPORT } from "@/lib/site";

export const metadata: Metadata = {
  title: { default: "Hirvello admin", template: "%s · Hirvello admin" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = THEMED_VIEWPORT;

// Hirvello's own admin portal: organizations, their approval, invitations and the audit trail; and billing. Only Hirvello's staff
// (users.is_platform_admin, set from the command line) get past requirePlatformAdmin; the API refuses everyone else
// on every /admin request as well.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await connection();
  const user = await requirePlatformAdmin();
  return (
    <div className="sky-backdrop min-h-dvh">
      <SessionWatcher />
      <header className="border-b border-border bg-mist/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1240px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" aria-label="Hirvello home" className="rounded-md">
              <HirvelloLogo />
            </Link>
            <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand-ink">Admin</span>
            <nav aria-label="Admin" className="ml-2 flex items-center gap-1 text-sm">
              <Link href="/admin" className="rounded-md px-2 py-1 font-medium text-charcoal hover:text-ink">
                Organizations
              </Link>
              <Link href="/admin/billing" className="rounded-md px-2 py-1 font-medium text-charcoal hover:text-ink">
                Billing
              </Link>
              <Link href="/admin/ai" className="rounded-md px-2 py-1 font-medium text-charcoal hover:text-ink">
                AI
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm text-stone">
            <span className="hidden sm:inline">{user.email}</span>
            <Link href="/account" className="rounded-md px-2 py-1 font-medium text-brand-ink hover:text-ink">
              My Hirvello
            </Link>
            <AdminSignOut />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-[1240px] px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
