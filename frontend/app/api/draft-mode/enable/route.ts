import { validatePreviewUrl } from "@sanity/preview-url-secret";
import { draftMode } from "next/headers";
import { redirect } from "next/navigation";

import { previewClient } from "@/lib/cms/client";
import { safeRedirectPath } from "@/lib/cms/shape";

/*
 * Switches on preview mode (drafts instead of published content) for an editor, then opens the page they're previewing.
 *
 * Only the Marketing Studio can make a working link: its Presentation tool, used by someone signed in to the Studio
 * with access to drafts, stores a random secret in the dataset (valid for an hour) and puts it in this link.
 * validatePreviewUrl looks that secret up with the server's read token; an unknown or expired one gets a 401 and no
 * preview. The preview itself lives in Next's draft-mode cookie (__prerender_bypass, httpOnly, regenerated each build).
 */
export async function GET(request: Request) {
  if (!previewClient) return new Response("Preview isn't set up on this deployment.", { status: 404 });

  let result: Awaited<ReturnType<typeof validatePreviewUrl>>;
  try {
    result = await validatePreviewUrl(previewClient, request.url);
  } catch {
    return new Response("The preview couldn't be checked just now. Open it from the Studio again.", { status: 503 });
  }
  if (!result.isValid) return new Response("This preview link isn't valid or has expired. Open the preview from the Studio again.", { status: 401 });

  (await draftMode()).enable();
  redirect(safeRedirectPath(result.redirectTo));
}
