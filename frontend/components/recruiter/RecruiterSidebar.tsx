"use client";

import {
  BarChart3,
  BriefcaseBusiness,
  CalendarDays,
  ChevronsUpDown,
  CreditCard,
  Inbox,
  LogOut,
  MessageSquareText,
  ScanSearch,
  Settings,
  Sparkles,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useWorkspace } from "@/components/recruiter/WorkspaceProvider";
import { Avatar } from "@/components/shared/Avatar";
import { SidebarNavItem } from "@/components/shared/SidebarNavItem";
import { HirvelloLogo } from "@/components/shared/HirvelloLogo";
import { ThemeMenuItem } from "@/components/shared/ThemeToggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { useSignOut } from "@/hooks/useSignOut";

const NAV = [
  { href: "/recruiter/today", label: "Today", icon: Inbox },
  { href: "/recruiter/candidates", label: "Candidates", icon: UsersRound },
  { href: "/recruiter/screening", label: "Screening", icon: ScanSearch },
  { href: "/recruiter/jobs", label: "Jobs", icon: BriefcaseBusiness },
  { href: "/recruiter/interviews", label: "Interviews", icon: CalendarDays },
  { href: "/recruiter/messages", label: "Messages", icon: MessageSquareText },
  { href: "/recruiter/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/recruiter/ai", label: "Ask Bobby", icon: Sparkles },
] as const;

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { user, unreadThreads, candidates } = useWorkspace();
  const waiting = candidates.filter((candidate) => candidate.communication.status === "needs_attention").length;
  const { signOut, signingOut } = useSignOut("recruiter");

  return (
    <div className="flex h-full flex-col px-4 pt-6 pb-5">
      <Link
        href="/recruiter/today"
        onClick={onNavigate}
        aria-label="Recruiter workspace home"
        className="mb-9 flex w-fit items-center rounded-md px-3"
      >
        <HirvelloLogo />
      </Link>

      <nav aria-label="Primary" className="flex flex-col gap-1">
        {NAV.map((item) => (
          <SidebarNavItem
            key={item.href}
            {...item}
            active={pathname.startsWith(item.href)}
            indicator={
              item.href === "/recruiter/messages" && unreadThreads > 0
                ? `${unreadThreads} unread conversation${unreadThreads === 1 ? "" : "s"}`
                : undefined
            }
            badge={
              item.href === "/recruiter/today" && waiting > 0
                ? { count: waiting, label: `${waiting} candidate${waiting === 1 ? "" : "s"} need${waiting === 1 ? "s" : ""} an update` }
                : undefined
            }
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-3 pt-6">
        <SidebarNavItem
          href="/recruiter/billing"
          label="Plan and billing"
          icon={CreditCard}
          active={pathname.startsWith("/recruiter/billing")}
          onNavigate={onNavigate}
        />
        <SidebarNavItem
          href="/recruiter/settings"
          label="Settings"
          icon={Settings}
          active={pathname.startsWith("/recruiter/settings")}
          onNavigate={onNavigate}
        />
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-[12px] px-2 py-2 text-left transition-colors hover:bg-ink/[0.04]">
            <Avatar name={user.name} src={user.avatarUrl} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-ink">{user.name}</span>
              <span className="block truncate text-xs text-stone">{user.title}</span>
            </span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-stone" />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-[13.25rem]">
            <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
            <DropdownMenuItem asChild>
              <Link href="/recruiter/settings" onClick={onNavigate}>
                <Settings /> Profile and settings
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
