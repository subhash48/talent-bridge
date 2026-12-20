import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Plus, Search } from "lucide-react";

import { GigCard } from "@/components/gigs/GigCard";
import { EmptyState } from "@/components/shared/EmptyState";
import { AccentText } from "@/components/site/AccentText";
import { Eyebrow } from "@/components/site/SectionIntro";
import { buttonStyles } from "@/components/ui/Button";
import { loginPath } from "@/lib/auth";
import { getSignedInUser } from "@/lib/session";
import { errorMessage } from "@/services/api";
import { findGigs, gigSearch, parseGigQuery } from "@/services/gigs";
import { GIG_CATEGORIES, type GigQuery } from "@/types/gigs";

export const metadata: Metadata = { title: "Find gigs" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function toParams(raw: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item);
  }
  return params;
}

const field = "h-11 w-full rounded-[12px] border border-ink/12 bg-overlay px-3.5 text-[0.9375rem] text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

// Hirvello Gigs: services and short-term work people need from each other. The board's state is its URL, rendered fresh
// on the server. Signed in, requests from anyone you've blocked (or who blocked you) aren't shown.
export default async function GigsPage({ searchParams }: Props) {
  const query = parseGigQuery(toParams(await searchParams));
  const user = await getSignedInUser();
  const signedIn = user?.role === "candidate";
  const result = await findGigs(query, signedIn).then(
    (page) => ({ page }),
    (error: unknown) => ({ error: errorMessage(error) }),
  );
  const pages = "page" in result ? Math.max(1, Math.ceil(result.page.total / result.page.limit)) : 1;
  const at = (page: number) => {
    const search = gigSearch({ ...query, page } satisfies GigQuery);
    return search ? `/gigs?${search}` : "/gigs";
  };
  const postHref = signedIn ? "/candidate/gigs/new" : loginPath({ audience: "candidate", next: "/candidate/gigs/new" });

  return (
    <div className="mx-auto w-full max-w-[1200px] px-5 pb-20 sm:px-8">
      <header className="mx-auto max-w-[880px] pt-6 text-center sm:pt-10">
        <Eyebrow className="justify-center">Hirvello Gigs</Eyebrow>
        <h1 className="mt-5 text-[clamp(2.25rem,4.6vw,3.75rem)] leading-[1.03] font-normal tracking-[-0.04em] text-balance text-ink">
          <AccentText text="Help people need, from people like you." accent="from people like you." />
        </h1>
        <p className="mx-auto mt-4 max-w-[600px] text-[1.0625rem] leading-relaxed text-pretty text-charcoal">
          Tutoring, coaching, design, editing and more, posted by people on Hirvello. Respond with your account; no employer setup needed.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href={postHref} className={buttonStyles({ size: "lg" })}><Plus aria-hidden /> Post a request</Link>
          <Link href="/jobs" className={buttonStyles({ variant: "secondary", size: "lg" })}>Looking for a job? Find jobs <ArrowRight aria-hidden /></Link>
        </div>
      </header>

      <form action="/gigs" className="sky-card mx-auto mt-10 grid max-w-[1000px] gap-3 rounded-[24px] p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto] lg:items-end">
        <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          What
          <input name="q" defaultValue={query.q} maxLength={100} placeholder="e.g. Python, logo, Spanish" className={field} />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          Category
          <select name="category" defaultValue={query.category ?? ""} className={field}>
            <option value="">Any</option>
            {GIG_CATEGORIES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          Where
          <select name="mode" defaultValue={query.mode ?? ""} className={field}>
            <option value="">Remote or in person</option>
            <option value="remote">Remote</option>
            <option value="in_person">In person</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          How often
          <select name="recurrence" defaultValue={query.recurrence ?? ""} className={field}>
            <option value="">Any</option>
            <option value="one_time">One-time</option>
            <option value="recurring">Recurring</option>
          </select>
        </label>
        <button type="submit" className={buttonStyles({ size: "lg", className: "w-full lg:w-auto" })}><Search aria-hidden /> Search</button>
        <details className="sm:col-span-2 lg:col-span-5">
          <summary className="cursor-pointer text-[13px] font-medium text-brand-ink">More filters</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
              Town or area
              <input name="location" defaultValue={query.location} maxLength={100} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-[13px] font-medium text-ink">
              Budget at least
              <input name="budget" inputMode="numeric" pattern="[0-9]*" defaultValue={query.budgetMin} className={field} />
            </label>
          </div>
        </details>
      </form>

      <div className="mt-10">
        {"error" in result ? (
          <EmptyState title="Gigs can't load right now" description={result.error} />
        ) : result.page.items.length === 0 ? (
          <EmptyState icon={Search} title="No requests match" description="Try fewer filters, or post a request of your own." action={<Link href={postHref} className={buttonStyles()}>Post a request</Link>} />
        ) : (
          <>
            <p aria-live="polite" className="mb-4 text-[0.9375rem] text-charcoal"><span className="font-semibold text-ink">{result.page.total}</span> request{result.page.total === 1 ? "" : "s"}</p>
            <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {result.page.items.map((gig) => (
                <li key={gig.id} className="relative min-w-0"><GigCard gig={gig} /></li>
              ))}
            </ul>
            {pages > 1 && (
              <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-3">
                {query.page > 1 && <Link href={at(query.page - 1)} className={buttonStyles({ variant: "secondary" })}>Previous</Link>}
                <span className="text-[13px] text-stone">Page {query.page} of {pages}</span>
                {query.page < pages && <Link href={at(query.page + 1)} className={buttonStyles({ variant: "secondary" })}>Next</Link>}
              </nav>
            )}
          </>
        )}
        <p className="mx-auto mt-10 max-w-2xl text-center text-[12.5px] text-stone">
          Hirvello Gigs connects people. It doesn&apos;t handle payments, check backgrounds or settle disputes, so agree terms clearly and
          keep personal details private until you&apos;re comfortable. Requests involving children aren&apos;t available yet.
        </p>
      </div>
    </div>
  );
}
