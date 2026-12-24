import { CheckmarkCircleIcon } from "@sanity/icons/CheckmarkCircle";
import { CloseCircleIcon } from "@sanity/icons/CloseCircle";
import { UsersIcon } from "@sanity/icons/Users";
import { Box, Button, Checkbox, Flex, Spinner, Stack, Text } from "@sanity/ui";
import { useEffect, useState } from "react";
import {
  useClient,
  useCurrentUser,
  type DocumentActionComponent,
  type DocumentActionProps,
  type DocumentActionsContext,
  type DocumentBadgeComponent,
} from "sanity";

import { API_VERSION, requireSecondApprover } from "./env";
import { affectedPages, impactSummary, isSiteWide, presentationLink } from "./impact";
import { approvalCheck, contentHash, isPublisher, publishCheck, reviewState, type Review } from "./workflow";

/*
 * Edit → Save draft → Preview → Ask for review → Approve → Publish. Sanity saves drafts by itself (nothing reaches the
 * website until Publish); these actions add the review in between. The rules are in workflow.ts. Project roles are
 * still what Sanity enforces on its API: see the note there and docs/marketing-studio.md.
 */

/** Documents that go through review: every type an editor can publish. */
export const REVIEWED_TYPES = ["homePage", "recruitersPage", "candidatesPage", "smallBusinessPage", "pricingPage", "siteSettings", "designSettings", "navigation", "routeSeo", "post", "faq", "author", "category", "sectionBlock", "landingPage", "testimonial", "redirect", "definition"];

/** Writes the review record onto the draft in one write (the hash ignores it, so this doesn't count as an edit). */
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
  const state = reviewState(props.draft, props.published);
  if (state === "noChanges" || state === "inReview" || state === "approved") return null;
  return {
    label: state === "changedSinceApproval" || state === "approvalUsed" ? "Ask for review again" : "Ask for review",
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

/**
 * Before a site-wide change is approved: what it affects, a link to preview each affected page with the change in
 * place, and a confirmation that they were looked at. The approver still decides; the list makes the reach visible.
 */
function ImpactCheck({ id, type, onApprove, onCancel }: { id: string; type: string; onApprove: () => void; onCancel: () => void }) {
  const client = useClient({ apiVersion: API_VERSION });
  const [pages, setPages] = useState<{ title: string; path: string }[] | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    const raw = client.withConfig({ perspective: "raw" });
    const query = type === "sectionBlock" ? `*[references($id)]{_id, _type, title, slug, route}` : `*[_type == "landingPage" && defined(slug.current)]{_id, _type, title, slug}`;
    raw
      .fetch(query, { id: id.replace(/^drafts\./, "") }, { tag: "hirvello.impact" })
      .then((docs: { _id: string; _type: string }[]) => setPages(affectedPages(type, docs.map((doc) => ({ ...doc, _id: doc._id.replace(/^drafts\./, "") })))))
      .catch(() => setPages([]));
  }, [client, id, type]);
  return (
    <Stack gap={4} padding={4}>
      <Text size={1}>{impactSummary(type)} Preview the pages below with the change in place before approving.</Text>
      {!pages ? (
        <Spinner />
      ) : pages.length ? (
        <Stack gap={2} as="ul" style={{ listStyle: "none", padding: 0, margin: 0, maxHeight: 280, overflow: "auto" }}>
          {pages.map((page) => (
            <Flex as="li" key={page.path} justify="space-between" gap={3} align="center">
              <Text size={1}>
                {page.title} <span style={{ opacity: 0.6 }}>{page.path}</span>
              </Text>
              <a href={presentationLink(page.path)} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13 }}>
                Preview
              </a>
            </Flex>
          ))}
        </Stack>
      ) : (
        <Text size={1} muted>
          It isn&rsquo;t placed on any page yet.
        </Text>
      )}
      <Flex as="label" gap={3} align="center">
        <Checkbox checked={checked} onChange={(event) => setChecked(event.currentTarget.checked)} />
        <Text size={1}>I&rsquo;ve previewed the affected pages.</Text>
      </Flex>
      <Flex gap={2} justify="flex-end">
        <Button text="Cancel" mode="ghost" onClick={onCancel} />
        <Box>
          <Button text="Approve" tone="positive" icon={CheckmarkCircleIcon} disabled={!checked || !pages} onClick={onApprove} />
        </Box>
      </Flex>
    </Stack>
  );
}

export const ApproveAction: DocumentActionComponent = (props) => {
  const user = useCurrentUser();
  const setReview = useSetReview(props);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  if (reviewState(props.draft, props.published) !== "inReview" || !isPublisher(user?.roles)) return null;
  const check = approvalCheck(props.draft, user ? { id: user.id, roles: user.roles } : null, { requireSecondApprover });
  const approve = async () => {
    setBusy(true);
    try {
      await setReview({
        ...(props.draft?.review as Review | undefined),
        status: "approved",
        decidedBy: user!.id,
        decidedByName: user!.name,
        decidedAt: new Date().toISOString(),
        approvedHash: contentHash(props.draft),
        // The live version this approval was given against (workflow.ts reviewState): it publishes once.
        publishedRev: typeof props.published?._rev === "string" ? props.published._rev : "",
      });
    } finally {
      setBusy(false);
      setChecking(false);
      props.onComplete();
    }
  };
  const siteWide = isSiteWide(props.type);
  return {
    label: "Approve",
    icon: CheckmarkCircleIcon,
    tone: "positive",
    disabled: busy || !check.ok,
    title: check.ok ? (siteWide ? "A site-wide change: preview the pages it affects, then approve." : "Approve this version. Any later edit needs a new review.") : check.reason,
    onHandle: () => (siteWide ? setChecking(true) : void approve()),
    dialog: checking && {
      type: "dialog",
      header: "Approve a site-wide change",
      onClose: () => setChecking(false),
      content: <ImpactCheck id={props.id} type={props.type} onApprove={() => void approve()} onCancel={() => setChecking(false)} />,
    },
  };
};
ApproveAction.displayName = "ApproveAction";

export const RequestChangesAction: DocumentActionComponent = (props) => {
  const user = useCurrentUser();
  const setReview = useSetReview(props);
  const state = reviewState(props.draft, props.published);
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
    const check = publishCheck(props.draft, user?.roles, props.published);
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
  approvalUsed: { label: "Needs a new review", color: "warning" },
} as const;

/** Where the draft stands in review, next to the document's title. */
export const ReviewBadge: DocumentBadgeComponent = (props) => {
  const state = reviewState(props.draft, props.published);
  const badge = state in BADGES ? BADGES[state as keyof typeof BADGES] : null;
  if (!badge) return null;
  const review = props.draft?.review as Review | undefined;
  const who = state === "inReview" ? review?.requestedByName : review?.decidedByName;
  return { label: badge.label, color: badge.color, title: who ? `${badge.label} · ${who}` : badge.label };
};
