import { decodeSignatureHeader, isValidSignature } from "@sanity/webhook";

/*
 * Checks a publish webhook from Sanity (app/api/revalidate/route.ts). Sanity signs each request body with the secret
 * set on the webhook (HMAC-SHA256 over "<timestamp>.<body>", header sanity-webhook-signature). A request passes only
 * when that signature matches and was made in the last five minutes, so a captured request can't be replayed later.
 */

export const WEBHOOK_SIGNATURE_HEADER = "sanity-webhook-signature";
export const WEBHOOK_MAX_AGE_MS = 5 * 60 * 1000;
export const WEBHOOK_MAX_BODY_BYTES = 64 * 1024;

export type WebhookCheck = { ok: true } | { ok: false; status: 401 | 413; reason: string };

export async function checkWebhook(body: string, signature: string | null, secret: string, now = Date.now()): Promise<WebhookCheck> {
  if (body.length > WEBHOOK_MAX_BODY_BYTES) return { ok: false, status: 413, reason: "body too large" };
  if (!signature) return { ok: false, status: 401, reason: "missing signature" };
  let timestamp: number;
  try {
    timestamp = decodeSignatureHeader(signature).timestamp;
  } catch {
    return { ok: false, status: 401, reason: "malformed signature" };
  }
  if (!Number.isFinite(timestamp) || Math.abs(now - timestamp) > WEBHOOK_MAX_AGE_MS) return { ok: false, status: 401, reason: "stale signature" };
  try {
    return (await isValidSignature(body, signature, secret)) ? { ok: true } : { ok: false, status: 401, reason: "invalid signature" };
  } catch {
    return { ok: false, status: 401, reason: "invalid signature" };
  }
}
