/*
 * The review step between "Save draft" and "Publish", as pure functions (tests/workflow.test.mjs). No imports, so the
 * tests run on plain Node.
 *
 * Who may do what is enforced by Sanity itself through project roles (see docs/marketing-studio.md):
 *   - Contributor (Growth plan): edits drafts, can't publish. Sanity refuses the publish, whatever the Studio shows.
 *   - Editor (Growth plan) and Administrator: can publish.
 * The review step adds, on any plan: a draft is published only after someone approves exactly that version of it, and
 * (by default) that someone isn't the person who asked for the review. On the Free plan, where every editor is an
 * Administrator, this is a Studio safeguard against mistakes, not a security boundary: an Administrator can still
 * publish through the API. The docs say so plainly.
 */

export type Role = { name: string };
export type ReviewStatus = "inReview" | "approved" | "changesRequested";
export type Review = {
  status?: ReviewStatus;
  requestedBy?: string;
  requestedByName?: string;
  requestedAt?: string;
  decidedBy?: string;
  decidedByName?: string;
  decidedAt?: string;
  approvedHash?: string;
  /** The published version's revision when the approval was given ("" when the page wasn't published yet). */
  publishedRev?: string;
};
type Doc = Record<string, unknown> & { review?: Review | null };

/** Roles whose members may approve and publish. "publisher" is for a custom role on an Enterprise plan. */
export const PUBLISHER_ROLES = ["administrator", "editor", "publisher"];

export function isPublisher(roles: readonly Role[] | null | undefined): boolean {
  return Boolean(roles?.some((role) => PUBLISHER_ROLES.includes(role.name)));
}

export function isAdministrator(roles: readonly Role[] | null | undefined): boolean {
  return Boolean(roles?.some((role) => role.name === "administrator"));
}

// System fields and the review itself don't count as content: approving, or Sanity bumping a revision, changes neither.
const IGNORED = new Set(["_id", "_rev", "_createdAt", "_updatedAt", "_originalId", "_system", "review"]);

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((key) => !IGNORED.has(key) && (value as Record<string, unknown>)[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** A fingerprint of a draft's content (cyrb53, 53 bits, hex): it changes when any editable field does. */
export function contentHash(doc: Doc | null | undefined): string {
  const text = stable(doc ?? null);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export type ReviewState = "noChanges" | "draft" | "inReview" | "changesRequested" | "approved" | "changedSinceApproval" | "approvalUsed";

/**
 * Where a document's unpublished changes stand. An approval publishes once: it names the published version it was
 * given against, and once the page is published again (a version restored from history brings its old approval with
 * it) the approval no longer matches the live version and needs a new review.
 */
export function reviewState(draft: Doc | null | undefined, published?: Doc | null): ReviewState {
  if (!draft) return "noChanges";
  const review = draft.review;
  if (review?.status === "approved") {
    if (review.approvedHash !== contentHash(draft)) return "changedSinceApproval";
    const live = typeof published?._rev === "string" ? published._rev : "";
    return (review.publishedRev ?? "") === live ? "approved" : "approvalUsed";
  }
  if (review?.status === "inReview") return "inReview";
  if (review?.status === "changesRequested") return "changesRequested";
  return "draft";
}

/** Whether this person may approve this draft now, and why not if they can't. */
export function approvalCheck(
  draft: Doc | null | undefined,
  user: { id: string; roles: readonly Role[] } | null | undefined,
  { requireSecondApprover = true } = {},
): { ok: true } | { ok: false; reason: string } {
  if (!user) return { ok: false, reason: "Sign in to approve." };
  if (!isPublisher(user.roles)) return { ok: false, reason: "Only publishers (Editor or Administrator) can approve." };
  if (reviewState(draft) !== "inReview") return { ok: false, reason: "Ask for a review first." };
  if (requireSecondApprover && draft?.review?.requestedBy === user.id) {
    return { ok: false, reason: "Someone other than the person who asked for the review has to approve it." };
  }
  return { ok: true };
}

/** Whether the Publish button is open, and why not if it isn't. */
export function publishCheck(draft: Doc | null | undefined, roles: readonly Role[] | null | undefined, published?: Doc | null): { ok: true } | { ok: false; reason: string } {
  if (!isPublisher(roles)) return { ok: false, reason: "Your role can save drafts and ask for a review. A publisher publishes." };
  switch (reviewState(draft, published)) {
    case "noChanges":
      return { ok: false, reason: "There are no unpublished changes." };
    case "approved":
      return { ok: true };
    case "changedSinceApproval":
      return { ok: false, reason: "This draft changed after it was approved. Ask for a review again." };
    case "approvalUsed":
      return { ok: false, reason: "This version's approval came before the page was last published (it was restored from history, for example). Ask for a review again." };
    case "inReview":
      return { ok: false, reason: "Waiting for a publisher to approve this draft." };
    default:
      return { ok: false, reason: "Ask for a review, and publish once it's approved." };
  }
}

/** The address of an uploaded image from its asset reference ("image-<id>-<w>x<h>-<ext>"), or null. */
export function imageUrlFromRef(ref: string | null | undefined, project: string, data: string, width = 600): string | null {
  const match = /^image-([a-zA-Z0-9]+)-(\d+x\d+)-(jpg|jpeg|png|webp|avif|gif)$/.exec(ref ?? "");
  if (!match || !/^[a-z0-9-]+$/.test(project) || !/^[a-z0-9_-]+$/.test(data)) return null;
  return `https://cdn.sanity.io/images/${project}/${data}/${match[1]}-${match[2]}.${match[3]}?w=${width}&auto=format`;
}

/** Search-result lengths: Google shows about 60 characters of a title and 155 to 160 of a description. */
export function lengthAdvice(kind: "title" | "description", value: string | null | undefined): { tone: "ok" | "caution" | "critical"; message: string } {
  const length = value?.trim().length ?? 0;
  const [low, high] = kind === "title" ? [15, 60] : [50, 160];
  if (!length) return { tone: "caution", message: kind === "title" ? "Empty: the page's own title is used." : "Empty: the page's own description is used." };
  if (length > high) return { tone: "critical", message: `${length} characters: search results cut it off after about ${high}.` };
  if (length < low) return { tone: "caution", message: `${length} characters: probably too short to say enough.` };
  return { tone: "ok", message: `${length} characters.` };
}
