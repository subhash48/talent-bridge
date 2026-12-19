import { revalidateTag } from "next/cache";

import { CMS_CACHE_TAG } from "@/lib/cms/config";
import { checkWebhook, WEBHOOK_SIGNATURE_HEADER } from "@/lib/cms/webhook";

/*
 * Sanity calls this when content is published, unpublished or deleted (a GROQ-powered webhook; see
 * docs/marketing-studio.md for its settings). A correctly signed, recent request expires the cached CMS content, so the
 * next visit to each page fetches what was just published: no commit, no deploy.
 *
 * Every page's CMS content shares one tag. A marketing site's content is small, and one tag means a page that shows an
 * FAQ or an author always updates when that FAQ or author does.
 */
export async function POST(request: Request) {
  const secret = process.env.SANITY_REVALIDATE_SECRET?.trim();
  if (!secret) return Response.json({ revalidated: false, message: "Revalidation isn't set up on this deployment." }, { status: 503 });

  const body = await request.text();
  const check = await checkWebhook(body, request.headers.get(WEBHOOK_SIGNATURE_HEADER), secret);
  if (!check.ok) return Response.json({ revalidated: false, message: "Unauthorized" }, { status: check.status });

  let type = "unknown";
  try {
    const payload = JSON.parse(body) as { _type?: unknown };
    if (typeof payload._type === "string") type = payload._type.slice(0, 64);
  } catch {
    return Response.json({ revalidated: false, message: "The body isn't JSON." }, { status: 400 });
  }

  // { expire: 0 }: the next visitor gets the new content, not one more view of the old.
  revalidateTag(CMS_CACHE_TAG, { expire: 0 });
  return Response.json({ revalidated: true, type, now: Date.now() });
}
