/*
 * What the billing API sends (backend/app/schemas/billing.py), camelCased by services/billing.ts. No card details and
 * no Stripe secrets ever reach the website: Stripe's own pages take payments.
 */

export type BillingScope = "candidate" | "workspace";
export type PlanChange = "current" | "upgrade" | "downgrade" | "switch_interval";

export type PlanOption = {
  code: string;
  name: string;
  tier: string;
  monthlyCents: number;
  annualCents: number;
  aiCredits: number;
  activeJobs: number | null;
  seats: number | null;
  change: PlanChange | null;
  free: boolean;
};

export type LimitUsage = { used: number; limit: number | null; over: boolean };

export type BillingNotice = {
  kind: string;
  message: string;
  tone: "info" | "warning" | "danger";
};

export type BillingSummary = {
  category: "candidate" | "small_business" | "recruiter";
  plan: string | null;
  planName: string | null;
  source: "subscription" | "grant" | "default" | "none";
  status: string;
  features: string[];
  credits: { allocation: number; adjustment: number; used: number; remaining: number; resetsAt: string };
  jobs: LimitUsage | null;
  seats: (LimitUsage & { members: number; invitations: number }) | null;
  subscription: {
    status: string;
    interval: "month" | "year";
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    trialEnd: string | null;
    scheduledPlan: string | null;
    scheduledChangeAt: string | null;
    graceUntil: string | null;
  } | null;
  grant: { kind: string; plan: string; endsAt: string | null } | null;
  options: PlanOption[];
  notices: BillingNotice[];
  canManage: boolean;
  paymentsEnabled: boolean;
  trialAvailable: boolean;
  enforced: boolean;
  catalogVersion: string;
};

export type Invoice = {
  number: string | null;
  created: string | null;
  status: string | null;
  amountDueCents: number;
  amountPaidCents: number;
  currency: string;
  /** Stripe's own invoice page and PDF: https links only, or null. */
  hostedInvoiceUrl: string | null;
  invoicePdf: string | null;
};

export type CreditTransaction = {
  id: string;
  kind: "usage" | "refund" | "adjustment";
  credits: number;
  action: string | null;
  actionLabel: string | null;
  reason: string;
  createdAt: string;
};

export type PortalFlow = "manage" | "payment_method" | "cancel" | "change";

// Hirvello's billing administration (platform admins).

export type CategoryMetrics = {
  category: string;
  customers: number;
  paying: number;
  trialing: number;
  granted: number;
  free: number;
  mrrCents: number;
};

export type AIUsageRow = {
  accountId: string | null;
  name: string;
  category: string | null;
  requests: number;
  credits: number;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
};

export type BillingOverview = {
  customers: number;
  activeSubscriptions: number;
  trialing: number;
  freeAccounts: number;
  grantedAccounts: number;
  pastDue: number;
  mrrCents: number;
  arrCents: number;
  byCategory: CategoryMetrics[];
  plans: { plan: string; subscriptions: number; grants: number }[];
  upgrades30d: number;
  downgrades30d: number;
  cancellations30d: number;
  failedPayments30d: number;
  trialConversions30d: number;
  trialsStarted30d: number;
  failedEvents: number;
  aiUsage: AIUsageRow[];
  aiCostMicrosMonth: number;
  paymentsEnabled: boolean;
  stripeMode: "test" | "live" | null;
  enforced: boolean;
  currency: string;
};

export type BillingCustomer = {
  accountId: string | null;
  companyId: string | null;
  userId: string | null;
  name: string;
  category: string;
  plan: string | null;
  source: string;
  status: string;
  creditsUsed: number;
  creditsTotal: number;
  periodEnd: string | null;
  hasStripeCustomer: boolean;
};

export type BillingGrant = {
  id: string;
  plan: string;
  kind: string;
  startsAt: string;
  endsAt: string | null;
  revokedAt: string | null;
  reason: string;
  active: boolean;
};

export type BillingCustomerDetail = {
  customer: BillingCustomer;
  summary: BillingSummary;
  grants: BillingGrant[];
  history: {
    kind: string;
    fromPlan: string | null;
    toPlan: string | null;
    fromStatus: string | null;
    toStatus: string | null;
    source: string;
    createdAt: string;
  }[];
  transactions: CreditTransaction[];
};

export type GrantInput = {
  companyId?: string;
  email?: string;
  plan: string;
  kind: "trial" | "promotion" | "founding" | "beta" | "admin";
  days: number | null;
  reason: string;
};

export type BillingAuditEntry = {
  action: string;
  actorRole: string;
  companyId: string | null;
  entityId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
};

export type BillingEventRow = {
  stripeEventId: string;
  type: string;
  status: string;
  attempts: number;
  error: string | null;
  receivedAt: string;
  accountId: string | null;
};
