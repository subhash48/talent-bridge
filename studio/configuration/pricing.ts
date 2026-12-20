/*
 * The Pricing page's rule: its words are the marketing team's, its numbers are not. Prices, plan limits, AI credits and
 * Stripe's prices come from Hirvello's billing catalog (backend/app/billing/catalog.py), the one checkout charges, so the
 * page can never promise a price that differs from the one paid. A field that states an amount is refused.
 */

const PATTERNS = [
  /[$€£¥]\s?\d/, // $9.99, € 29
  /\d\s?(?:usd|eur|gbp|dollars?|euros?|pounds?)\b/i, // 29 USD, 49 dollars
  /\b(?:usd|eur|gbp)\s?\d/i, // USD 49
  /\b\d+[.,]\d{2}\b/, // 9.99, 19,99
  /\b\d+\s?(?:\/|per)\s?(?:mo|month|yr|year|annum)\b/i, // 29/mo, 79 per month
];

/** Whether a line of copy states a price or an amount of money. */
export function statesAPrice(text: string | undefined | null): boolean {
  return !!text && PATTERNS.some((pattern) => pattern.test(text));
}

export const PRICE_MESSAGE =
  "Prices come from Hirvello's billing catalog, so the page always shows what checkout charges. Describe the plan without amounts.";
