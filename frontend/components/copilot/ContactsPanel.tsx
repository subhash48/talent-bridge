"use client";

import { ArrowUpRight, Building2, Mail, MessagesSquare, UserRound, type LucideIcon } from "lucide-react";
import { useEffect } from "react";

import { PanelError, PanelLoading } from "@/components/copilot/parts";
import { useRequest } from "@/hooks/useRequest";
import { EXTERNAL_LINK_PROPS, safeExternalUrl } from "@/lib/external-url";
import { contactsFor } from "@/services/career";
import type { ContactChannel } from "@/types/career";
import type { JobOrigin } from "@/types/careers";

const ICONS: Record<ContactChannel["kind"], LucideIcon> = {
  recruiter_named: UserRound,
  company_contact: Building2,
  official_apply: Mail,
  hirvello_messages: MessagesSquare,
};

const DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };

/** Module B: only what the employer published, each with where it came from. Never a guessed address. */
export function ContactsPanel({ jobId, origin }: { jobId: string; origin: JobOrigin }) {
  const request = useRequest(contactsFor);
  const { run } = request;
  useEffect(() => {
    void run({ jobId, origin });
  }, [run, jobId, origin]);

  if (request.loading && !request.data) return <PanelLoading label="Looking for published contacts" />;
  if (request.error) return <PanelError message={request.error} onRetry={() => void run({ jobId, origin })} />;
  const contacts = request.data;
  if (!contacts) return null;
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-[12px] bg-accent-soft/70 px-4 py-3 text-[13px] text-ink ring-1 ring-brand-ink/10">{contacts.note}</p>
      <ul className="flex flex-col gap-3">
        {contacts.channels.map((channel) => {
          const Icon = ICONS[channel.kind];
          const url = safeExternalUrl(channel.value);
          return (
            <li key={`${channel.kind}-${channel.value}`} className="flex items-start gap-3 rounded-[14px] bg-overlay/70 p-4 ring-1 ring-ink/[0.06]">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-soft ring-1 ring-brand-ink/10">
                <Icon aria-hidden className="size-4 text-brand-ink" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{channel.label}</p>
                {url ? (
                  <a href={url} {...EXTERNAL_LINK_PROPS} className="mt-0.5 inline-flex min-h-9 items-center gap-1 text-[13px] font-medium break-all text-brand-ink">
                    {new URL(url).host}
                    <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <p className="mt-0.5 text-[13px] text-charcoal">{channel.value}</p>
                )}
                <p className="mt-1 text-[12px] text-stone">
                  Source: {channel.source}
                  {channel.verifiedAt && ` · Verified ${new Date(channel.verifiedAt).toLocaleDateString("en-US", DATE)}`}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
