import Link from "next/link";
import type { ReactNode } from "react";

import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { SUPPORT_EMAIL } from "@/components/site/contact";
import { POLICY_LINKS } from "@/components/site/nav";
import { Eyebrow } from "@/components/site/SectionIntro";
import { cn } from "@/lib/utils";

type AuthCardProps = {
  title: string;
  /** A small label above the title saying whose page this is, e.g. "Candidate portal". */
  eyebrow?: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Wider for longer forms, like setting up a workspace. */
  wide?: boolean;
};

/** The labels for each way in, used as the eyebrow on their pages. */
export const AUDIENCE_EYEBROW = {
  candidate: "Candidate portal",
  business: "Simple Hire",
  recruiter: "Recruiter workspace",
} as const;

/** A quiet link on these pages, e.g. "Forgot password?". */
export const authLinkStyles = "font-medium text-brand-ink underline-offset-4 transition-colors hover:text-ink hover:underline";

const smallLinkStyles = "rounded-sm transition-colors duration-200 hover:text-ink";

/**
 * The frame every account page shares: the logo at the top, the page's content in the middle of the mist, and where
 * to get help and the policies underneath. Centered at every width, with one faint orbit behind the content and no
 * navigation: the content's own links lead elsewhere. Cards here are solid, so the orbit passes behind them rather
 * than showing through.
 */
export function AuthShell({ children, width = "narrow" }: { children: ReactNode; width?: "narrow" | "wide" | "full" }) {
  return (
    <div className="sky-backdrop relative flex min-h-dvh flex-col items-center overflow-hidden px-4 py-6 sm:px-8 sm:py-8">
      <svg
        aria-hidden
        viewBox="0 0 1200 600"
        fill="none"
        className="pointer-events-none absolute top-[-6rem] left-1/2 w-[75rem] max-w-none -translate-x-1/2 text-brand/20"
      >
        <ellipse cx="600" cy="300" rx="560" ry="170" transform="rotate(-6 600 300)" stroke="currentColor" />
      </svg>
      <Link href="/" aria-label="Hirvello home" className="relative rounded-md">
        <HirvelloLogo />
      </Link>
      <main
        className={cn(
          "relative flex w-full flex-1 flex-col justify-center py-8 sm:py-10 [&_.sky-card]:bg-surface",
          width === "narrow" ? "max-w-[440px]" : width === "wide" ? "max-w-[600px]" : "max-w-[1080px]",
        )}
      >
        {children}
      </main>
      <footer className="relative flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[13px] text-stone">
        <span>
          Need help?{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`} className={cn(smallLinkStyles, "font-medium text-brand-ink")}>
            {SUPPORT_EMAIL}
          </a>
        </span>
        {POLICY_LINKS.map((link) => (
          <Link key={link.href} href={link.href} className={smallLinkStyles}>
            {link.label}
          </Link>
        ))}
        <span>© 2026 Hirvello</span>
      </footer>
    </div>
  );
}

/**
 * A sign-in, sign-up or account page: one card in the middle of the AuthShell, with an eyebrow, the title, a line
 * under it, the form, and a footer for the one or two links that lead elsewhere.
 */
export function AuthCard({ title, eyebrow, description, children, footer, wide }: AuthCardProps) {
  return (
    <AuthShell width={wide ? "wide" : "narrow"}>
      <div className="sky-card rounded-[28px] px-5 py-7 sm:px-9 sm:py-10">
        {eyebrow && <Eyebrow className="mb-4">{eyebrow}</Eyebrow>}
        <h1 className="text-[clamp(1.75rem,2.4vw,2.25rem)] leading-[1.08] font-normal tracking-[-0.035em] text-balance text-ink">{title}</h1>
        {description && <div className="mt-2 text-[0.9375rem] leading-relaxed text-charcoal">{description}</div>}
        <div className="mt-7 [&_input:not([type=checkbox]):not([type=radio])]:h-11 [&_button[type=submit]]:h-11 [&_button[type=submit]]:text-[0.9375rem]">
          {children}
        </div>
        {footer && (
          <div className="mt-7 flex flex-col gap-2 border-t border-ink/[0.07] pt-5 text-[0.875rem] leading-relaxed text-stone">{footer}</div>
        )}
      </div>
    </AuthShell>
  );
}
