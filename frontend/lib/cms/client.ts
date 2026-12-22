import "server-only";

import { createClient, type SanityClient } from "@sanity/client";

import { SANITY_API_VERSION, cmsConfig } from "@/lib/cms/config";

/*
 * The Sanity clients, server-side only ("server-only" makes a client-component import fail the build).
 *
 * - publishedClient reads published content, through Sanity's CDN. It sends the read token only when one is set,
 *   which a private dataset needs; a public dataset serves published documents without one. Drafts are never in its
 *   results: the perspective is pinned to "published".
 * - previewClient reads drafts, for preview mode only. It always sends the token (drafts are private) and skips the CDN.
 *   Its strings carry the markers the Studio's Preview uses to make text clickable (stega, below).
 */

const READ_TOKEN = process.env.SANITY_API_READ_TOKEN?.trim() || undefined;

function base(): SanityClient | null {
  if (!cmsConfig.configured) return null;
  return createClient({
    projectId: cmsConfig.projectId,
    dataset: cmsConfig.dataset,
    apiVersion: SANITY_API_VERSION,
    ...(cmsConfig.apiHost ? { apiHost: cmsConfig.apiHost, useProjectHostname: false } : {}),
    useCdn: true,
    perspective: "published",
    stega: false,
  });
}

const root = base();

export const publishedClient: SanityClient | null = root && (READ_TOKEN ? root.withConfig({ token: READ_TOKEN }) : root);

/*
 * In preview, strings carry Sanity's invisible "stega" markers, so the Studio's Preview can outline each piece of text
 * and open its field on click. Never on published content. Settings that aren't shown as text (design tokens, section
 * appearance, links) are left unmarked, and the helpers in lib/cms/shape.ts clean anything compared or validated.
 */
const UNMARKED = new Set(["appearance", "design", "designSettings", "navigation", "robots", "redirects", "destination", "page", "align", "background", "spacing", "width", "kind", "style"]);

export const previewClient: SanityClient | null =
  root && READ_TOKEN
    ? root.withConfig({
        token: READ_TOKEN,
        useCdn: false,
        perspective: "drafts",
        stega: {
          enabled: true,
          studioUrl: cmsConfig.studioUrl,
          filter: (props) => props.filterDefault(props) && !props.sourcePath.some((segment) => typeof segment === "string" && UNMARKED.has(segment)),
        },
      })
    : null;
