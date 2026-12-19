"use client";

import { ArrowUpRight, Menu, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { ExperienceSwitch } from "@/components/site/ExperienceSwitch";
import { DEMO_LINK, HOW_IT_WORKS_LINK, JOBS_LINK, LOGIN_LINK, NEW_TAB, NEW_TAB_NOTE, PRICING_LINK, PRODUCT_LINK } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { EXPERIENCE_LIST } from "@/lib/experiences";
import { useSignedIn } from "@/lib/signed-in";
import { cn } from "@/lib/utils";

/** The menu's other places, after the two experiences. */
const MENU_PLACES = [JOBS_LINK, PRODUCT_LINK, HOW_IT_WORKS_LINK, PRICING_LINK] as const;

const linkStyles =
  "inline-flex h-10 items-center gap-1.5 rounded-md text-[0.9375rem] font-medium whitespace-nowrap text-charcoal transition-colors duration-200 hover:text-ink [&[aria-current]]:text-ink [&[aria-current]]:font-semibold";
const menuLinkStyles =
  "flex h-12 items-center gap-2 rounded-[10px] px-3 text-[0.9375rem] font-medium text-ink transition-colors hover:bg-muted [&[aria-current]]:font-semibold [&[aria-current]]:text-brand-ink";
/** The one dark pill in the bar (light at night): Get started, or My Hirvello once signed in. */
const ctaStyles =
  "inline-flex h-10 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-canvas shadow-[0_6px_18px_-8px_rgb(11_23_48/0.55)] transition-[background-color,transform,box-shadow] duration-200 hover:-translate-y-px hover:bg-ink-bright active:translate-y-0 active:scale-[0.98]";

// Whether the page has scrolled under the bar. Read as an external store, so the first render on the server and in
// the browser agree (not scrolled) and no state is set from an effect.
const subscribeToScroll = (onChange: () => void) => {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
};
const isScrolled = () => window.scrollY > 8;
const isScrolledOnServer = () => false;

/**
 * The public website's header. The logo on the left; Personal and Business HQ, the two home pages, in the middle
 * with a blue line under the one you're on; Find jobs, light or dark, Sign in and Get started on the right. Clear at
 * the top of the page, it takes a little of the page's colour and a hairline once the page scrolls under it. Under lg
 * everything but the logo and Get started folds into one menu. Signed in, My Hirvello replaces Sign in and Get
 * started: it opens their portal or workspace.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const signedIn = useSignedIn();
  const account = signedIn ? { href: "/", label: "My Hirvello" } : { href: "/start", label: "Get started" };
  // The menu remembers the page it was opened on, so leaving that page by any means closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (value: boolean) => setOpenOn(value ? pathname : null);
  const scrolled = useSyncExternalStore(subscribeToScroll, isScrolled, isScrolledOnServer);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  const experience = EXPERIENCE_LIST.find((item) => item.path === pathname)?.id;
  // The page you're on, or (for the job board) the section: a job's details and its apply page sit under Find jobs.
  const current = (href: string) => {
    if (pathname === href) return "page";
    if (href === JOBS_LINK.href && pathname.startsWith(`${JOBS_LINK.href}/`)) return "true";
    return undefined;
  };

  // Escape closes the menu and gives focus back to its button; so does a click, or focus moving, outside the header.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenOn(null);
      menuButton.current?.focus();
    };
    const outside = (event: Event) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) setOpenOn(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", outside);
    window.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("focusin", outside);
    };
  }, [open]);

  return (
    <header
      ref={header}
      className={cn(
        "fixed inset-x-0 top-0 z-40 border-b transition-[background-color,border-color] duration-300",
        // Open: solid, with no blur, because a blur inside a blur shows the page through the menu in Chrome.
        open ? "border-border bg-canvas" : scrolled ? "border-border bg-canvas/80 backdrop-blur-xl backdrop-saturate-150" : "border-transparent",
      )}
    >
      <div className="mx-auto grid h-16 w-full max-w-[1264px] grid-cols-[1fr_auto] items-center gap-4 px-5 sm:px-8 lg:h-[4.5rem] lg:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="justify-self-start rounded-md" aria-label="Hirvello home">
          <HirvelloLogo />
        </Link>

        <ExperienceSwitch active={experience} className="hidden lg:flex" />

        <div className="flex items-center gap-2 justify-self-end lg:gap-5">
          <Link href={JOBS_LINK.href} aria-current={current(JOBS_LINK.href)} className={cn(linkStyles, "hidden lg:inline-flex")}>
            <Search aria-hidden className="size-[0.9375rem]" strokeWidth={2.2} />
            Find jobs
          </Link>
          <ThemeToggle className="hidden lg:inline-flex" />
          {!signedIn && (
            <Link href={LOGIN_LINK.href} aria-current={current(LOGIN_LINK.href)} className={cn(linkStyles, "hidden lg:inline-flex")}>
              {LOGIN_LINK.label}
            </Link>
          )}
          {/* Below 360px the logo, this and the menu button don't fit on one line; the menu has it full width. */}
          <Link href={account.href} className={cn(ctaStyles, "max-[359px]:hidden")}>
            {account.label}
          </Link>
          <button
            ref={menuButton}
            type="button"
            className={cn(buttonStyles({ variant: "ghost", size: "icon" }), "size-10 text-ink lg:hidden")}
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen(!open)}
          >
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
      </div>

      {open && (
        <div
          id="site-menu"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border bg-canvas shadow-raised lg:hidden"
        >
          <div className="mx-auto w-full max-w-[1264px] px-5 pt-3 pb-5 sm:px-8">
            <ExperienceSwitch active={experience} variant="segmented" onNavigate={close} className="w-full [&>a]:flex-1 [&>a]:justify-center" />
            <nav aria-label="Website" className="mt-3">
              <ul className="flex flex-col">
                {MENU_PLACES.map((place) => (
                  <li key={place.href}>
                    <Link href={place.href} onClick={close} aria-current={current(place.href)} className={menuLinkStyles}>
                      {place.href === JOBS_LINK.href && <Search aria-hidden className="size-4 text-brand-ink" strokeWidth={2.2} />}
                      {place.href === JOBS_LINK.href ? "Find jobs" : place.label}
                    </Link>
                  </li>
                ))}
                {!signedIn && (
                  <li>
                    <Link href={LOGIN_LINK.href} onClick={close} aria-current={current(LOGIN_LINK.href)} className={menuLinkStyles}>
                      {LOGIN_LINK.label}
                    </Link>
                  </li>
                )}
                <li>
                  <a href={DEMO_LINK.href} {...NEW_TAB} onClick={close} className={menuLinkStyles}>
                    {DEMO_LINK.label}
                    <span className="sr-only">{NEW_TAB_NOTE}</span>
                    <ArrowUpRight aria-hidden className="size-4" strokeWidth={2} />
                  </a>
                </li>
              </ul>
            </nav>
            <ThemeToggle variant="row" className="mt-1 h-12 px-3 text-[0.9375rem] text-ink" />
            <Link href={account.href} onClick={close} className={cn(ctaStyles, "mt-3 h-11 w-full")}>
              {account.label}
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
