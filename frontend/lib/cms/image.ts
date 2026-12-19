import { createImageUrlBuilder } from "@sanity/image-url";

import { cmsConfig } from "@/lib/cms/config";
import type { CmsImage } from "@/lib/cms/types";

/*
 * Picture addresses for images uploaded to the Marketing Studio, served by Sanity's image CDN (cdn.sanity.io, allowed
 * in next.config.ts). The editor's crop and hotspot are applied, and the format follows the browser (auto=format).
 */

const builder = cmsConfig.configured ? createImageUrlBuilder({ projectId: cmsConfig.projectId, dataset: cmsConfig.dataset }) : null;

/** A usable image: an uploaded asset and the alternative text the Studio requires. */
export function hasImage(image: CmsImage | null | undefined): image is CmsImage & { alt: string } {
  return Boolean(builder && (image?.asset?._id || image?.asset?._ref) && image?.alt?.trim());
}

/** The image's CDN address at this size (cropped to it when both sides are given), or null if there is no image. */
export function imageUrl(image: CmsImage | null | undefined, width: number, height?: number): string | null {
  if (!builder || !image?.asset) return null;
  const ref = image.asset._id ?? image.asset._ref;
  if (!ref) return null;
  let url = builder.image({ ...image, asset: { _ref: ref } }).width(width).auto("format");
  if (height) url = url.height(height).fit("crop");
  return url.url();
}
