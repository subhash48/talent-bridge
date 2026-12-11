"use client";

import { Bell, BellRing, CalendarDays, HandHelping, MessageCircleQuestion, MessageSquareText, Route, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useCandidatePortal } from "@/components/candidate/CandidatePortalProvider";
import { Button } from "@/components/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { useLiveQuery } from "@/hooks/useLiveQuery";
import { attentionKey, portalNotifications, type PortalNotification } from "@/lib/portal-notifications";
import { cn } from "@/lib/utils";
import { listNotices } from "@/services/career";
import type { PortalNotice } from "@/types/notices";

const ICONS: Record<PortalNotification["kind"], LucideIcon> = {
  message: MessageSquareText,
  interview: CalendarDays,
  stage: Route,
  question: MessageCircleQuestion,
  gig: HandHelping,
  alert: BellRing,
};

/**
 * Derived from the candidate's own records: hiring teams' questions, unread messages, interviews and stage changes
 * across their applications, then gigs and job alerts.
 */
export function CandidateNotifications() {
  const { me } = useCandidatePortal();
  const [seenKey, setSeenKey] = useState("");
  // Every page has the bell, so a failure here just leaves it with what the portal already knows.
  const { data: notices = [] } = useLiveQuery(listNotices, { intervalMs: 60_000 });
  const key = attentionKey(me, notices);
  const unseen = key !== "" && key !== seenKey;

  return (
    <DropdownMenu onOpenChange={(open) => open && setSeenKey(key)}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Notifications" className="relative rounded-full text-charcoal">
          <Bell strokeWidth={1.75} />
          {unseen && (
            <span className="absolute top-2 right-2 size-[7px] rounded-full bg-highlight ring-2 ring-canvas">
              <span className="sr-only">New notifications</span>
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[20rem]">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <NotificationItems notices={notices} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Rendered only while the menu is open, so times are formatted in the browser.
function NotificationItems({ notices }: { notices: PortalNotice[] }) {
  const { me, selectApplication } = useCandidatePortal();
  const items = portalNotifications(me, notices);
  if (items.length === 0) return <p className="px-2.5 py-3 text-sm text-stone">You’re all caught up.</p>;

  return items.map((item) => {
    const Icon = ICONS[item.kind];
    return (
      <DropdownMenuItem key={item.id} asChild className="h-auto items-start py-2">
        {/* One about another application switches the portal to it on the way. */}
        <Link href={item.href} onClick={() => item.applicationId && selectApplication(item.applicationId)}>
          <span
            className={cn(
              "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ring-1",
              item.attention ? "bg-caution/[0.12] ring-caution/35 [&_svg]:text-caution!" : "bg-ink/[0.05] ring-ink/10",
            )}
          >
            <Icon aria-hidden className="size-3.5!" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-ink">{item.title}</span>
            {item.description && <span className="mt-0.5 line-clamp-2 block text-xs text-stone">{item.description}</span>}
          </span>
        </Link>
      </DropdownMenuItem>
    );
  });
}
