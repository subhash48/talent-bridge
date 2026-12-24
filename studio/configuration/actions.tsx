import { CheckmarkCircleIcon } from "@sanity/icons/CheckmarkCircle";
import { CloseCircleIcon } from "@sanity/icons/CloseCircle";
import { UsersIcon } from "@sanity/icons/Users";
import { useState } from "react";
import {
  useClient,
  useCurrentUser,
  type DocumentActionComponent,
  type DocumentActionProps,
  type DocumentActionsContext,
  type DocumentBadgeComponent,
} from "sanity";

import { API_VERSION, requireSecondApprover } from "./env";
import { approvalCheck, contentHash, isPublisher, publishCheck, reviewState, type Review } from "./workflow";

/*
 * Edit → Save draft → Preview → Ask for review → Approve → Publish. Sanity saves drafts by itself (nothing reaches the
 * website until Publish); these actions add the review in between. The rules are in workflow.ts. Project roles are
 * still what Sanity enforces on its API: see the note there and docs/marketing-studio.md.
 */

/** Documents that go through review: every type an editor can publish. */
export const REVIEWED_TYPES = ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage", "siteSettings", "designSettings", "navigation", "routeSeo", "post", "faq", "author", "category", "sectionBlock", "landingPage", "testimonial", "redirect", "definition"];

/** Writes the review record onto the draft (the hash ignores it, so this doesn't count as an edit). */
function useSetReview(props: DocumentActionProps) {
  const client = useClient({ apiVersion: API_VERSION });
  return async (review: Review) => {
    if (!props.draft?._id) return;
    await client.patch(props.draft._id).set({ review: { _type: "review", ...review } }).commit({ tag: "hirvello.review" });
  };
}

export const RequestReviewAction: DocumentActionComponent = (props) => {
  const user = useCurrentUser();
  const setReview = useSetReview(props);
  const [busy, setBusy] = useState(false);
  const state = reviewState(props.draft);
  if (state === "noChanges" || state === "inReview" || state === "approved") return null;
  return {
    label: state === "changedSinceApproval" ? "Ask for review again" : "Ask for review",
    icon: UsersIcon,
    tone: "primary",
    disabled: busy || !user,
    title: "A publisher approves this exact version before it goes live.",
    onHandle: async () => {
      setBusy(true);
      try {
        await setReview({ status: "inReview", requestedBy: user!.id, requestedByName: user!.name, requestedAt: new Date().toISOString() });
      } finally {
        setBusy(false);
        props.onComplete();
      }
    },
  };
};
RequestReviewAction.displayName = "RequestReviewAction";

export const ApproveAction: DocumentActionComponent = (props) => {
  const user = useCurrentUser();
  const setReview = useSetReview(props);
  const [busy, setBusy] = useState(false);
  if (reviewState(props.draft) !== "inReview" || !isPublisher(user?.roles)) return null;
  const check = approvalCheck(props.draft, user ? { id: user.id, roles: user.roles } : null, { requireSecondApprover });
  return {
    label: "Approve",
    icon: CheckmarkCircleIcon,
    tone: "positive",
    disabled: busy || !check.ok,
    title: check.ok ? "Approve this version. Any later edit needs a new review." : check.reason,
    onHandle: async () => {
      setBusy(true);
      try {
        await setReview({
          ...(props.draft?.review as Review | undefined),
          status: "approved",
          decidedBy: user!.id,
          decidedByName: user!.name,
          decidedAt: new Date().toISOString(),
          approvedHash: contentHash(props.draft),
        });
      } finally {
        setBusy(false);
        props.onComplete();
      }
    },
  };
};
ApproveAction.displayName = "ApproveAction";

export const RequestChangesAction: DocumentActionComponent = (props) => {
  const user = useCurrentUser();
  const setReview = useSetReview(props);
  const state = reviewState(props.draft);
  if ((state !== "inReview" && state !== "approved") || !isPublisher(user?.roles)) return null;
  return {
    label: "Request changes",
    icon: CloseCircleIcon,
    tone: "caution",
    title: "Send it back to the author. Say what to change in a comment on the field.",
    onHandle: async () => {
      await setReview({ ...(props.draft?.review as Review | undefined), status: "changesRequested", decidedBy: user!.id, decidedByName: user!.name, decidedAt: new Date().toISOString(), approvedHash: undefined });
      props.onComplete();
    },
  };
};
RequestChangesAction.displayName = "RequestChangesAction";

/** The built-in Publish, open only for a publisher and only once this exact draft is approved. */
function gatePublish(publish: DocumentActionComponent): DocumentActionComponent {
  const Gated: DocumentActionComponent = (props) => {
    const user = useCurrentUser();
    const description = publish(props);
    if (!description) return description;
    const check = publishCheck(props.draft, user?.roles);
    return check.ok ? description : { ...description, disabled: true, title: check.reason };
  };
  Gated.action = publish.action;
  Gated.displayName = "GatedPublishAction";
  return Gated;
}

/**
 * The actions each document gets. Singletons can't be duplicated or deleted (the website reads them by id). Reviewed
 * types get the review actions and the gated Publish, for drafts; a document inside a release keeps Sanity's own
 * release flow.
 */
export function resolveActions(previous: DocumentActionComponent[], context: DocumentActionsContext): DocumentActionComponent[] {
  let actions = previous;
  if (context.singleton) actions = actions.filter((action) => action.action !== "duplicate" && action.action !== "delete");
  if (!REVIEWED_TYPES.includes(context.schemaType) || (context.versionType && context.versionType !== "draft")) return actions;
  const gated = actions.map((action) => (action.action === "publish" ? gatePublish(action) : action));
  const publishAt = gated.findIndex((action) => action.action === "publish");
  const review = [RequestReviewAction, ApproveAction, RequestChangesAction];
  return publishAt === -1 ? [...gated, ...review] : [...gated.slice(0, publishAt + 1), ...review, ...gated.slice(publishAt + 1)];
}

const BADGES = {
  inReview: { label: "In review", color: "warning" },
  approved: { label: "Approved", color: "success" },
  changesRequested: { label: "Changes requested", color: "danger" },
  changedSinceApproval: { label: "Changed since approval", color: "warning" },
} as const;

/** Where the draft stands in review, next to the document's title. */
export const ReviewBadge: DocumentBadgeComponent = (props) => {
  const state = reviewState(props.draft);
  const badge = state in BADGES ? BADGES[state as keyof typeof BADGES] : null;
  if (!badge) return null;
  const review = props.draft?.review as Review | undefined;
  const who = state === "inReview" ? review?.requestedByName : review?.decidedByName;
  return { label: badge.label, color: badge.color, title: who ? `${badge.label} · ${who}` : badge.label };
};
