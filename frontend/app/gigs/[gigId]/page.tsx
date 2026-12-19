import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, Banknote, CalendarClock, Clock, MapPin, MessagesSquare, Repeat } from "lucide-react";

import { GigActions } from "@/components/gigs/GigActions";
import { buttonStyles } from "@/components/ui/Button";
import { loginPath } from "@/lib/auth";
import { getSignedInUser } from "@/lib/session";
import { getGig } from "@/services/gigs";
import { gigBudget, gigWhere } from "@/types/gigs";

type Props = { params: Promise<{ gigId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTACT = { in_app: "Hirvello messages", video_call: "A video call, arranged in Hirvello messages", phone_after_agreement: "Phone, once you've agreed terms" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { gigId } = await params;
  const gig = UUID.test(gigId) ? await getGig(gigId) : null;
  return { title: gig ? gig.title : "Request unavailable" };
}

export default async function GigPage({ params }: Props) {
  const { gigId } = await params;
  if (!UUID.test(gigId)) notFound();
  const user = await getSignedInUser();
  const candidate = user?.role === "candidate";
  const gig = await getGig(gigId, candidate);
  if (!gig) notFound();
  const budget = gigBudget(gig);
  const facts = [
    { icon: MapPin, label: "Where", value: gigWhere(gig) },
    budget && { icon: Banknote, label: "Budget", value: budget },
    { icon: Repeat, label: "How often", value: gig.recurrence === "recurring" ? (gig.sessionsPerWeek ? `${gig.sessionsPerWeek} times a week` : "Recurring") : "One-time" },
    gig.schedule && { icon: Clock, label: "When", value: gig.schedule },
    gig.duration && { icon: Clock, label: "For how long", value: gig.duration },
    gig.deadline && { icon: CalendarClock, label: "Respond by", value: new Date(gig.deadline).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" }) },
    { icon: MessagesSquare, label: "Talk through", value: CONTACT[gig.contactPreference] },
  ].filter(Boolean) as { icon: typeof MapPin; label: string; value: string }[];

  return (
    <div className="mx-auto max-w-[1100px] px-5 pt-6 pb-20 sm:px-8 sm:pt-10">
      <Link href="/gigs" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-ink"><ArrowLeft aria-hidden className="size-4" /> All gigs</Link>
      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <article className="min-w-0">
          <p className="text-[0.9375rem] font-medium text-brand-ink">{gig.categoryLabel}</p>
          <h1 className="mt-2 text-3xl leading-tight font-medium tracking-[-0.03em] text-ink sm:text-4xl">{gig.title}</h1>
          <p className="mt-3 flex items-center gap-1.5 text-sm text-charcoal">
            Posted by {gig.owner.displayName}
            {gig.owner.emailVerified && <><BadgeCheck aria-hidden className="size-4 text-brand-ink" /><span className="text-stone">email verified</span></>}
            <span className="text-stone">· on Hirvello since {new Date(gig.owner.memberSince).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
          </p>
          <dl className="sky-card mt-6 grid gap-4 rounded-[20px] p-5 sm:grid-cols-2 sm:p-6">
            {facts.map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-start gap-2.5">
                <Icon aria-hidden className="mt-0.5 size-4 text-stone" />
                <div><dt className="text-[12.5px] text-stone">{label}</dt><dd className="text-[0.9375rem] font-medium text-ink">{value}</dd></div>
              </div>
            ))}
          </dl>
          <div className="sky-card mt-6 rounded-[20px] p-5 sm:p-7">
            <h2 className="text-[1.0625rem] font-semibold text-ink">About the request</h2>
            <p className="mt-3 whitespace-pre-line text-[1rem] leading-relaxed text-charcoal">{gig.description}</p>
            {gig.skills.length > 0 && (
              <ul className="mt-5 flex flex-wrap gap-1.5">
                {gig.skills.map((skill) => <li key={skill} className="rounded-full bg-ink/[0.045] px-2.5 py-1 text-[13px] text-charcoal ring-1 ring-ink/[0.06]">{skill}</li>)}
              </ul>
            )}
          </div>
        </article>
        <aside aria-label="Respond" className="sky-card h-fit rounded-[20px] p-6 lg:sticky lg:top-24">
          {gig.isOwner ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-charcoal">This is your request{gig.status !== "published" ? ` (${gig.status.replace("_", " ")})` : ""}.</p>
              <Link href={`/candidate/gigs/${gig.id}`} className={buttonStyles({ className: "w-full" })}>Manage your request</Link>
            </div>
          ) : candidate ? (
            <GigActions gig={gig} />
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-charcoal">Sign in to respond. You&apos;ll use the same Hirvello account you apply for jobs with.</p>
              <Link href={loginPath({ audience: "candidate", next: `/gigs/${gig.id}` })} className={buttonStyles({ className: "w-full" })}>Sign in to respond</Link>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
