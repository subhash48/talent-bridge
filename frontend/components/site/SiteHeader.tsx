"use client";

import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore, type RefObject } from "react";

import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import {
  CANDIDATES_LINK,
  EMPLOYER_MENU,
  GET_STARTED_LINK,
  GIGS_LINK,
  HOW_IT_WORKS_LINK,
  JOBS_LINK,
  LOGIN_LINK,
  NEW_TAB,
  NEW_TAB_NOTE,
  PRODUCT_LINK,
  SMALL_BUSINESS_LINK,
} from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { useSignedIn } from "@/lib/signed-in";
import { cn } from "@/lib/utils";

const linkStyles =
  "inline-flex h-10 items-center gap-1.5 rounded-md text-[1.0313rem] tracking-[-0.01em] whitespace-nowrap text-ink/85 transition-colors duration-200 hover:text-ink [&[aria-current]]:text-ink [&[aria-current]]:font-medium";
const menuLinkStyles =
  "flex min-h-12 items-center gap-2 rounded-[10px] px-3 text-[1rem] text-ink transition-colors hover:bg-muted [&[aria-current]]:font-medium [&[aria-current]]:text-brand-ink";
/** The one filled pill in the bar: Get started, or My Hirvello once signed in. */
const ctaStyles = buttonStyles({ size: "lg", className: "h-11 px-6 text-[1rem]" });

// Whether the page has scrolled under the bar. Read as an external store, so the first render on the server and in
// the browser agree (not scrolled) and no state is set from an effect.
const subscribeToScroll = (onChange: () => void) => {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
};
const isScrolled = () => window.scrollY > 8;
const isScrolledOnServer = () => false;

/** Calls `close` on Escape and on a pointer or focus outside `root`, while `open`. */
function useDismiss(open: boolean, root: RefObject<HTMLElement | null>, close: (byKey: boolean) => void) {
  const dismiss = useEffectEvent(close);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss(true);
    };
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) dismiss(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", outside);
    window.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("focusin", outside);
    };
  }, [open, root]);
}

/**
 * Employers: a disclosure (a button and a list of links, not an ARIA menu), so it reads as navigation. It opens on
 * click, Enter or Space, and closes on Escape (focus back on the button), on a click or focus elsewhere, and when the
 * page changes.
 */
function EmployersMenu({ pathname }: { pathname: string }) {
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const current = EMPLOYER_MENU.some((item) => item.href === pathname);
  useDismiss(open, root, (byKey) => {
    setOpenOn(null);
    if (byKey) button.current?.focus();
  });

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        data-current={current || undefined}
        onClick={() => setOpenOn(open ? null : pathname)}
        className={cn(linkStyles, "cursor-pointer data-current:font-medium data-current:text-ink")}
      >
        Employers
        <ChevronDown aria-hidden className={cn("size-4 transition-transform duration-200", open && "rotate-180")} strokeWidth={1.8} />
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute top-full left-1/2 z-50 mt-2 w-[22rem] -translate-x-1/2 animate-pop-in rounded-[18px] border border-border bg-overlay p-2 shadow-raised"
        >
          <ul className="flex flex-col">
            {EMPLOYER_MENU.map((item) => {
              const inner = (
                <>
                  <span className="flex items-center gap-1.5 text-[0.9375rem] font-medium text-ink">
                    {item.label}
                    {item.external && <ArrowUpRight aria-hidden className="size-3.5 text-brand-ink" />}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-stone">{item.text}</span>
                </>
              );
              const styles = "block rounded-[12px] px-3.5 py-3 transition-colors hover:bg-muted [&[aria-current]]:bg-brand-soft";
              return (
                <li key={item.href}>
                  {item.external ? (
                    <a href={item.href} {...NEW_TAB} className={styles} onClick={() => setOpenOn(null)}>
                      {inner}
                      <span className="sr-only">{NEW_TAB_NOTE}</span>
                    </a>
                  ) : (
                    <Link href={item.href} aria-current={pathname === item.href ? "page" : undefined} className={styles} onClick={() => setOpenOn(null)}>
                      {inner}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * The public website's header, as approved: the slanted-H logo on the left; Product, How it works, Employers (a
 * menu), Small Business and Candidates in the middle; a hairline divider, then Sign in and the deep teal Get started
 * on the right. Clear at the top of the page, it takes a little of the page's colour and a hairline once the page
 * scrolls under it. Under lg everything but the logo and Get started folds into one menu, which also carries the job
 * and gig boards and the light or dark switch. Signed in, My Hirvello replaces Sign in and Get started: it opens their
 * portal or workspace.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const signedIn = useSignedIn();
  const account = signedIn ? { href: "/", label: "My Hirvello" } : GET_STARTED_LINK;
  // The menu remembers the page it was opened on, so leaving that page by any means closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const scrolled = useSyncExternalStore(subscribeToScroll, isScrolled, isScrolledOnServer);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const close = () => setOpenOn(null);
  const current = (href: string) => {
    if (pathname === href) return "page";
    if (href === JOBS_LINK.href && pathname.startsWith(`${JOBS_LINK.href}/`)) return "true";
    return undefined;
  };
  useDismiss(open, header, (byKey) => {
    setOpenOn(null);
    if (byKey) menuButton.current?.focus();
  });

  const places = [PRODUCT_LINK, HOW_IT_WORKS_LINK] as const;
  const audiences = [SMALL_BUSINESS_LINK, CANDIDATES_LINK] as const;

  return (
    <header
      ref={header}
      className={cn(
        "fixed inset-x-0 top-0 z-40 border-b transition-[background-color,border-color] duration-300",
        // Open: solid, with no blur, because a blur inside a blur shows the page through the menu in Chrome.
        open ? "border-border bg-mist" : scrolled ? "border-border bg-mist/80 backdrop-blur-xl backdrop-saturate-150" : "border-transparent",
      )}
    >
      <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8 lg:h-20 lg:px-[3.5rem]">
        <Link href="/" className="shrink-0 rounded-md" aria-label="Hirvello home">
          <HirvelloLogo size="lg" className="max-lg:gap-2 max-lg:[&>svg]:h-[1.45rem] max-lg:[&>span]:text-[1.6rem]" />
        </Link>

        <nav aria-label="Website" className="hidden items-center gap-6 lg:flex xl:gap-11">
          {places.map((place) => (
            <Link key={place.href} href={place.href} aria-current={current(place.href)} className={linkStyles}>
              {place.label}
            </Link>
          ))}
          <EmployersMenu pathname={pathname} />
          {audiences.map((place) => (
            <Link key={place.href} href={place.href} aria-current={current(place.href)} className={linkStyles}>
              {place.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2 lg:gap-6">
          {!signedIn && (
            <>
              <span aria-hidden className="hidden h-6 w-px bg-line/70 lg:block" />
              <Link href={LOGIN_LINK.href} aria-current={current(LOGIN_LINK.href)} className={cn(linkStyles, "hidden lg:inline-flex")}>
                {LOGIN_LINK.label}
              </Link>
            </>
          )}
          {/* Below 360px the logo, this and the menu button don't fit on one line; the menu has it full width. */}
          <Link href={account.href} className={cn(ctaStyles, "max-[359px]:hidden max-lg:h-10 max-lg:px-4")}>
            {account.label}
          </Link>
          <button
            ref={menuButton}
            type="button"
            className={cn(buttonStyles({ variant: "ghost", size: "icon" }), "size-11 text-ink lg:hidden")}
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpenOn(open ? null : pathname)}
          >
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
      </div>

      {open && (
        <div
          id="site-menu"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border bg-mist shadow-raised lg:hidden"
        >
          <div className="mx-auto w-full max-w-[1440px] px-5 pt-2 pb-5 sm:px-8">
            <nav aria-label="Website">
              <ul className="flex flex-col">
                {[...places, ...audiences, JOBS_LINK, GIGS_LINK].map((place) => (
                  <li key={place.href}>
                    <Link href={place.href} onClick={close} aria-current={current(place.href)} className={menuLinkStyles}>
                      {place.href === JOBS_LINK.href ? "Find jobs" : place.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-3 border-t border-border px-3 pt-4 pb-1 text-[11px] font-medium tracking-[0.14em] text-faint uppercase">Employers</p>
              <ul className="flex flex-col">
                {EMPLOYER_MENU.map((item) => (
                  <li key={item.href}>
                    {item.external ? (
                      <a href={item.href} {...NEW_TAB} onClick={close} className={menuLinkStyles}>
                        {item.label}
                        <span className="sr-only">{NEW_TAB_NOTE}</span>
                        <ArrowUpRight aria-hidden className="size-4 text-brand-ink" strokeWidth={2} />
                      </a>
                    ) : (
                      <Link href={item.href} onClick={close} aria-current={current(item.href)} className={menuLinkStyles}>
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-3 border-t border-border pt-2">
              {!signedIn && (
                <Link href={LOGIN_LINK.href} onClick={close} aria-current={current(LOGIN_LINK.href)} className={menuLinkStyles}>
                  {LOGIN_LINK.label}
                </Link>
              )}
              <ThemeToggle variant="row" className="h-12 px-3 text-[1rem] text-ink" />
            </div>
            <Link href={account.href} onClick={close} className={cn(ctaStyles, "mt-3 h-12 w-full")}>
              {account.label}
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
