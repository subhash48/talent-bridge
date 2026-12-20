"use client";

import { AlertTriangle, BadgePercent, CreditCard, History, RefreshCw, Search, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { CATALOG, CATEGORIES, formatNumber, formatPrice, planByCode } from "@/lib/billing/catalog";
import { formatDate, formatDateTime } from "@/lib/format";
import { errorMessage } from "@/services/api";
import {
  adjustCredits,
  createGrant,
  getBillingAudit,
  getBillingCustomer,
  getBillingCustomers,
  getBillingOverview,
  getFailedBillingEvents,
  getPaymentProblems,
  reconcileBilling,
  revokeGrant,
} from "@/services/billing";
import type {
  BillingAuditEntry,
  BillingCustomer,
  BillingCustomerDetail,
  BillingEventRow,
  BillingOverview,
  GrantInput,
} from "@/types/billing";

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((item) => [item.value, item.label]));
const PAID_PLANS = CATALOG.plans.filter((plan) => plan.monthly_cents > 0);

function planName(code: string | null): string {
  if (!code) return "No plan";
  const plan = planByCode(code);
  return plan ? `${CATEGORY_LABEL[plan.category] ?? plan.category} ${plan.name}` : code;
}

function dollars(cents: number): string {
  return formatPrice(cents);
}

function Section({ title, icon, children, action }: { title: string; icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-mist/60 px-4 py-3">
      <dt className="text-xs text-stone">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">{value}</dd>
      {hint && <dd className="text-xs text-faint">{hint}</dd>}
    </div>
  );
}

/**
 * Hirvello's billing administration. Every figure comes from the API, which counts it from Stripe-verified
 * subscriptions and Hirvello's own grants (MRR is list price, before discounts and tax). Grants and credit adjustments
 * are audited; nothing here charges anyone or touches Stripe except "Reconcile", which only reads from it.
 */
export function AdminBilling() {
  const [refresh, setRefresh] = useState(0);
  const reload = useCallback(() => setRefresh((count) => count + 1), []);
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[1.75rem] leading-tight font-normal tracking-[-0.03em] text-ink">Billing</h1>
        <p className="mt-1 text-sm text-stone">
          Subscriptions, grants and AI credits. Figures come from verified Stripe data and Hirvello&apos;s own grants.
        </p>
      </div>
      <Overview refresh={refresh} onReconciled={reload} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Customers refresh={refresh} selected={selected} onSelect={setSelected} />
        {selected ? (
          <CustomerPanel key={`${selected}-${refresh}`} accountId={selected} onChanged={reload} />
        ) : (
          <Card className="flex items-center justify-center p-10 text-sm text-stone">Choose a customer to see their plan, grants and credits.</Card>
        )}
      </div>
      <GrantForm onCreated={reload} />
      <Problems refresh={refresh} onSelect={setSelected} />
      <BillingAudit refresh={refresh} />
    </div>
  );
}

function Overview({ refresh, onReconciled }: { refresh: number; onReconciled: () => void }) {
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const [reconciled, setReconciled] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getBillingOverview()
      .then((data) => live && setOverview(data))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [refresh]);

  async function reconcile() {
    setReconciling(true);
    setError(null);
    try {
      const result = await reconcileBilling();
      setReconciled(
        `Checked ${result.accounts} accounts: ${result.synced} synced, ${result.refused} refused, ${result.failed} failed.`,
      );
      onReconciled();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setReconciling(false);
    }
  }

  if (!overview) {
    return <Card className="p-6 text-sm text-stone">{error ?? "Loading…"}</Card>;
  }

  const stripe = overview.paymentsEnabled ? `Stripe ${overview.stripeMode} mode` : "Payments off";
  return (
    <Section
      title="Overview"
      icon={<CreditCard aria-hidden className="size-4" />}
      action={
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-brand-soft px-2.5 py-1 font-medium text-brand-ink" data-testid="stripe-mode">
            {stripe}
          </span>
          <span className="rounded-full bg-ink/[0.05] px-2.5 py-1 font-medium text-charcoal">
            {overview.enforced ? "Limits enforced" : "Limits shown, not enforced"}
          </span>
          <Button size="sm" variant="secondary" disabled={!overview.paymentsEnabled || reconciling} onClick={() => void reconcile()}>
            <RefreshCw aria-hidden className="size-3.5" /> {reconciling ? "Reconciling…" : "Reconcile with Stripe"}
          </Button>
        </div>
      }
    >
      {error && <p className="text-sm text-danger">{error}</p>}
      {reconciled && <p className="text-sm text-success">{reconciled}</p>}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="billing-metrics">
        <Metric label="Monthly recurring revenue" value={dollars(overview.mrrCents)} hint="List price, before discounts and tax" />
        <Metric label="Annual run rate" value={dollars(overview.arrCents)} />
        <Metric label="Paying subscriptions" value={formatNumber(overview.activeSubscriptions)} />
        <Metric label="Past due" value={formatNumber(overview.pastDue)} />
        <Metric label="Trialing" value={formatNumber(overview.trialing)} />
        <Metric label="On a grant" value={formatNumber(overview.grantedAccounts)} />
        <Metric label="Free" value={formatNumber(overview.freeAccounts)} />
        <Metric label="Customers" value={formatNumber(overview.customers)} />
      </dl>
      <div>
        <h3 className="mb-2 text-xs font-medium text-stone">Last 30 days</h3>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Metric label="Upgrades" value={formatNumber(overview.upgrades30d)} />
          <Metric label="Downgrades" value={formatNumber(overview.downgrades30d)} />
          <Metric label="Cancellations" value={formatNumber(overview.cancellations30d)} />
          <Metric label="Failed payments" value={formatNumber(overview.failedPayments30d)} />
          <Metric label="Trials started" value={formatNumber(overview.trialsStarted30d)} />
          <Metric label="Trials converted" value={formatNumber(overview.trialConversions30d)} />
        </dl>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm" data-testid="billing-categories">
          <thead className="text-xs text-stone">
            <tr>
              <th className="py-2 pr-3 font-medium">Category</th>
              <th className="py-2 pr-3 font-medium">Customers</th>
              <th className="py-2 pr-3 font-medium">Paying</th>
              <th className="py-2 pr-3 font-medium">Trialing</th>
              <th className="py-2 pr-3 font-medium">Granted</th>
              <th className="py-2 pr-3 font-medium">Free</th>
              <th className="py-2 font-medium">MRR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70 tabular-nums">
            {overview.byCategory.map((row) => (
              <tr key={row.category}>
                <td className="py-2 pr-3 font-medium text-ink">{CATEGORY_LABEL[row.category] ?? row.category}</td>
                <td className="py-2 pr-3">{formatNumber(row.customers)}</td>
                <td className="py-2 pr-3">{formatNumber(row.paying)}</td>
                <td className="py-2 pr-3">{formatNumber(row.trialing)}</td>
                <td className="py-2 pr-3">{formatNumber(row.granted)}</td>
                <td className="py-2 pr-3">{formatNumber(row.free)}</td>
                <td className="py-2">{dollars(row.mrrCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-stone">
          <Sparkles aria-hidden className="size-3.5" /> AI use this month · estimated provider cost {dollars(Math.round(overview.aiCostMicrosMonth / 10_000))}
        </h3>
        {overview.aiUsage.length === 0 ? (
          <p className="text-sm text-stone">No AI requests this month.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm" data-testid="ai-usage">
              <thead className="text-xs text-stone">
                <tr>
                  <th className="py-2 pr-3 font-medium">Customer</th>
                  <th className="py-2 pr-3 font-medium">Requests</th>
                  <th className="py-2 pr-3 font-medium">Credits</th>
                  <th className="py-2 pr-3 font-medium">Tokens (in / out)</th>
                  <th className="py-2 font-medium">Est. cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70 tabular-nums">
                {overview.aiUsage.map((row) => (
                  <tr key={row.accountId ?? row.name}>
                    <td className="py-2 pr-3 font-medium text-ink">{row.name}</td>
                    <td className="py-2 pr-3">{formatNumber(row.requests)}</td>
                    <td className="py-2 pr-3">{formatNumber(row.credits)}</td>
                    <td className="py-2 pr-3">
                      {formatNumber(row.inputTokens)} / {formatNumber(row.outputTokens)}
                    </td>
                    <td className="py-2">{dollars(Math.round(row.costMicros / 10_000))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Section>
  );
}

function CustomerLine({ customer }: { customer: BillingCustomer }) {
  return (
    <>
      <span className="flex items-center justify-between gap-3">
        <span className="truncate text-sm font-semibold text-ink">{customer.name}</span>
        <span className="shrink-0 rounded-full bg-ink/[0.05] px-2 py-0.5 text-xs text-charcoal">{customer.status.replace("_", " ")}</span>
      </span>
      <span className="text-xs text-stone">
        {planName(customer.plan)} · {customer.source}
        {customer.creditsTotal > 0 && ` · ${formatNumber(customer.creditsUsed)} of ${formatNumber(customer.creditsTotal)} credits`}
      </span>
    </>
  );
}

function Customers({ refresh, selected, onSelect }: { refresh: number; selected: string | null; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [submitted, setSubmitted] = useState({ query: "", category: "" });
  const [customers, setCustomers] = useState<BillingCustomer[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getBillingCustomers(submitted.query, submitted.category)
      .then((list) => live && setCustomers(list))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [submitted, refresh]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted({ query: query.trim(), category });
  }

  return (
    <Card className="flex flex-col gap-3 p-0 sm:p-0">
      <form onSubmit={search} className="flex flex-wrap items-end gap-2 px-4 pt-4 sm:px-5" role="search">
        <label className="sr-only" htmlFor="billing-search">
          Search customers
        </label>
        <Input
          id="billing-search"
          className="min-w-0 flex-1"
          placeholder="Company or candidate email"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <label className="sr-only" htmlFor="billing-category">
          Category
        </label>
        <Select id="billing-category" className="w-auto" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Everyone</option>
          {CATEGORIES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" variant="secondary">
          <Search aria-hidden className="size-3.5" /> Search
        </Button>
      </form>
      {error && <p className="px-4 text-sm text-danger sm:px-5">{error}</p>}
      {customers === null ? (
        <p className="px-4 pb-4 text-sm text-stone sm:px-5">Loading…</p>
      ) : customers.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-stone sm:px-5">Nobody matches.</p>
      ) : (
        <ul className="max-h-[32rem] divide-y divide-border/70 overflow-y-auto border-t border-border/70" data-testid="billing-customers">
          {customers.map((customer) => (
            <li key={customer.accountId ?? `${customer.companyId}-${customer.userId}`}>
              {customer.accountId ? (
                <button
                  type="button"
                  onClick={() => onSelect(customer.accountId!)}
                  aria-current={selected === customer.accountId || undefined}
                  className="flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-muted aria-[current]:bg-brand-soft/60 sm:px-5"
                >
                  <CustomerLine customer={customer} />
                </button>
              ) : (
                <div className="flex flex-col gap-1 px-4 py-3 sm:px-5" title="No billing activity yet">
                  <CustomerLine customer={customer} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function CustomerPanel({ accountId, onChanged }: { accountId: string; onChanged: () => void }) {
  const [detail, setDetail] = useState<BillingCustomerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [credits, setCredits] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    let live = true;
    getBillingCustomer(accountId)
      .then((data) => live && setDetail(data))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [accountId]);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number.parseInt(credits, 10);
    if (!Number.isFinite(amount) || amount === 0 || reason.trim().length < 3) return;
    void act(() => adjustCredits(accountId, amount, reason.trim()));
  }

  if (!detail) {
    return <Card className="p-6 text-sm text-stone">{error ?? "Loading…"}</Card>;
  }

  const { customer, summary } = detail;
  return (
    <div className="flex flex-col gap-6" data-testid="billing-customer">
      <Section title={customer.name} icon={<CreditCard aria-hidden className="size-4" />}>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs text-stone">Plan</dt>
            <dd className="text-ink">{planName(customer.plan)}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone">Status · source</dt>
            <dd className="text-ink">
              {customer.status.replace("_", " ")} · {customer.source}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-stone">AI credits this month</dt>
            <dd className="tabular-nums text-ink">
              {formatNumber(summary.credits.used)} used of {formatNumber(summary.credits.allocation + summary.credits.adjustment)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-stone">Current period ends</dt>
            <dd className="text-ink">{customer.periodEnd ? formatDate(customer.periodEnd) : "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone">Stripe customer</dt>
            <dd className="text-ink">{customer.hasStripeCustomer ? "Yes" : "No"}</dd>
          </div>
        </dl>
        <form onSubmit={adjust} className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:items-end" data-testid="credit-adjustment">
          <Field label="Credits (+/−)" htmlFor="adjust-credits">
            <Input id="adjust-credits" inputMode="numeric" pattern="-?[0-9]+" value={credits} onChange={(event) => setCredits(event.target.value)} />
          </Field>
          <Field label="Reason" htmlFor="adjust-reason">
            <Input id="adjust-reason" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
          <Button type="submit" size="sm" disabled={busy || !credits.trim() || reason.trim().length < 3}>
            Adjust credits
          </Button>
        </form>
        {error && <p className="text-sm text-danger">{error}</p>}
      </Section>

      <Section title="Grants" icon={<BadgePercent aria-hidden className="size-4" />}>
        {detail.grants.length === 0 ? (
          <p className="text-sm text-stone">No grants.</p>
        ) : (
          <ul className="divide-y divide-border/70" data-testid="billing-grants">
            {detail.grants.map((grant) => (
              <li key={grant.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span>
                  <span className="font-medium text-ink">{planName(grant.plan)}</span>
                  <span className="text-stone">
                    {" "}
                    · {grant.kind} · {formatDate(grant.startsAt)} to {grant.endsAt ? formatDate(grant.endsAt) : "until revoked"}
                  </span>
                  {grant.revokedAt && <span className="text-danger"> · revoked</span>}
                  {grant.reason && <span className="block text-xs text-faint">{grant.reason}</span>}
                </span>
                {grant.active && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => revokeGrant(grant.id))}>
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="History" icon={<History aria-hidden className="size-4" />}>
        {detail.history.length === 0 && detail.transactions.length === 0 ? (
          <p className="text-sm text-stone">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-border/70 text-sm">
            {detail.history.map((item, index) => (
              <li key={`h${index}`} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="text-ink">
                  {item.kind.replaceAll("_", " ")}
                  {item.toPlan && <span className="text-stone"> · {item.fromPlan ? planName(item.fromPlan) : "Default plan"} → {planName(item.toPlan)}</span>}
                  <span className="text-faint"> · {item.source}</span>
                </span>
                <span className="text-stone">{formatDateTime(item.createdAt)}</span>
              </li>
            ))}
            {detail.transactions.map((item) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="text-ink">
                  {item.credits > 0 ? "+" : ""}
                  {formatNumber(item.credits)} credits · {item.actionLabel ?? item.kind}
                  {item.reason && <span className="text-faint"> · {item.reason}</span>}
                </span>
                <span className="text-stone">{formatDateTime(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function GrantForm({ onCreated }: { onCreated: () => void }) {
  const [target, setTarget] = useState<"company" | "candidate">("company");
  const [who, setWho] = useState("");
  const [plan, setPlan] = useState(PAID_PLANS[0]?.code ?? "");
  const [kind, setKind] = useState<GrantInput["kind"]>("founding");
  const [days, setDays] = useState("90");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const plans = PAID_PLANS.filter((item) => (target === "candidate" ? item.category === "candidate" : item.category !== "candidate"));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      const length = days.trim() ? Number.parseInt(days, 10) : null;
      const grant = await createGrant({
        ...(target === "company" ? { companyId: who.trim() } : { email: who.trim() }),
        plan,
        kind,
        days: length,
        reason: reason.trim(),
      });
      setMessage({ ok: true, text: `Granted ${planName(grant.plan)}${grant.endsAt ? ` until ${formatDate(grant.endsAt)}` : " until revoked"}.` });
      setWho("");
      setReason("");
      onCreated();
    } catch (cause) {
      setMessage({ ok: false, text: errorMessage(cause) });
    } finally {
      setPending(false);
    }
  }

  return (
    <Section title="Grant a plan without payment" icon={<BadgePercent aria-hidden className="size-4" />}>
      <p className="text-sm text-stone">
        For founding customers, beta testers and trials. No card, no charge; it ends on its own. Verification and approval still apply.
      </p>
      <form onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="grant-form">
        <Field label="Who" htmlFor="grant-target">
          <Select
            id="grant-target"
            value={target}
            onChange={(event) => {
              const next = event.target.value as "company" | "candidate";
              setTarget(next);
              setPlan(PAID_PLANS.find((item) => (next === "candidate" ? item.category === "candidate" : item.category !== "candidate"))?.code ?? "");
            }}
          >
            <option value="company">A business or recruiting team</option>
            <option value="candidate">A candidate</option>
          </Select>
        </Field>
        <Field label={target === "company" ? "Organization id" : "Candidate's email"} htmlFor="grant-who">
          <Input id="grant-who" required type={target === "candidate" ? "email" : "text"} value={who} onChange={(event) => setWho(event.target.value)} />
        </Field>
        <Field label="Plan" htmlFor="grant-plan">
          <Select id="grant-plan" value={plan} onChange={(event) => setPlan(event.target.value)}>
            {plans.map((item) => (
              <option key={item.code} value={item.code}>
                {planName(item.code)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Kind" htmlFor="grant-kind">
          <Select id="grant-kind" value={kind} onChange={(event) => setKind(event.target.value as GrantInput["kind"])}>
            <option value="founding">Founding customer</option>
            <option value="beta">Beta</option>
            <option value="trial">Trial</option>
            <option value="promotion">Promotion</option>
            <option value="admin">Other</option>
          </Select>
        </Field>
        <Field label="Days (empty: until revoked)" htmlFor="grant-days">
          <Input id="grant-days" inputMode="numeric" pattern="[0-9]*" value={days} onChange={(event) => setDays(event.target.value)} />
        </Field>
        <Field label="Reason" htmlFor="grant-reason">
          <Input id="grant-reason" required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
        {message && <p className={`text-sm sm:col-span-3 ${message.ok ? "text-success" : "text-danger"}`}>{message.text}</p>}
        <div className="sm:col-span-3">
          <Button type="submit" disabled={pending || !who.trim() || reason.trim().length < 3}>
            {pending ? "Granting…" : "Grant plan"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function Problems({ refresh, onSelect }: { refresh: number; onSelect: (id: string) => void }) {
  const [customers, setCustomers] = useState<BillingCustomer[] | null>(null);
  const [events, setEvents] = useState<BillingEventRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([getPaymentProblems(), getFailedBillingEvents()])
      .then(([problems, failed]) => {
        if (!live) return;
        setCustomers(problems);
        setEvents(failed);
      })
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [refresh]);

  return (
    <Section title="Needs attention" icon={<AlertTriangle aria-hidden className="size-4" />}>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-medium text-stone">Payments past due or unpaid</h3>
          {customers === null ? (
            <p className="text-sm text-stone">Loading…</p>
          ) : customers.length === 0 ? (
            <p className="text-sm text-stone">None.</p>
          ) : (
            <ul className="divide-y divide-border/70" data-testid="payment-problems">
              {customers.map((customer) => (
                <li key={customer.accountId ?? customer.name}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-1 py-2 text-left hover:text-brand-ink"
                    onClick={() => customer.accountId && onSelect(customer.accountId)}
                  >
                    <CustomerLine customer={customer} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-xs font-medium text-stone">Stripe events that failed to process</h3>
          {events === null ? (
            <p className="text-sm text-stone">Loading…</p>
          ) : events.length === 0 ? (
            <p className="text-sm text-stone">None.</p>
          ) : (
            <ul className="divide-y divide-border/70 text-sm" data-testid="failed-events">
              {events.map((event) => (
                <li key={event.stripeEventId} className="py-2">
                  <span className="font-medium text-ink">{event.type}</span>
                  <span className="text-stone">
                    {" "}
                    · {event.status} · {event.attempts} {event.attempts === 1 ? "attempt" : "attempts"} · {formatDateTime(event.receivedAt)}
                  </span>
                  {event.error && <span className="block font-mono text-xs text-faint">{event.error}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Section>
  );
}

function BillingAudit({ refresh }: { refresh: number }) {
  const [entries, setEntries] = useState<BillingAuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getBillingAudit()
      .then((list) => live && setEntries(list))
      .catch((cause: unknown) => live && setError(errorMessage(cause)));
    return () => {
      live = false;
    };
  }, [refresh]);

  return (
    <Section title="Billing audit trail" icon={<History aria-hidden className="size-4" />}>
      {error && <p className="text-sm text-danger">{error}</p>}
      {entries === null ? (
        <p className="text-sm text-stone">Loading…</p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-stone">Nothing yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="billing-audit">
            <thead className="text-xs text-stone">
              <tr>
                <th className="py-2 pr-3 font-medium">When</th>
                <th className="py-2 pr-3 font-medium">What</th>
                <th className="py-2 pr-3 font-medium">Who</th>
                <th className="py-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {entries.map((entry, index) => (
                <tr key={`${entry.createdAt}-${index}`}>
                  <td className="py-2 pr-3 whitespace-nowrap text-stone">{formatDateTime(entry.createdAt)}</td>
                  <td className="py-2 pr-3 font-medium text-ink">{entry.action}</td>
                  <td className="py-2 pr-3 text-charcoal">{entry.actorRole}</td>
                  <td className="py-2 font-mono text-xs text-stone">{Object.keys(entry.details).length ? JSON.stringify(entry.details) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
