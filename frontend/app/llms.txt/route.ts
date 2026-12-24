import { siteUrl } from "@/lib/cms/config";
import { getLlmsContent } from "@/lib/cms/content";
import { llmsText } from "@/lib/cms/llms";

/**
 * /llms.txt: the public website in brief for AI assistants (lib/cms/llms.ts). Cached with the rest of the CMS content,
 * so a publish updates it too. Not served on preview deployments, and not at all when site settings keep AI crawlers out.
 */
export async function GET() {
  const env = process.env.VERCEL_ENV;
  const body = env && env !== "production" ? null : llmsText(await getLlmsContent(), siteUrl());
  if (!body) return new Response("Not found\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" } });
}
