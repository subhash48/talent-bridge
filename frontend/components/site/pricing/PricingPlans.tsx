"use client";

import { ArrowRight, ArrowUpRight, Check, Clock3, Minus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { NEW_TAB, NEW_TAB_NOTE } from "@/components/site/nav";
import { buttonStyles } from "@/components/ui/Button";
import { Tabs, TabsContent, TabsList } from "@/components/ui/Tabs";
import { loginPath } from "@/lib/auth";
import {
  CATALOG,
  CATEGORIES,
  CATEGORY_SLUGS,
  addedFeatures,
  annualSaving,
  annualSavingPercent,
  feature,
  featuresFor,
  formatNumber,
  formatPrice,
  limitLines,
  monthlyEquivalent,
  plansFor,
  type Category,
  type CatalogPlan,
  type Interval,
} from "@/lib/billing/catalog";
import { DEMO_BOOKING_URL } from "@/lib/booking";
import { enter } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** The marketing team's words for one category (the Marketing Studio's Pricing page). Never prices. */
export type CategoryCopy = { intro?: string; basic?: string; plus?: string; pro?: string; note?: string };

/** /pricing?for=candidates: the address names the category, so a link can open on it. */
const BUILT_IN: Record<Category, Required<CategoryCopy>> = {
  candidate: {
    intro: "Finding and applying for jobs is free, always. Plans add AI help for your applications and interviews.",
    basic: "Everything you need to apply and keep track.",
    plus: "AI help with your résumé, applications and interviews.",
    pro: "The most AI help, for an active search.",
    note: "Paying never changes how employers see you: they don't know your plan, and it plays no part in how applications are reviewed.",
  },
  small_business: {
    intro: "Post a job, see who applied and hire, with Bobby doing the writing. Start free and grow when you need to.",
    basic: "One job at a time, for one person hiring.",
    plus: "A few roles at once, with a small team.",
    pro: "Busy hiring across several roles.",
    note: "Business verification is separate from your plan: every business is verified the same way, and paying doesn't skip it.",
  },
  recruiter: {
    intro: "For recruiting teams. Every workspace starts with a demo: we verify your organization and set it up with you.",
    basic: "A small team's pipeline, interviews and messages.",
    plus: "AI-assisted screening and analytics for a growing team.",
    pro: "Larger teams with many open roles.",
    note: "Plans are bought after your organization is verified and your workspace is approved. Paying never stands in for either.",
  },
};

const CTA: Record<Category, Record<string, string>> = {
  candidate: { basic: "Get started free", plus: "Upgrade to Plus", pro: "Upgrade to Pro" },
  small_business: { basic: "Start hiring free", plus: "Get Plus", pro: "Get Pro" },
  recruiter: { basic: "Book a demo", plus: "Book a demo", pro: "Book a demo" },
};

/** Where a plan's button leads. Paid plans open the billing page (after signing in), which goes on to Stripe. */
function destination(plan: CatalogPlan, interval: Interval): { href: string; external?: boolean } {
  if (plan.category === "recruiter") return { href: DEMO_BOOKING_URL, external: true };
  if (plan.monthly_cents === 0) return { href: plan.category === "candidate" ? "/signup" : "/signup/business" };
  const page = plan.category === "candidate" ? "/candidate/billing" : "/hire/billing";
  return { href: `${page}?plan=${plan.code}&interval=${interval}` };
}

/** The AI actions a category's plans spend credits on, cheapest first. */
function aiActionsFor(category: Category) {
  const prefixes = category === "candidate" ? ["candidate.", "copilot.", "gigs."] : ["recruiter.", "assistant.", "screening.", "jobs."];
  return CATALOG.ai_actions
    .filter((action) => prefixes.some((prefix) => action.key.startsWith(prefix)))
    .filter((action) => category === "recruiter" || action.key !== "screening.suggestions")
    .sort((a, b) => a.credits - b.credits || a.label.localeCompare(b.label));
}

type PricingPlansProps = {
  initialCategory: Category;
  initialInterval: Interval;
  copy?: Partial<Record<Category, CategoryCopy | undefined>>;
  comparisonTitle?: string;
  creditsTitle?: string;
  creditsIntro?: string;
};

/**
 * The pricing page's plans: one category at a time (candidates, small businesses or recruiting teams), monthly or
 * annual, three plans each with Plus set slightly apart, then the full comparison and what AI credits pay for. Every
 * price and limit comes from the catalog checkout charges; features not built yet say "Coming soon".
 */
export function PricingPlans({ initialCategory, initialInterval, copy, comparisonTitle, creditsTitle, creditsIntro }: PricingPlansProps) {
  const [category, setCategory] = useState<Category>(initialCategory);
  const [interval, setBillingInterval] = useState<Interval>(initialInterval);

  const remember = (nextCategory: Category, nextInterval: Interval) => {
    const params = new URLSearchParams(window.location.search);
    params.set("for", CATEGORY_SLUGS[nextCategory]);
    if (nextInterval === "year") params.set("billing", "annual");
    else params.delete("billing");
    window.history.replaceState(null, "", `${window.location.pathname}?${params}${window.location.hash}`);
  };

  return (
    <Tabs
      value={category}
      onValueChange={(value) => {
        setCategory(value as Category);
        remember(value as Category, interval);
      }}
      className="mt-12"
    >
      <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <TabsList label="Plans for" value={category} tabs={CATEGORIES.map(({ value, label }) => ({ value, label }))} className="md:min-w-[26rem]" />
        <IntervalSwitch
          value={interval}
          onChange={(value) => {
            setBillingInterval(value);
            remember(category, value);
          }}
        />
      </div>

      {CATEGORIES.map(({ value }) => {
        const words = { ...BUILT_IN[value], ...definedOnly(copy?.[value]) };
        return (
          // Every category stays in the page (hidden when not chosen), so search engines and assistants read all nine plans.
          <TabsContent key={value} value={value} forceMount className="mt-8 data-[state=inactive]:hidden">
            <p className="max-w-[62ch] text-[1rem] leading-relaxed text-pretty text-charcoal">{words.intro}</p>
            {/* The plans come in with the page, one after another, and again each time their category is chosen (an
                entrance replays when its hidden panel is shown). */}
            <ul className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3" aria-label={`${CATEGORIES.find((c) => c.value === value)?.label} plans`}>
              {plansFor(value).map((plan, index) => (
                <PlanCard key={plan.code} plan={plan} interval={interval} description={words[plan.tier]} index={index} />
              ))}
            </ul>
            <p className="mt-6 max-w-[70ch] text-[0.875rem] leading-relaxed text-stone">{words.note}</p>
            {value === "recruiter" && (
              <p className="mt-3 text-[0.875rem] text-stone">
                Existing customer?{" "}
                <Link href={loginPath({ audience: "recruiter" })} className="font-medium text-brand-ink underline-offset-4 hover:underline">
                  Sign in
                </Link>{" "}
                to manage your plan from your workspace.
              </p>
            )}
            <Comparison category={value} title={comparisonTitle} />
            <Credits category={value} title={creditsTitle} intro={creditsIntro} />
          </TabsContent>
        );
      })}
    </Tabs>
  );
}

function definedOnly(copy: CategoryCopy | undefined): CategoryCopy {
  return Object.fromEntries(Object.entries(copy ?? {}).filter(([, text]) => typeof text === "string" && text.trim())) as CategoryCopy;
}

function IntervalSwitch({ value, onChange }: { value: Interval; onChange: (value: Interval) => void }) {
  const options: { value: Interval; label: string }[] = [
    { value: "month", label: "Monthly" },
    { value: "year", label: "Annual" },
  ];
  return (
    <div role="radiogroup" aria-label="Billing period" className="flex items-center gap-3">
      {/* Two equal halves, with one thumb that slides to the chosen period. */}
      <div className="relative grid grid-cols-2 rounded-full bg-ink/[0.05] p-1 ring-1 ring-ink/[0.06]">
        <span
          aria-hidden
          className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-surface-raised shadow-sm ring-1 ring-ink/[0.08] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: value === "year" ? "translateX(100%)" : undefined }}
        />
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                onChange(value === "month" ? "year" : "month");
                (event.currentTarget.parentElement?.querySelector(`[aria-checked="false"]`) as HTMLButtonElement | null)?.focus();
              }
            }}
            tabIndex={value === option.value ? 0 : -1}
            className={cn(
              "relative rounded-full px-4 py-1.5 text-[0.875rem] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2",
              value === option.value ? "text-ink" : "text-stone hover:text-ink",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <span className="rounded-full bg-accent-soft px-2.5 py-1 text-[0.8125rem] font-medium text-brand-ink">
        Annual: 2 months free
        <span className="sr-only"> (save {annualSavingPercent()}%)</span>
      </span>
    </div>
  );
}

function PlanCard({ plan, interval, description, index }: { plan: CatalogPlan; interval: Interval; description: string; index: number }) {
  const featured = plan.tier === "plus";
  const free = plan.monthly_cents === 0;
  const target = destination(plan, interval);
  const added = addedFeatures(plan);
  const below = plan.tier === "basic" ? null : plan.tier === "plus" ? "Basic" : "Plus";
  const action = CTA[plan.category][plan.tier];
  const button = buttonStyles({ variant: featured ? "primary" : "secondary", size: "lg", className: "group mt-7 w-full" });
  return (
    <li
      {...enter("rise", 3 + index)}
      className={cn(
        "sky-card relative flex flex-col rounded-[1.5rem] p-6 sm:p-7",
        featured && "bg-surface-raised ring-1 ring-brand/30 lg:-my-3 lg:py-10",
      )}
      aria-label={`${plan.name}${featured ? ", recommended" : ""}`}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[1.25rem] leading-snug font-medium tracking-[-0.02em] text-ink">{plan.name}</h3>
        {featured && (
          <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[0.75rem] font-medium tracking-wide text-brand-ink ring-1 ring-brand/15">
            Recommended
          </span>
        )}
      </div>
      <p className="mt-1 min-h-[2.75em] text-[0.875rem] leading-snug text-stone">{description}</p>

      <div className="mt-5">
        {free ? (
          <p className="flex items-baseline gap-2">
            <span className="text-[2.5rem] leading-none font-normal tracking-[-0.04em] text-ink">Free</span>
            <span className="text-[0.875rem] text-stone">no card needed</span>
          </p>
        ) : (
          <>
            <p className="flex items-baseline gap-1.5">
              {/* A new period's price settles in (globals.css: price-figure). */}
              <span key={interval} className="price-figure text-[2.5rem] leading-none font-normal tracking-[-0.04em] text-ink tabular-nums">
                {formatPrice(monthlyEquivalent(plan, interval))}
              </span>
              <span className="text-[0.875rem] text-stone">/ month</span>
            </p>
            <p className="mt-2 text-[0.8125rem] text-stone tabular-nums">
              {interval === "year"
                ? `${formatPrice(plan.annual_cents)} billed yearly, saving ${formatPrice(annualSaving(plan))}`
                : `Billed monthly, or ${formatPrice(plan.annual_cents)} a year`}
            </p>
          </>
        )}
      </div>

      <ul className="mt-5 flex flex-col gap-1.5 border-y border-ink/[0.08] py-4 text-[0.875rem] font-medium text-ink" aria-label="Limits">
        {limitLines(plan).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <p className="mt-4 text-[0.8125rem] font-medium text-stone">{below ? `Everything in ${below}, plus:` : "Includes:"}</p>
      <ul className="mt-2.5 flex flex-col gap-2.5 text-[0.875rem] leading-snug text-charcoal">
        {added.map((key) => {
          const item = feature(key);
          const planned = item.availability === "planned";
          return (
            <li key={key} className={cn("flex gap-2.5", planned && "text-stone")}>
              {planned ? (
                <Clock3 aria-hidden className="mt-0.5 size-4 shrink-0 text-faint" strokeWidth={2} />
              ) : (
                <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-ink" strokeWidth={2.25} />
              )}
              <span>
                {item.label}
                {planned && <span className="ml-1.5 text-[0.75rem] font-medium whitespace-nowrap text-faint">Coming soon</span>}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="mt-auto">
        {target.external ? (
          <a href={target.href} {...NEW_TAB} className={button}>
            {action}
            <ArrowUpRight aria-hidden />
            <span className="sr-only">{NEW_TAB_NOTE}</span>
          </a>
        ) : (
          <Link href={target.href} className={button}>
            {action}
            <ArrowRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>
    </li>
  );
}

function Comparison({ category, title }: { category: Category; title?: string }) {
  const plans = plansFor(category);
  const seatLabel = category === "recruiter" ? "Recruiter seats" : "Team members";
  const limits: { label: string; value: (plan: CatalogPlan) => string | null }[] = [
    { label: "AI credits a month", value: (plan) => formatNumber(plan.limits.ai_credits) },
    { label: "Active jobs", value: (plan) => (plan.limits.active_jobs === null ? null : formatNumber(plan.limits.active_jobs)) },
    { label: seatLabel, value: (plan) => (plan.limits.seats === null ? null : formatNumber(plan.limits.seats)) },
  ];
  const rows = limits.filter((row) => plans.some((plan) => row.value(plan) !== null));
  return (
    <section aria-labelledby={`compare-${category}`} className="mt-16">
      <h2 id={`compare-${category}`} className="text-[1.5rem] leading-snug font-normal tracking-[-0.03em] text-ink">
        {title || "Compare plans"}
      </h2>
      <div className="mt-5 overflow-x-auto rounded-[1.25rem] ring-1 ring-ink/[0.08]">
        <table className="w-full min-w-[36rem] border-collapse text-left text-[0.875rem]">
          <caption className="sr-only">What each {CATEGORIES.find((c) => c.value === category)?.label.toLowerCase()} plan includes</caption>
          <thead>
            <tr className="bg-ink/[0.03]">
              <th scope="col" className="w-[40%] px-4 py-3 font-medium text-stone">
                <span className="sr-only">Feature</span>
              </th>
              {plans.map((plan) => (
                <th key={plan.code} scope="col" className={cn("px-4 py-3 text-center font-medium text-ink", plan.tier === "plus" && "bg-brand-soft")}>
                  {plan.name}
                  <span className="block text-[0.75rem] font-normal text-stone tabular-nums">
                    {plan.monthly_cents === 0 ? "Free" : `${formatPrice(plan.monthly_cents)} / month`}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-ink/[0.07]">
                <th scope="row" className="px-4 py-3 font-medium text-ink">
                  {row.label}
                </th>
                {plans.map((plan) => (
                  <td key={plan.code} className={cn("px-4 py-3 text-center text-ink tabular-nums", plan.tier === "plus" && "bg-brand-soft")}>
                    {row.value(plan) ?? "–"}
                  </td>
                ))}
              </tr>
            ))}
            {featuresFor(category).map((key) => {
              const item = feature(key);
              return (
                <tr key={key} className="border-t border-ink/[0.07]">
                  <th scope="row" className="px-4 py-3 font-normal text-charcoal">
                    {item.label}
                    {item.detail && <span className="mt-0.5 block text-[0.8125rem] text-stone">{item.detail}</span>}
                  </th>
                  {plans.map((plan) => (
                    <td key={plan.code} className={cn("px-4 py-3 text-center", plan.tier === "plus" && "bg-brand-soft")}>
                      <Included included={plan.features.includes(key)} planned={item.availability === "planned"} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Included({ included, planned }: { included: boolean; planned: boolean }) {
  if (!included) {
    return (
      <>
        <Minus aria-hidden className="mx-auto size-4 text-line" />
        <span className="sr-only">Not included</span>
      </>
    );
  }
  if (planned) return <span className="text-[0.75rem] font-medium text-faint">Coming soon</span>;
  return (
    <>
      <Check aria-hidden className="mx-auto size-4 text-brand-ink" strokeWidth={2.25} />
      <span className="sr-only">Included</span>
    </>
  );
}

function Credits({ category, title, intro }: { category: Category; title?: string; intro?: string }) {
  const actions = aiActionsFor(category);
  return (
    <section aria-labelledby={`credits-${category}`} className="mt-16 grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
      <div>
        <h2 id={`credits-${category}`} className="text-[1.5rem] leading-snug font-normal tracking-[-0.03em] text-ink">
          {title || "What AI credits pay for"}
        </h2>
        <p className="mt-3 max-w-[44ch] text-[0.9375rem] leading-relaxed text-stone">
          {intro ||
            "Each AI request uses a few credits, by how much work it is. Credits renew on the 1st of every month. If they run out, AI features give their standard answers until then: there's never an extra charge."}
        </p>
      </div>
      <ul className="divide-y divide-ink/[0.07] border-y border-ink/[0.07]">
        {actions.map((action) => (
          <li key={action.key} className="flex items-baseline justify-between gap-6 py-3 text-[0.9375rem]">
            <span className="text-charcoal">{action.label}</span>
            <span className="shrink-0 text-ink tabular-nums">
              {action.credits} credit{action.credits === 1 ? "" : "s"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
