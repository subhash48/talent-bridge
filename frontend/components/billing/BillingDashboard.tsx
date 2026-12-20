"use client";

import { AlertTriangle, ArrowUpRight, CircleCheck, CreditCard, Info, Receipt, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toaster";
import { formatNumber, formatPrice, type Interval } from "@/lib/billing/catalog";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api";
import {
  getBillingSummary,
  getCreditHistory,
  getInvoices,
  isStripeUrl,
  openPortal,
  startCheckout,
  startTrial,
} from "@/services/billing";
import type { BillingScope, BillingSummary, CreditTransaction, Invoice, PlanOption, PortalFlow } from "@/types/billing";

const LIVE = new Set(["trialing", "active", "past_due", "unpaid", "incomplete", "paused"]);
const PRICING_FOR = { candidate: "candidates", small_business: "small-businesses", recruiter: "recruiters" } as const;

function longDate(value: string | null | undefined): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(value));
}

/** What the plan is, in words: where it comes from and its state. */
function planState(summary: BillingSummary): string {
  const sub = summary.subscription;
  if (summary.source === "none") return "No plan yet";
  if (summary.source === "grant" && summary.grant) {
    const until = longDate(summary.grant.endsAt);
    const what = summary.grant.kind === "trial" ? "Free trial" : summary.grant.kind === "founding" ? "Founding customer plan" : "Complimentary plan";
    return until ? `${what}, until ${until}` : what;
  }
  if (summary.source === "default") return summary.category === "candidate" || summary.category === "small_business" ? "Free plan" : "No plan";
  if (!sub) return "Paid plan";
  const period = sub.interval === "year" ? "Billed yearly" : "Billed monthly";
  if (sub.status === "trialing") return `Trial, billing starts ${longDate(sub.trialEnd) ?? "soon"}`;
  if (sub.cancelAtPeriodEnd) return `${period}, ends ${longDate(sub.currentPeriodEnd) ?? "at the end of the period"}`;
  if (sub.status === "past_due") return "Payment overdue";
  return `${period}, renews ${longDate(sub.currentPeriodEnd) ?? "automatically"}`;
}

const TONES = {
  info: { box: "bg-accent-soft/60 text-charcoal ring-brand/10", icon: Info, iconClass: "text-brand-ink" },
  warning: { box: "bg-amber-100/60 text-charcoal ring-amber-700/15 dark:bg-amber-400/10", icon: AlertTriangle, iconClass: "text-amber-700 dark:text-amber-300" },
  danger: { box: "bg-red-100/60 text-charcoal ring-red-700/15 dark:bg-red-400/10", icon: AlertTriangle, iconClass: "text-red-700 dark:text-red-300" },
} as const;

function Notice({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  const style = TONES[tone];
  const Icon = style.icon;
  return (
    <p role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-3 rounded-[0.875rem] px-4 py-3 text-[0.875rem] leading-relaxed ring-1", style.box)}>
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", style.iconClass)} />
      <span>{children}</span>
    </p>
  );
}

function Meter({ label, used, limit, detail }: { label: string; used: number; limit: number | null; detail?: string }) {
  const share = limit ? Math.min(used / limit, 1) : 0;
  const over = limit !== null && used > limit;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
        <span className="font-medium text-ink">{label}</span>
        <span className={cn("tabular-nums", over ? "font-medium text-red-700 dark:text-red-300" : "text-stone")}>
          {formatNumber(used)} {limit === null ? "" : `of ${formatNumber(limit)}`}
        </span>
      </div>
      {limit !== null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/[0.07]"
        >
          <div className={cn("h-full rounded-full", over ? "bg-red-600" : share > 0.9 ? "bg-amber-600" : "bg-brand")} style={{ width: `${share * 100}%` }} />
        </div>
      )}
      {detail && <p className="mt-1.5 text-[0.8125rem] text-stone">{detail}</p>}
    </div>
  );
}

type Props = { scope: BillingScope; initial: BillingSummary | null; initialError?: string };

/**
 * A plan and its billing: what it is and where it comes from, what's used of it, the other plans, and (for whoever may
 * manage it: the candidate, or a workspace's admins) buying, changing, cancelling and invoices. Every payment happens on
 * Stripe's pages; the plan changes when Stripe confirms it to Hirvello, so after Checkout this page checks back a few
 * times. Limits and features are enforced by the API, not here.
 */
export function BillingDashboard({ scope, initial, initialError }: Props) {
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const [summary, setSummary] = useState<BillingSummary | null>(initial);
  const [error, setError] = useState<string | undefined>(initialError);
  const [busy, setBusy] = useState<string | null>(null);
  const [interval, setBillingInterval] = useState<Interval>(
    params.get("interval") === "year" || initial?.subscription?.interval === "year" ? "year" : "month",
  );
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [credits, setCredits] = useState<CreditTransaction[] | null>(null);
  const wanted = params.get("plan");
  const returned = params.get("checkout") ?? params.get("portal") ?? params.get("change");
  const startedWith = useRef(initial?.plan ?? null);

  const refresh = useCallback(async () => {
    try {
      const next = await getBillingSummary(scope);
      setSummary(next);
      setError(undefined);
      return next;
    } catch (failure) {
      setError(errorMessage(failure));
      return null;
    }
  }, [scope]);

  // Back from Checkout: Stripe tells Hirvello within seconds, so check a few times until the plan shows.
  useEffect(() => {
    if (params.get("checkout") !== "success" && params.get("change") !== "done") return;
    let tries = 0;
    const timer = window.setInterval(async () => {
      tries += 1;
      const next = await refresh();
      if (tries >= 8 || (next && next.plan !== startedWith.current)) window.clearInterval(timer);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [params, refresh]);

  const canManage = summary?.canManage ?? false;
  useEffect(() => {
    if (!canManage) return;
    getInvoices(scope).then(setInvoices, () => setInvoices([]));
    getCreditHistory(scope).then(setCredits, () => setCredits([]));
  }, [scope, canManage]);

  if (!summary) {
    return (
      <Card className="mt-2">
        <p className="text-[0.9375rem] text-ink">We couldn&apos;t load your plan.</p>
        {error && <p className="mt-1 text-[0.875rem] text-stone">{error}</p>}
        <Button className="mt-4" variant="secondary" onClick={() => void refresh()}>
          Try again
        </Button>
      </Card>
    );
  }

  const sub = summary.subscription;
  const live = !!sub && LIVE.has(sub.status);
  const paymentsOn = summary.paymentsEnabled;

  async function go(label: string, action: () => Promise<string>) {
    setBusy(label);
    try {
      const url = await action();
      if (!isStripeUrl(url)) throw new Error("The payment page's address wasn't Stripe's.");
      window.location.assign(url);
    } catch (failure) {
      toast({ title: "Couldn't open the payment page", description: errorMessage(failure), tone: "error" });
      setBusy(null);
    }
  }

  const portal = (flow: PortalFlow, plan?: string) => go(`${flow}:${plan ?? ""}`, () => openPortal(scope, flow, plan, interval));

  async function trial(plan: PlanOption) {
    setBusy(`trial:${plan.code}`);
    try {
      setSummary(await startTrial(scope, plan.code));
      toast({ title: `Your ${plan.name} trial has started`, description: "No card needed. It ends by itself; nothing is charged.", tone: "success" });
      router.refresh();
    } catch (failure) {
      toast({ title: "Couldn't start the trial", description: errorMessage(failure), tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  function optionAction(option: PlanOption) {
    const sameInterval = !sub || sub.interval === interval;
    if (option.change === "current" && (sameInterval || option.free)) return <span className="text-[0.875rem] font-medium text-brand-ink">Your plan</span>;
    if (!canManage || !paymentsOn) return null;
    if (option.free) {
      return live && !sub?.cancelAtPeriodEnd ? (
        <Button size="sm" variant="ghost" loading={busy === "cancel:"} onClick={() => void portal("cancel")}>
          Move to {option.name}
        </Button>
      ) : null;
    }
    if (live) {
      const label = option.change === "current" ? `Switch to ${interval === "year" ? "annual" : "monthly"}` : `Switch to ${option.name}`;
      return (
        <Button size="sm" variant={option.change === "upgrade" ? "primary" : "secondary"} loading={busy === `change:${option.code}`} onClick={() => void portal("change", option.code)}>
          {label}
        </Button>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={option.tier === "plus" || option.code === wanted ? "primary" : "secondary"}
          loading={busy === `checkout:${option.code}`}
          onClick={() => void go(`checkout:${option.code}`, () => startCheckout(scope, option.code, interval))}
        >
          Choose {option.name}
        </Button>
        {summary?.trialAvailable && (
          <Button size="sm" variant="ghost" loading={busy === `trial:${option.code}`} onClick={() => void trial(option)}>
            Try it free
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {returned === "success" && (
        <Notice tone="info">Thanks. Stripe has your payment; your plan updates here as soon as Stripe confirms it, usually within seconds.</Notice>
      )}
      {returned === "cancelled" && <Notice tone="info">Checkout was cancelled. Nothing was charged.</Notice>}
      {summary.notices.map((notice) => (
        <Notice key={notice.kind} tone={notice.tone}>
          {notice.message}
        </Notice>
      ))}
      {error && <Notice tone="warning">{error}</Notice>}

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[0.8125rem] font-medium tracking-wide text-stone uppercase">Current plan</p>
            <h2 className="mt-1 text-[1.5rem] leading-tight font-semibold tracking-tight text-ink">{summary.planName ?? "No plan"}</h2>
            <p className="mt-1 text-[0.875rem] text-stone">{planState(summary)}</p>
          </div>
          {canManage && paymentsOn && live && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={busy === "manage:"} onClick={() => void portal("manage")}>
                <CreditCard aria-hidden /> Manage subscription
              </Button>
              <Button size="sm" variant="ghost" loading={busy === "payment_method:"} onClick={() => void portal("payment_method")}>
                Update payment method
              </Button>
              {!sub?.cancelAtPeriodEnd && (
                <Button size="sm" variant="ghost" loading={busy === "cancel:"} onClick={() => void portal("cancel")}>
                  Cancel plan
                </Button>
              )}
            </div>
          )}
        </div>
        {summary.source === "none" && (
          <p className="mt-4 max-w-[62ch] text-[0.875rem] leading-relaxed text-charcoal">
            Everything already in your workspace stays available. A plan adds active jobs, recruiter seats and AI credits.
          </p>
        )}
        {!canManage && (
          <p className="mt-4 text-[0.875rem] text-stone">Only your workspace&apos;s admins can change its plan or see its invoices.</p>
        )}
        {canManage && !paymentsOn && (
          <p className="mt-4 text-[0.875rem] text-stone">Payments aren&apos;t open yet. Your plan stays as it is, and nothing is charged.</p>
        )}

        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Meter
            label="AI credits this month"
            used={summary.credits.used}
            limit={summary.credits.allocation + summary.credits.adjustment}
            detail={`${formatNumber(summary.credits.remaining)} left · renew ${longDate(summary.credits.resetsAt)}`}
          />
          {summary.jobs && <Meter label="Active jobs" used={summary.jobs.used} limit={summary.jobs.limit} />}
          {summary.seats && (
            <Meter
              label={summary.category === "recruiter" ? "Recruiter seats" : "Team members"}
              used={summary.seats.used}
              limit={summary.seats.limit}
              detail={summary.seats.invitations ? `${summary.seats.members} people and ${summary.seats.invitations} open invitation${summary.seats.invitations === 1 ? "" : "s"}` : undefined}
            />
          )}
        </div>
      </Card>

      <section aria-labelledby="plans-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="plans-title" className="text-[1.125rem] font-semibold tracking-tight text-ink">
              Plans
            </h2>
            <Link href={`/pricing?for=${PRICING_FOR[summary.category]}`} className="text-[0.875rem] text-brand-ink underline-offset-4 hover:underline">
              Compare everything each plan includes
            </Link>
          </div>
          <div role="radiogroup" aria-label="Billing period" className="flex rounded-full bg-ink/[0.05] p-1 ring-1 ring-ink/[0.06]">
            {(["month", "year"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={interval === value}
                onClick={() => setBillingInterval(value)}
                className={cn(
                  "rounded-full px-3.5 py-1 text-[0.8125rem] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
                  interval === value ? "bg-surface-raised text-ink shadow-sm ring-1 ring-ink/[0.08]" : "text-stone hover:text-ink",
                )}
              >
                {value === "month" ? "Monthly" : "Annual · 2 months free"}
              </button>
            ))}
          </div>
        </div>
        <ul className="mt-4 grid gap-4 md:grid-cols-3">
          {summary.options.map((option) => {
            const price = interval === "year" ? Math.round(option.annualCents / 12) : option.monthlyCents;
            return (
              <li
                key={option.code}
                className={cn(
                  "flex flex-col rounded-[1rem] border bg-surface/70 p-4",
                  option.change === "current" ? "border-brand/40 ring-1 ring-brand/20" : "border-border/70",
                  option.code === wanted && option.change !== "current" && "ring-2 ring-brand/50",
                )}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-[1rem] font-semibold text-ink">{option.name}</h3>
                  {option.change === "current" && <CircleCheck aria-label="Your plan" className="size-4 text-brand-ink" />}
                </div>
                <p className="mt-1 text-[1.25rem] font-medium text-ink tabular-nums">
                  {option.free ? "Free" : formatPrice(price)}
                  {!option.free && <span className="text-[0.8125rem] font-normal text-stone"> / month</span>}
                </p>
                {!option.free && interval === "year" && (
                  <p className="text-[0.75rem] text-stone tabular-nums">{formatPrice(option.annualCents)} billed yearly</p>
                )}
                <ul className="mt-3 flex flex-col gap-1 text-[0.8125rem] text-charcoal">
                  <li>{formatNumber(option.aiCredits)} AI credits a month</li>
                  {option.activeJobs !== null && <li>{formatNumber(option.activeJobs)} active jobs</li>}
                  {option.seats !== null && <li>{formatNumber(option.seats)} {summary.category === "recruiter" ? "seats" : "team members"}</li>}
                </ul>
                <div className="mt-auto pt-4">{optionAction(option)}</div>
              </li>
            );
          })}
        </ul>
        {live && canManage && paymentsOn && (
          <p className="mt-3 text-[0.8125rem] text-stone">
            Upgrades apply straight away; you pay the difference for the rest of the period. Downgrades and cancelling apply when the period ends. Nothing is deleted.
          </p>
        )}
      </section>

      {canManage && (
        <section aria-labelledby="invoices-title">
          <h2 id="invoices-title" className="flex items-center gap-2 text-[1.125rem] font-semibold tracking-tight text-ink">
            <Receipt aria-hidden className="size-4 text-stone" /> Invoices
          </h2>
          {invoices === null ? (
            <p className="mt-2 text-[0.875rem] text-stone">Loading…</p>
          ) : invoices.length === 0 ? (
            <p className="mt-2 text-[0.875rem] text-stone">No invoices yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border/70 rounded-[1rem] border border-border/70 bg-surface/60">
              {invoices.map((invoice, index) => (
                <li key={invoice.number ?? index} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[0.875rem]">
                  <span className="text-ink">{longDate(invoice.created) ?? "—"}</span>
                  <span className="text-stone">{invoice.number ?? "Draft"}</span>
                  <span className="text-ink tabular-nums">{formatPrice(invoice.amountDueCents, invoice.currency)}</span>
                  <span className="text-stone capitalize">{invoice.status}</span>
                  {invoice.hostedInvoiceUrl && (
                    <a href={invoice.hostedInvoiceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline">
                      View <ArrowUpRight aria-hidden className="size-3.5" />
                      <span className="sr-only"> invoice (opens in a new tab)</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {canManage && (
        <section aria-labelledby="credits-title">
          <h2 id="credits-title" className="flex items-center gap-2 text-[1.125rem] font-semibold tracking-tight text-ink">
            <Sparkles aria-hidden className="size-4 text-stone" /> AI credit history
          </h2>
          {credits === null ? (
            <p className="mt-2 text-[0.875rem] text-stone">Loading…</p>
          ) : credits.length === 0 ? (
            <p className="mt-2 text-[0.875rem] text-stone">No AI credits used this month.</p>
          ) : (
            <ul className="mt-3 divide-y divide-border/70 rounded-[1rem] border border-border/70 bg-surface/60">
              {credits.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[0.875rem]">
                  <span className="min-w-0 truncate text-charcoal">
                    {item.kind === "adjustment" ? `Adjusted by Hirvello${item.reason ? `: ${item.reason}` : ""}` : item.kind === "refund" ? `Refunded: ${item.actionLabel ?? "AI request"}` : (item.actionLabel ?? "AI request")}
                  </span>
                  <span className="flex shrink-0 items-center gap-4">
                    <span className="text-[0.8125rem] text-stone">{longDate(item.createdAt)}</span>
                    <span className={cn("w-14 text-right tabular-nums", item.credits > 0 ? "text-brand-ink" : "text-ink")}>
                      {item.credits > 0 ? `+${item.credits}` : item.credits}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p className="text-[0.8125rem] text-stone">
        Payments are handled by Stripe. Hirvello never sees or stores your card details.
      </p>
    </div>
  );
}
