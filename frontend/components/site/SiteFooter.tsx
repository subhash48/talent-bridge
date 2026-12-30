import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";

import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { CONTACT_CHANNELS } from "@/components/site/contact";
import {
  CANDIDATES_LINK,
  COMPANY_LINKS,
  DEMO_LINK,
  GET_STARTED_LINK,
  GIGS_LINK,
  HOW_IT_WORKS_LINK,
  JOBS_LINK,
  NEW_TAB,
  NEW_TAB_NOTE,
  POLICY_LINKS,
  PRICING_LINK,
  PRODUCT_LINK,
  RECRUITERS_LINK,
  SMALL_BUSINESS_LINK,
} from "@/components/site/nav";
import { socialLinks, type SocialNetwork } from "@/components/site/social";
import { buttonStyles } from "@/components/ui/Button";
import { reveal } from "@/lib/motion";
import { cn } from "@/lib/utils";

type FooterLink = { href: string; label: string; external?: boolean };

// The footer's columns: the product and what it costs, who hires with it (and a call with the team), who looks for work
// with it, then the company.
const COLUMNS: { title: string; links: readonly FooterLink[] }[] = [
  { title: "Product", links: [PRODUCT_LINK, HOW_IT_WORKS_LINK, PRICING_LINK] },
  { title: "Hiring", links: [RECRUITERS_LINK, SMALL_BUSINESS_LINK, { ...DEMO_LINK, external: true }] },
  { title: "Candidates", links: [{ href: JOBS_LINK.href, label: "Find jobs" }, GIGS_LINK, { href: CANDIDATES_LINK.href, label: "For candidates" }] },
  { title: "Company", links: COMPANY_LINKS },
];

const headingStyles = "text-[11px] font-medium tracking-[0.14em] text-stone uppercase";
const linkStyles = "rounded-sm text-[0.9375rem] text-charcoal transition-colors duration-200 hover:text-brand-ink";

/** The two networks' marks, drawn in the same thin line as the site's other icons. */
function SocialIcon({ network, ...props }: ComponentProps<"svg"> & { network: SocialNetwork }) {
  const shared = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  if (network === "LinkedIn") {
    return (
      <svg aria-hidden="true" focusable="false" {...shared} {...props}>
        <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
        <rect x="2" y="9" width="4" height="12" />
        <circle cx="4" cy="4" r="2" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" focusable="false" {...shared} {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

/**
 * The public website's footer, on the mist with a hairline above it. Inner pages first get a last invitation (Better
 * hiring starts here, Get started); the home page ends on its own closing panel, so it passes invitation={false}.
 * Then the logo with its line and where to follow Hirvello, beside four columns of places (Product, Hiring,
 * Candidates, Company); the business and support addresses; and a last row with the year, the policies and the
 * light or dark switch.
 */
export function SiteFooter({
  className,
  invitation = true,
  columns,
  tagline,
}: {
  className?: string;
  invitation?: boolean;
  /** The Studio's footer columns (Navigation and footer), already resolved; without them, the built-in ones. */
  columns?: readonly { title: string; links: readonly FooterLink[] }[] | null;
  tagline?: string | null;
}) {
  const social = socialLinks();
  const shown = columns?.length ? columns : COLUMNS;
  return (
    <footer className={cn("border-t border-line/50 px-5 pb-8 sm:px-8 sm:pb-10 lg:px-16", invitation ? "pt-12 sm:pt-16" : "pt-14 sm:pt-16 lg:pt-20", className)}>
      <div className="mx-auto w-full max-w-[1320px]">
        {invitation && (
          <div className="flex flex-col gap-6 border-b border-line/50 pb-12 sm:pb-14 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
            <div>
              <h2 {...reveal("unveil")} className="text-[clamp(2rem,3.4vw,3rem)] leading-[1.05] font-normal tracking-[-0.04em] text-ink">
                Better hiring{" "}
                <span data-accent className="font-serif tracking-[-0.01em] text-accent italic">
                  starts here.
                </span>
              </h2>
              <p {...reveal("rise", 1)} className="mt-3 max-w-[44ch] text-[1rem] leading-relaxed text-stone sm:text-[1.0625rem]">Less noise. More signal. See the evidence behind every résumé.</p>
            </div>
            <Link href={GET_STARTED_LINK.href} {...reveal("rise", 2)} className={buttonStyles({ size: "lg", className: "group h-12 w-fit shrink-0 px-7 text-[1rem]" })}>
              {GET_STARTED_LINK.label}
              <ArrowRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          </div>
        )}

        {/* The logo and its line, then each column of links, one after another as the footer comes into view. */}
        <div className={cn("grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] lg:gap-16", invitation && "pt-12 sm:pt-14")}>
          <div {...reveal("rise")}>
            <Link href="/" aria-label="Hirvello home" className="inline-flex rounded-md">
              <HirvelloLogo />
            </Link>
            <p className="mt-4 max-w-[28ch] text-[0.9375rem] leading-relaxed text-stone">{tagline?.trim() || "The hiring agent that finds the real ones."}</p>
            <p className={cn("mt-8", headingStyles)}>Follow Hirvello</p>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
              {social.map(({ network, href }) => (
                <li key={network}>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Hirvello on ${network} (opens in a new tab)`}
                      className={cn("group inline-flex items-center gap-2", linkStyles)}
                    >
                      <SocialIcon network={network} className="size-[1.125rem] text-stone transition-colors duration-200 group-hover:text-brand-ink" />
                      {network}
                    </a>
                  ) : (
                    // Not configured yet (HIRVELLO_*_URL): the name and its mark, and nowhere to go.
                    <span className="inline-flex items-center gap-2 text-[0.9375rem] text-charcoal">
                      <SocialIcon network={network} className="size-[1.125rem] text-stone" />
                      {network}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4 sm:gap-x-8">
              {shown.map((column, index) => (
                <div key={column.title} {...reveal("rise", 1 + index)}>
                  <p className={headingStyles}>{column.title}</p>
                  <ul className="mt-4 flex flex-col gap-3">
                    {column.links.map((link) => (
                      <li key={link.href}>
                        {link.external ? (
                          <a href={link.href} {...NEW_TAB} className={cn("inline-flex items-center gap-1", linkStyles)}>
                            {link.label}
                            <span className="sr-only">{NEW_TAB_NOTE}</span>
                            <ArrowUpRight aria-hidden className="size-3.5 text-brand-ink" />
                          </a>
                        ) : (
                          <Link href={link.href} className={linkStyles}>
                            {link.label}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
            {/* Where to write: under the first two columns, one under the other on a phone. */}
            <dl className="mt-12 grid grid-cols-1 gap-x-8 gap-y-6 border-t border-line/50 pt-8 sm:grid-cols-2">
              {CONTACT_CHANNELS.map(({ title, email }) => (
                <div key={email}>
                  <dt className={headingStyles}>{title}</dt>
                  <dd className="mt-3">
                    <a href={`mailto:${email}`} className={linkStyles}>
                      {email}
                    </a>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-line/50 pt-6 text-[13px] text-stone sm:mt-14 sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Hirvello</p>
          <ul className="flex flex-wrap items-center gap-5">
            {POLICY_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="rounded-sm transition-colors duration-200 hover:text-ink">
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <ThemeToggle variant="row" className="h-8 w-auto gap-2 px-2 text-[13px] text-stone" />
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
