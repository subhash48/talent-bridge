"use client";

import {
  Bookmark,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChevronsUpDown,
  ClipboardList,
  CreditCard,
  FileText,
  FolderKanban,
  HandHelping,
  Handshake,
  LayoutDashboard,
  LifeBuoy,
  LoaderCircle,
  LogOut,
  MessageSquareText,
  NotebookPen,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { EmployerLogo } from "@/components/candidate/EmployerLogo";
import { HelpDialog } from "@/components/candidate/HelpDialog";
import { useCandidatePortal } from "@/components/candidate/CandidatePortalProvider";
import { Avatar } from "@/components/shared/Avatar";
import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { ThemeMenuItem } from "@/components/shared/ThemeToggle";
import { SidebarNavItem } from "@/components/shared/SidebarNavItem";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { useSignOut } from "@/hooks/useSignOut";
import { pluralize } from "@/lib/format";

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard; matches: readonly string[] };

// Each page and the addresses that belong to it: one application lives under Applications, and
// interview prep (opened from Interviews and the dashboard's next step) under Interviews. Grouped so the
// candidate's applications, their own career tools and their account read as three short lists.
const SECTIONS: { title: string | null; items: NavItem[] }[] = [
  {
    title: null,
    items: [{ href: "/candidate", label: "Dashboard", icon: LayoutDashboard, matches: [] }],
  },
  {
    title: "Applications",
    items: [
      { href: "/candidate/applications", label: "Applications", icon: BriefcaseBusiness, matches: ["/candidate/application"] },
      { href: "/candidate/interviews", label: "Interviews", icon: CalendarDays, matches: ["/candidate/prep"] },
      { href: "/candidate/messages", label: "Messages", icon: MessageSquareText, matches: [] },
      { href: "/candidate/company", label: "Company", icon: Building2, matches: [] },
      { href: "/candidate/tracker", label: "Tracker", icon: ClipboardList, matches: [] },
    ],
  },
  {
    title: "Your career",
    items: [
      { href: "/jobs", label: "Find jobs", icon: Search, matches: [] },
      { href: "/candidate/saved", label: "Saved & alerts", icon: Bookmark, matches: [] },
      { href: "/candidate/resumes", label: "Résumés", icon: FileText, matches: [] },
      { href: "/candidate/projects", label: "Projects", icon: FolderKanban, matches: [] },
      { href: "/candidate/drafts", label: "Drafts", icon: NotebookPen, matches: [] },
      { href: "/candidate/ai", label: "Ask Bobby", icon: Sparkles, matches: [] },
    ],
  },
  {
    title: "Gigs",
    items: [
      { href: "/gigs", label: "Find gigs", icon: Handshake, matches: [] },
      { href: "/candidate/gigs/new", label: "Post a request", icon: PlusCircle, matches: [] },
      { href: "/candidate/gigs", label: "My requests", icon: HandHelping, matches: [] },
      { href: "/candidate/gig-responses", label: "My responses", icon: MessageSquareText, matches: [] },
    ],
  },
  {
    title: "Account",
    items: [
      { href: "/candidate/profile", label: "Profile", icon: UserRound, matches: [] },
      { href: "/candidate/privacy", label: "Privacy", icon: ShieldCheck, matches: [] },
      { href: "/candidate/billing", label: "Plan and billing", icon: CreditCard, matches: [] },
    ],
  },
];

function isActive(pathname: string, { href, matches }: NavItem): boolean {
  if (href === "/candidate") return pathname === href;
  // "Post a request" has its own item: it isn't one of "My requests".
  if (href === "/candidate/gigs" && pathname.startsWith("/candidate/gigs/new")) return false;
  return [href, ...matches].some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function CandidateSidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { me } = useCandidatePortal();
  const [helpOpen, setHelpOpen] = useState(false);
  const { signOut, signingOut } = useSignOut("candidate");
  const unread = me.unreadMessages;
  const nav = useRef<HTMLElement>(null);
  // The page you're on may sit below the fold of the list.
  useEffect(() => {
    nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname]);

  return (
    <div className="flex h-full flex-col px-4 pt-6 pb-5">
      <Link href="/candidate" onClick={onNavigate} aria-label="Candidate portal home" className="mb-2 flex w-fit items-center rounded-md px-3">
        <HirvelloLogo />
      </Link>
      <p className="mb-5 px-3 text-xs text-faint">Candidate portal</p>
      <ApplicationContext onNavigate={onNavigate} />

      {/* Taller than most screens: the list fades at its foot to show there's more, and its end padding clears the fade. */}
      <nav
        ref={nav}
        aria-label="Candidate portal"
        className="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-8 [mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]"
      >
        {SECTIONS.map((section) => (
          <div key={section.title ?? "home"} className="flex flex-col gap-0.5">
            {section.title && <p className="px-3 pb-0.5 text-[11.5px] font-medium tracking-wide text-faint uppercase">{section.title}</p>}
            {section.items.map((item) => (
              <SidebarNavItem
                key={item.href}
                href={item.href}
                label={item.label}
                icon={item.icon}
                active={isActive(pathname, item)}
                badge={item.href === "/candidate/messages" ? { count: unread, label: `${unread} unread message${unread === 1 ? "" : "s"}` } : undefined}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-1 pt-2">
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="flex h-10 items-center gap-3 rounded-[10px] px-3 text-sm text-stone transition-[background-color,color] duration-200 hover:bg-ink/[0.04] hover:text-ink"
        >
          <LifeBuoy aria-hidden strokeWidth={1.75} className="size-[1.125rem] text-faint" />
          Help
        </button>
        <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} onNavigate={onNavigate} />

        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-[12px] px-2 py-2 text-left transition-colors hover:bg-ink/[0.04]">
            <Avatar name={me.candidate.fullName} src={me.candidate.avatarUrl} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-ink">{me.candidate.fullName}</span>
              <span className="block truncate text-xs text-stone">{me.candidate.email}</span>
            </span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-stone" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-[13.25rem]">
            <DropdownMenuLabel>{me.candidate.email}</DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <Link href="/candidate/profile" onClick={onNavigate}>
                <UserRound /> Your profile
              </Link>
            </DropdownMenuItem>
            <ThemeMenuItem />
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={signingOut} onSelect={() => void signOut()}>
              <LogOut /> {signingOut ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

/**
 * The application the portal is showing, with its employer: one application is simply shown, several get a
 * switcher ("Company — Job Title"). Every page (company, interviews, messages, prep, Ask AI) follows it.
 * The summary names the application on screen; the menu marks the one chosen, which may still be loading.
 */
function ApplicationContext({ onNavigate }: { onNavigate?: () => void }) {
  const { me, applicationId, selectedId, switching, selectApplication } = useCandidatePortal();
  const pathname = usePathname();
  const router = useRouter();
  const current = me.applications.find((application) => application.id === applicationId);
  if (!current) return null;
  // Unread messages about the applications that aren't on screen: the sidebar's Messages badge only counts this one's.
  const unreadElsewhere = me.applications.reduce((sum, item) => (item.id === current.id ? sum : sum + item.unreadMessages), 0);

  const summary = (label: string) => (
    <>
      <EmployerLogo name={current.company} logoUrl={current.companyLogoUrl} size={30} />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] text-faint">{label}</span>
        <span className="block truncate text-[13px] font-medium text-ink">{current.company}</span>
        <span className="block truncate text-xs text-stone">{current.jobTitle}</span>
      </span>
    </>
  );

  if (me.applications.length === 1) {
    return <div className="mb-6 flex items-center gap-3 rounded-[14px] bg-overlay/70 px-3 py-2.5 ring-1 ring-ink/[0.06]">{summary("Your application")}</div>;
  }

  function choose(id: string) {
    selectApplication(id);
    // Pages about one application or one interview move to the chosen application's equivalent.
    if (pathname.startsWith("/candidate/application/")) router.push(`/candidate/application/${id}`);
    else if (pathname === "/candidate/prep") router.push("/candidate/prep");
    onNavigate?.();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={[
          `Viewing ${current.company} — ${current.jobTitle}`,
          unreadElsewhere > 0 ? `${pluralize(unreadElsewhere, "unread message")} in your other applications` : "",
          "Switch application",
        ]
          .filter(Boolean)
          .join(". ")}
        aria-busy={switching || undefined}
        className="relative mb-6 flex w-full items-center gap-3 rounded-[14px] bg-overlay/70 px-3 py-2.5 text-left shadow-soft ring-1 ring-ink/[0.06] transition-colors hover:bg-overlay"
      >
        {summary("Viewing application")}
        {switching ? (
          <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-stone" />
        ) : (
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-stone" />
        )}
        {unreadElsewhere > 0 && <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-highlight" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[17.5rem]">
        <DropdownMenuLabel>Your applications</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={selectedId ?? ""} onValueChange={choose}>
          {me.applications.map((application) => (
            <DropdownMenuRadioItem key={application.id} value={application.id} className="h-auto items-start py-2">
              <span className="min-w-0">
                <span className="block truncate">
                  {application.company} — {application.jobTitle}
                </span>
                <span className="block text-xs text-stone">
                  {application.stageLabel}
                  {application.unreadMessages > 0 && ` · ${pluralize(application.unreadMessages, "new message")}`}
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
