import { defineArrayMember, defineField, type ImageRule, type StringRule, type TextRule, type ValidationContext } from "sanity";

import { API_VERSION } from "../configuration/env";

/*
 * Field builders the schemas share: images that always carry alternative text and are checked after upload, links
 * that can only be https (or mailto / a path on the site), and plain text with a length the layout can hold.
 */

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Checks an uploaded image's type and size against the asset Sanity stored (SVG and oversized files are refused). */
async function checkUploadedImage(value: { asset?: { _ref?: string } } | undefined, context: ValidationContext) {
  const ref = value?.asset?._ref;
  if (!ref) return true;
  const asset = await context
    .getClient({ apiVersion: API_VERSION })
    .fetch<{ mimeType?: string; size?: number } | null>(`*[_id == $ref][0]{mimeType, size}`, { ref });
  if (!asset) return true; // still uploading
  if (asset.mimeType && !ACCEPTED_IMAGE_TYPES.includes(asset.mimeType)) return "Use a JPEG, PNG, WebP or AVIF image.";
  if (asset.size && asset.size > MAX_IMAGE_BYTES) return "This image is over 8 MB. Export a smaller version (2400 px wide is plenty).";
  return true;
}

/** An image with alternative text (required once there's an image), an optional caption, and an upload check. */
export function imageField(name: string, title: string, options: { description?: string; required?: boolean; caption?: boolean; group?: string } = {}) {
  return defineField({
    name,
    title,
    type: "image",
    group: options.group,
    description: options.description,
    options: { hotspot: true, accept: ACCEPTED_IMAGE_TYPES.join(",") },
    fields: [
      defineField({
        name: "alt",
        title: "Alternative text",
        type: "string",
        description: "What the picture shows, for people using screen readers and for search engines. Don't start with \"Image of\".",
        validation: (rule) =>
          rule.custom((alt: string | undefined, context) => {
            const parent = context.parent as { asset?: unknown } | undefined;
            if (!parent?.asset) return true;
            if (!alt?.trim()) return "Describe the picture: alternative text is required.";
            if (alt.trim().length > 160) return "Keep it under 160 characters; put detail in the caption.";
            return true;
          }),
      }),
      ...(options.caption ? [defineField({ name: "caption", title: "Caption", type: "string", validation: (rule) => rule.max(200) })] : []),
    ],
    validation: (rule: ImageRule) => {
      const checked = rule.custom(checkUploadedImage);
      return options.required ? checked.required() : checked;
    },
  });
}

/** Text the page shows, required unless said otherwise, with a warning past `max` characters. */
export function lineField(name: string, title: string, max: number, options: { description?: string; required?: boolean; rows?: number; group?: string } = {}) {
  const rules = (rule: StringRule | TextRule) => {
    const limited = rule.max(max).warning(`Over ${max} characters may not fit the layout.`);
    return options.required === false ? [limited] : [rule.required().error("Required: the page shows its built-in text until this is filled in."), limited];
  };
  const common = { name, title, group: options.group, description: options.description };
  return options.rows
    ? defineField({ ...common, type: "text", rows: options.rows, validation: (rule: TextRule) => rules(rule) })
    : defineField({ ...common, type: "string", validation: (rule: StringRule) => rules(rule) });
}

/** A web address: https only (no http:, javascript:, data:). */
export function httpsUrlField(name: string, title: string, description?: string) {
  return defineField({
    name,
    title,
    type: "url",
    description,
    validation: (rule) => rule.uri({ scheme: ["https"] }).error("Use a full https:// address."),
  });
}

/** A list of https addresses. */
export function httpsUrlList(name: string, title: string, description?: string) {
  return defineField({
    name,
    title,
    type: "array",
    description,
    of: [defineArrayMember({ type: "url", validation: (rule) => rule.uri({ scheme: ["https"] }).error("Use a full https:// address.") })],
    validation: (rule) => rule.unique().max(12),
  });
}

/** FAQs attached to a page (shown on it, with matching FAQPage structured data). */
export function faqsField(group?: string) {
  return defineField({
    name: "faqs",
    title: "Questions and answers",
    type: "array",
    group,
    description: "Shown at the foot of the page, in this order. Only add questions the page itself is about.",
    of: [defineArrayMember({ type: "reference", to: [{ type: "faq" }] })],
    validation: (rule) => rule.unique().max(12),
  });
}

/** The labels of buttons whose destinations stay in code (sign-up, sign-in, the job board). */
export function ctaLabelField(name: string, title: string, group?: string) {
  return defineField({
    name,
    title,
    type: "string",
    group,
    description: "The button's words only: where it goes is part of the product and doesn't change here.",
    validation: (rule) => [rule.required(), rule.max(40).warning("Keep buttons short: under 40 characters.")],
  });
}
