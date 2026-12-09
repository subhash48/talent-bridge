import { BadgeCheck, Banknote, CalendarClock, MapPin, Repeat } from "lucide-react";
import Link from "next/link";

import { postedLabel } from "@/components/jobs/board";
import { gigBudget, gigWhere, type GigSummary } from "@/types/gigs";

/** One request on the gig board. The person is shown by first name and last initial only. */
export function GigCard({ gig }: { gig: GigSummary }) {
  const titleId = `gig-${gig.id}-title`;
  const budget = gigBudget(gig);
  return (
    <article aria-labelledby={titleId} className="sky-card flex h-full flex-col rounded-[20px] p-5 transition-shadow hover:shadow-raised sm:p-6">
      <p className="text-[12.5px] font-medium text-brand-ink">{gig.categoryLabel}</p>
      <h3 id={titleId} className="mt-1 text-[1.125rem] leading-snug font-semibold tracking-[-0.015em] text-ink">
        <Link href={`/gigs/${gig.id}`} className="after:absolute after:inset-0 hover:text-brand-ink focus-visible:outline-none">
          {gig.title}
        </Link>
      </h3>
      <p className="mt-2 line-clamp-2 text-[0.875rem] leading-relaxed text-charcoal">{gig.excerpt}</p>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-charcoal">
        <li className="flex items-center gap-1.5"><MapPin aria-hidden className="size-3.5 text-stone" />{gigWhere(gig)}</li>
        {budget && <li className="flex items-center gap-1.5 font-medium text-ink"><Banknote aria-hidden className="size-3.5 text-brand-ink" />{budget}</li>}
        {gig.recurrence === "recurring" && (
          <li className="flex items-center gap-1.5"><Repeat aria-hidden className="size-3.5 text-stone" />{gig.sessionsPerWeek ? `${gig.sessionsPerWeek}x a week` : "Recurring"}</li>
        )}
        {gig.deadline && <li className="flex items-center gap-1.5"><CalendarClock aria-hidden className="size-3.5 text-stone" />Respond by {new Date(gig.deadline).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</li>}
      </ul>
      <p className="mt-auto flex items-center gap-1.5 pt-4 text-[12.5px] text-stone">
        {gig.owner.displayName}
        {gig.owner.emailVerified && <BadgeCheck aria-label="Email verified" className="size-3.5 text-brand-ink" />}
        {gig.publishedAt && <span>· {postedLabel(gig.publishedAt)}</span>}
      </p>
    </article>
  );
}
