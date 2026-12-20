import catalogJson from "@/lib/billing/catalog.json" with { type: "json" };

/*
 * Hirvello's plans and prices, as the pricing page and the billing pages show them. catalog.json is generated from the
 * backend's catalog (backend/app/billing/catalog.py, `python -m app.db.billing catalog --out ...`), the same one checkout
 * charges, and a backend test fails if they differ: prices are never typed into the website or the Marketing Studio.
 */

export type Category = "candidate" | "small_business" | "recruiter";
export type Interval = "month" | "year";
export type Tier = "basic" | "plus" | "pro";

export type CatalogFeature = { label: string; availability: "available" | "planned"; detail: string };
export type CatalogPlan = {
  code: string;
  category: Category;
  tier: Tier;
  name: string;
  monthly_cents: number;
  annual_cents: number;
  limits: { ai_credits: number; active_jobs: number | null; seats: number | null };
  features: string[];
};
export type Catalog = {
  version: string;
  currency: string;
  annual_months: number;
  categories: Category[];
  features: Record<string, CatalogFeature>;
  plans: CatalogPlan[];
  ai_actions: { key: string; label: string; credits: number; feature: string | null }[];
};

export const CATALOG = catalogJson as Catalog;

export const CATEGORIES: { value: Category; label: string; who: string }[] = [
  { value: "candidate", label: "Candidates", who: "For people looking for work." },
  { value: "small_business", label: "Small businesses", who: "For shops, restaurants and other small employers." },
  { value: "recruiter", label: "Recruiting teams", who: "For recruiters and growing companies." },
];

export function isCategory(value: unknown): value is Category {
  return value === "candidate" || value === "small_business" || value === "recruiter";
}

/** The category's name in an address (/pricing?for=small-businesses). Shared by server pages and client components. */
export const CATEGORY_SLUGS: Record<Category, string> = {
  candidate: "candidates",
  small_business: "small-businesses",
  recruiter: "recruiters",
};

export function categoryFromSlug(slug: string | undefined): Category {
  const found = (Object.entries(CATEGORY_SLUGS) as [Category, string][]).find(([, value]) => value === slug);
  return found ? found[0] : "candidate";
}

export function plansFor(category: Category): CatalogPlan[] {
  return CATALOG.plans.filter((plan) => plan.category === category);
}

export function planByCode(code: string | null | undefined): CatalogPlan | undefined {
  return CATALOG.plans.find((plan) => plan.code === code);
}

export function feature(key: string): CatalogFeature {
  return CATALOG.features[key] ?? { label: key, availability: "planned", detail: "" };
}

/** Every feature any plan of the category has, in catalog order: the comparison table's rows. */
export function featuresFor(category: Category): string[] {
  const seen = new Set<string>();
  for (const plan of plansFor(category)) for (const key of plan.features) seen.add(key);
  return [...seen];
}

/** The features a plan adds over the tier below it (Plus: "Everything in Basic, plus…"). */
export function addedFeatures(plan: CatalogPlan): string[] {
  const plans = plansFor(plan.category);
  const below = plans[plans.findIndex((p) => p.code === plan.code) - 1];
  return below ? plan.features.filter((key) => !below.features.includes(key)) : plan.features;
}

/** $9.99, $29, $1,999: cents shown only when there are some. */
export function formatPrice(cents: number, currency = CATALOG.currency): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

/** What the plan costs per month on this interval (annual: a twelfth of the year's price), in cents. */
export function monthlyEquivalent(plan: CatalogPlan, interval: Interval): number {
  return interval === "year" ? Math.round(plan.annual_cents / 12) : plan.monthly_cents;
}

/** The annual saving, as a whole percentage: ten months' payments for twelve. */
export function annualSavingPercent(): number {
  return Math.round((1 - CATALOG.annual_months / 12) * 100);
}

/** The year's saving on a plan, in cents. */
export function annualSaving(plan: CatalogPlan): number {
  return plan.monthly_cents * 12 - plan.annual_cents;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

/** The plan's limits as short lines, for its card. */
export function limitLines(plan: CatalogPlan): string[] {
  const { ai_credits: credits, active_jobs: jobs, seats } = plan.limits;
  const lines = [`${formatNumber(credits)} AI credits a month`];
  if (jobs !== null) lines.push(`${formatNumber(jobs)} active job${jobs === 1 ? "" : "s"}`);
  if (seats !== null) lines.push(`${formatNumber(seats)} ${plan.category === "recruiter" ? "recruiter seat" : "team member"}${seats === 1 ? "" : "s"}`);
  return lines;
}
