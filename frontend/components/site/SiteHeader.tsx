"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type RefObject } from "react";

import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { GIGS_LINK, JOBS_LINK, NEW_TAB, NEW_TAB_NOTE, headerPlaces, myHirvelloLink, withDoors } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { useSignedIn } from "@/lib/signed-in";
import { cn } from "@/lib/utils";

// A hairline grows under a link from its left as it's pointed at or focused, and stays under the current page's.
const linkStyles =
  "site-link relative inline-flex h-10 items-center gap-1.5 rounded-md text-[1.0313rem] tracking-[-0.005em] whitespace-nowrap text-ink/90 transition-colors duration-200 hover:text-ink lg:text-[max(1rem,calc(21*var(--ref-px)))] [&[aria-current]]:text-ink [&[aria-current]]:font-medium";
const menuLinkStyles =
  "flex min-h-12 items-center gap-2 rounded-[10px] px-3 text-[1rem] text-ink transition-colors hover:bg-muted [&[aria-current]]:font-medium [&[aria-current]]:text-brand-ink";
/** The one filled pill in the bar: My Hirvello, the way into every account, in deep navy as in the approved hero. */
const ctaStyles = buttonStyles({
  size: "lg",
  className:
    "h-11 bg-brand-deep px-6 text-[1rem] font-normal text-on-brand hover:bg-[color-mix(in_oklab,var(--color-brand-deep)_82%,white)] lg:h-[max(2.75rem,calc(56*var(--ref-px)))] lg:px-[max(1.5rem,calc(38*var(--ref-px)))] lg:text-[max(1rem,calc(21*var(--ref-px)))]",
});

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
 * The public website's header: the slanted-H logo on the left; Product, How it works, Recruiters, Small Business,
 * Candidates and Pricing in the middle; the deep navy My Hirvello on the right, the one way into an account (signed out, the
 * three ways in at /start; signed in, their portal or workspace by way of /account). Clear at the top of the page, it
 * takes a little of the page's colour and a hairline once the page scrolls under it. Signed in, Recruiters, Small
 * Business and Candidates lead to those sides' sign-in pages (headerPlaces). Under lg everything but the logo
 * and My Hirvello folds into one menu, which also carries the job and gig boards and the light or dark switch.
 * Book a demo lives in the footer and on the Recruiters page.
 */
type Place = { href: string; label: string; external?: boolean };

/** One of the header's places: a page of the site, or (Book a demo) another site in a new tab. */
function PlaceLink({ place, className, current, onClick }: { place: Place; className: string; current?: "page" | "true"; onClick?: () => void }) {
  return place.external ? (
    <a href={place.href} {...NEW_TAB} onClick={onClick} className={className}>
      {place.label}
      <span className="sr-only">{NEW_TAB_NOTE}</span>
    </a>
  ) : (
    <Link href={place.href} onClick={onClick} aria-current={current} className={className}>
      {place.label}
    </Link>
  );
}

/** `links`: the Studio's header links (Navigation and footer), already resolved; without them, the built-in places. */
export function SiteHeader({ links }: { links?: Place[] | null } = {}) {
  const pathname = usePathname();
  const signedIn = useSignedIn();
  const account = myHirvelloLink(signedIn);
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

  const places: Place[] = links?.length ? withDoors(links, signedIn) : headerPlaces(signedIn);

  return (
    <header
      ref={header}
      className={cn(
        "fixed inset-x-0 top-0 z-40 border-b transition-[background-color,border-color] duration-300",
        // Open: solid, with no blur, because a blur inside a blur shows the page through the menu in Chrome.
        open ? "border-border bg-mist" : scrolled ? "border-border bg-mist/80 backdrop-blur-xl backdrop-saturate-150" : "border-transparent",
      )}
    >
      <div className="mx-auto flex h-16 w-full items-center justify-between gap-4 px-5 sm:px-8 lg:h-[max(5rem,calc(122*var(--ref-px)))] lg:px-[max(2rem,calc(85*var(--ref-px)))]">
        <Link href="/" className="shrink-0 rounded-md" aria-label="Hirvello home">
          <HirvelloLogo size="lg" className="max-lg:gap-2 max-lg:[&>svg]:h-[1.45rem] max-lg:[&>span]:text-[1.6rem]" />
        </Link>

        <nav aria-label="Website" className="hidden items-center gap-6 lg:mr-[calc(60*var(--ref-px))] lg:flex lg:gap-[max(1.5rem,calc(68*var(--ref-px)))]">
          {places.map((place) => (
            <PlaceLink key={place.href} place={place} current={current(place.href)} className={linkStyles} />
          ))}
        </nav>

        <div className="flex items-center gap-2 lg:gap-6">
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
        // The menu unfolds from under the bar, its places following one after another (globals.css: site-menu).
        <div
          id="site-menu"
          className="site-menu absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border bg-mist shadow-raised lg:hidden"
        >
          <div className="mx-auto w-full max-w-[1440px] px-5 pt-2 pb-5 sm:px-8">
            <nav aria-label="Website">
              <ul className="flex flex-col">
                {places.map((place) => (
                  <li key={place.href}>
                    <PlaceLink place={place} onClick={close} current={current(place.href)} className={menuLinkStyles} />
                  </li>
                ))}
              </ul>
              <ul className="mt-3 flex flex-col border-t border-border pt-2">
                {[JOBS_LINK, GIGS_LINK].map((place) => (
                  <li key={place.href}>
                    <Link href={place.href} onClick={close} aria-current={current(place.href)} className={menuLinkStyles}>
                      {place.href === JOBS_LINK.href ? "Find jobs" : place.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-3 border-t border-border pt-2">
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
