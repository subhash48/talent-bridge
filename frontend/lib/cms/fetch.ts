import "server-only";

import { draftMode } from "next/headers";

import { previewClient, publishedClient } from "@/lib/cms/client";
import { CMS_CACHE_TAG, CMS_REVALIDATE_SECONDS } from "@/lib/cms/config";

/** Whether this request is an editor's preview (draft mode, switched on by app/api/draft-mode/enable). */
export async function isPreview(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    // Outside a request (generateStaticParams, the build): never a preview.
    return false;
  }
}

/**
 * Runs one query against the Marketing Studio's dataset and returns its result, or null when there is nothing to show:
 * the CMS isn't configured, the document doesn't exist, or Sanity can't be reached. Every caller has its built-in
 * copy to fall back on, so a CMS outage never breaks a page, it only shows the copy the page shipped with.
 *
 * Published content is cached (tagged CMS_CACHE_TAG) until a publish webhook expires it, or for CMS_REVALIDATE_SECONDS
 * at most. A preview reads drafts with the server-side token on every request and caches nothing.
 */
export async function cmsFetch<T>(query: string, params: Record<string, unknown> = {}, label = "content"): Promise<T | null> {
  const preview = await isPreview();
  const client = preview ? previewClient : publishedClient;
  if (!client) return null;
  const allParams = query.includes("$preview") ? { ...params, preview } : params;
  try {
    const result = preview
      ? await client.fetch<T>(query, allParams, { cache: "no-store" })
      : await client.fetch<T>(query, allParams, { next: { revalidate: CMS_REVALIDATE_SECONDS, tags: [CMS_CACHE_TAG] } });
    return result ?? null;
  } catch (error) {
    // The message only: a request error can carry headers, and this log must never hold the token.
    const reason = error instanceof Error ? error.message.slice(0, 200) : "unknown error";
    console.error(`[cms] ${label} could not be loaded, showing the built-in copy: ${reason}`);
    return null;
  }
}
