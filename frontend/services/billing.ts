import { CATALOG, plansFor, type Interval } from "@/lib/billing/catalog";
import { camelize, snakeize } from "@/lib/case";
import { USE_MOCK_API, apiFetch } from "@/services/api";
import type {
  BillingAuditEntry,
  BillingCustomer,
  BillingCustomerDetail,
  BillingEventRow,
  BillingGrant,
  BillingOverview,
  BillingScope,
  BillingSummary,
  CreditTransaction,
  GrantInput,
  Invoice,
  PortalFlow,
} from "@/types/billing";

/*
 * Plans and billing (backend/app/api/billing.py). The candidate's own plan is /candidate/billing; a workspace's is
 * /workspace/billing (every member sees it, its admins change it). Buying, changing and cancelling happen on Stripe's
 * pages: these calls return their addresses, and the plan changes when Stripe confirms it to the backend.
 */

const BASE: Record<BillingScope, string> = { candidate: "/candidate/billing", workspace: "/workspace/billing" };
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(snakeize(body)) });

export async function getBillingSummary(scope: BillingScope): Promise<BillingSummary> {
  if (USE_MOCK_API) return mockSummary(scope);
  return camelize(await apiFetch(BASE[scope]));
}

export async function getInvoices(scope: BillingScope): Promise<Invoice[]> {
  if (USE_MOCK_API) return [];
  return camelize(await apiFetch(`${BASE[scope]}/invoices`));
}

export async function getCreditHistory(scope: BillingScope): Promise<CreditTransaction[]> {
  if (USE_MOCK_API) return [];
  return camelize(await apiFetch(`${BASE[scope]}/credits`));
}

/** Stripe Checkout's address for a first paid plan. */
export async function startCheckout(scope: BillingScope, plan: string, interval: Interval): Promise<string> {
  const { url } = await apiFetch<{ url: string }>(`${BASE[scope]}/checkout`, post({ plan, interval }));
  return url;
}

/** A page of Stripe's customer portal: everything, the payment method, cancelling, or confirming a plan change. */
export async function openPortal(scope: BillingScope, flow: PortalFlow, plan?: string, interval?: Interval): Promise<string> {
  const { url } = await apiFetch<{ url: string }>(`${BASE[scope]}/portal`, post({ flow, plan, interval }));
  return url;
}

export async function startTrial(scope: BillingScope, plan: string): Promise<BillingSummary> {
  return camelize(await apiFetch(`${BASE[scope]}/trial`, post({ plan })));
}

/** Only Stripe's own pages: a redirect anywhere else is refused. */
export function isStripeUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && (hostname === "stripe.com" || hostname.endsWith(".stripe.com"));
  } catch {
    return false;
  }
}

// Hirvello's billing administration (/admin, platform admins only).

export async function getBillingOverview(): Promise<BillingOverview> {
  return camelize(await apiFetch("/admin/billing/overview"));
}

export async function getBillingCustomers(query = "", category = ""): Promise<BillingCustomer[]> {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (category) params.set("category", category);
  const suffix = params.size ? `?${params}` : "";
  return camelize(await apiFetch(`/admin/billing/customers${suffix}`));
}

export async function getBillingCustomer(accountId: string): Promise<BillingCustomerDetail> {
  return camelize(await apiFetch(`/admin/billing/customers/${encodeURIComponent(accountId)}`));
}

export async function createGrant(input: GrantInput): Promise<BillingGrant> {
  return camelize(await apiFetch("/admin/billing/grants", post(input)));
}

export async function revokeGrant(grantId: string): Promise<BillingGrant> {
  return camelize(await apiFetch(`/admin/billing/grants/${encodeURIComponent(grantId)}/revoke`, { method: "POST" }));
}

export async function adjustCredits(accountId: string, credits: number, reason: string): Promise<BillingCustomer> {
  return camelize(await apiFetch(`/admin/billing/customers/${encodeURIComponent(accountId)}/credits`, post({ credits, reason })));
}

export async function getPaymentProblems(): Promise<BillingCustomer[]> {
  return camelize(await apiFetch("/admin/billing/payment-problems"));
}

export async function getFailedBillingEvents(): Promise<BillingEventRow[]> {
  return camelize(await apiFetch("/admin/billing/events"));
}

export async function getBillingAudit(): Promise<BillingAuditEntry[]> {
  return camelize(await apiFetch("/admin/billing/audit"));
}

export async function reconcileBilling(): Promise<{ accounts: number; synced: number; refused: number; failed: number }> {
  return apiFetch("/admin/billing/reconcile", { method: "POST" });
}

/** For the in-browser mock API: the free plan, with payments off. */
function mockSummary(scope: BillingScope): BillingSummary {
  const category = scope === "candidate" ? "candidate" : "small_business";
  const plans = plansFor(category);
  const [basic] = plans;
  return {
    category,
    plan: basic.code,
    planName: basic.name,
    source: "default",
    status: "free",
    features: basic.features,
    credits: { allocation: basic.limits.ai_credits, adjustment: 0, used: 0, remaining: basic.limits.ai_credits, resetsAt: new Date().toISOString() },
    jobs: basic.limits.active_jobs === null ? null : { used: 0, limit: basic.limits.active_jobs, over: false },
    seats: basic.limits.seats === null ? null : { used: 1, limit: basic.limits.seats, over: false, members: 1, invitations: 0 },
    subscription: null,
    grant: null,
    options: plans.map((plan, index) => ({
      code: plan.code,
      name: plan.name,
      tier: plan.tier,
      monthlyCents: plan.monthly_cents,
      annualCents: plan.annual_cents,
      aiCredits: plan.limits.ai_credits,
      activeJobs: plan.limits.active_jobs,
      seats: plan.limits.seats,
      change: index === 0 ? "current" : "upgrade",
      free: plan.monthly_cents === 0,
    })),
    notices: [],
    canManage: true,
    paymentsEnabled: false,
    trialAvailable: false,
    enforced: false,
    catalogVersion: CATALOG.version,
  };
}
