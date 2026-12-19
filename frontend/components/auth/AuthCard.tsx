import Link from "next/link";
import type { ReactNode } from "react";

import { Bobby } from "@/components/bobby/Bobby";
import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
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

/** The labels for the two kinds of account, used as the eyebrow on their pages. */
export const AUDIENCE_EYEBROW = { candidate: "Candidate portal", employer: "Employer workspace" } as const;

/**
 * The frame every sign-in, sign-up and activation page shares. On wide screens: the Hirvello panel on the left, in
 * the deep teal of the website's closing panel with Bobby on its two faint orbits, and the form on the mist on the right. On phones the
 * panel steps aside and the form keeps the whole screen, under the logo. There's no navigation here: the card's
 * footer holds the one or two links that lead elsewhere.
 */
export function AuthCard({ title, eyebrow, description, children, footer, wide }: AuthCardProps) {
  return (
    <div className="sky-backdrop flex min-h-dvh">
      <aside className="brand-backdrop relative hidden w-[42%] max-w-[600px] shrink-0 flex-col justify-between overflow-hidden p-10 lg:flex xl:p-14">
        <div aria-hidden className="pointer-events-none absolute top-[9%] -right-36 flex h-[20rem] w-[40rem] items-center justify-center">
          <svg viewBox="0 0 600 300" fill="none" className="absolute inset-0 size-full">
            <ellipse cx="300" cy="150" rx="290" ry="92" transform="rotate(-13 300 150)" stroke="rgb(167 220 244 / 0.26)" />
            <ellipse cx="300" cy="150" rx="250" ry="84" transform="rotate(30 300 150)" stroke="rgb(167 220 244 / 0.14)" />
          </svg>
          <Bobby size="clamp(6.5rem, 9vw, 8.5rem)" />
        </div>
        <Link href="/" aria-label="Hirvello home" className="relative w-fit rounded-md">
          <HirvelloLogo tone="dark" />
        </Link>
        <div className="relative max-w-md">
          <Eyebrow tone="dark">Less noise. More signal.</Eyebrow>
          <p className="mt-6 text-[clamp(1.875rem,2.7vw,2.75rem)] leading-[1.04] font-normal tracking-[-0.04em] text-balance text-on-brand">
            Hiring shouldn&apos;t feel like a <span className="text-[#a7dcf4]">black box.</span>
          </p>
          <p className="mt-5 text-[1rem] leading-relaxed text-on-brand/85">
            Hirvello finds the real candidates and keeps recruiters and candidates informed throughout hiring.
          </p>
        </div>
        <p className="relative text-[13px] text-on-brand/75">© 2026 Hirvello</p>
      </aside>

      <main className="flex flex-1 flex-col px-4 py-5 sm:px-10 sm:py-7">
        <Link href="/" aria-label="Hirvello home" className="w-fit rounded-md lg:hidden">
          <HirvelloLogo />
        </Link>
        <div className={cn("mx-auto flex w-full flex-1 flex-col justify-center py-6 sm:py-10", wide ? "max-w-[600px]" : "max-w-[440px]")}>
          <div className="sky-card rounded-[28px] px-5 py-7 sm:px-9 sm:py-10">
            {eyebrow && (
              <Eyebrow className="mb-4">{eyebrow}</Eyebrow>
            )}
            <h1 className="text-[clamp(1.75rem,2.4vw,2.25rem)] leading-[1.08] font-normal tracking-[-0.035em] text-balance text-ink">{title}</h1>
            {description && <div className="mt-2 text-[0.9375rem] leading-relaxed text-charcoal">{description}</div>}
            <div className="mt-7 [&_input:not([type=checkbox]):not([type=radio])]:h-11 [&_button[type=submit]]:h-11 [&_button[type=submit]]:text-[0.9375rem]">
              {children}
            </div>
            {footer && (
              <div className="mt-7 flex flex-col gap-2 border-t border-ink/[0.07] pt-5 text-[0.875rem] leading-relaxed text-stone">{footer}</div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/** A quiet link on these pages, e.g. "Forgot password?". */
export const authLinkStyles = "font-medium text-brand-ink underline-offset-4 transition-colors hover:text-ink hover:underline";
