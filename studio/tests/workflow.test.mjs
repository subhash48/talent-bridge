// The review step between "Save draft" and "Publish" (configuration/workflow.ts). Plain Node: npm test.
import assert from "node:assert/strict";
import test from "node:test";

import {
  approvalCheck,
  contentHash,
  imageUrlFromRef,
  isAdministrator,
  isPublisher,
  lengthAdvice,
  publishCheck,
  reviewState,
} from "../configuration/workflow.ts";

const editor = [{ name: "editor" }];
const contributor = [{ name: "contributor" }];
const viewer = [{ name: "viewer" }];
const administrator = [{ name: "administrator" }];

const draft = (review, extra = {}) => ({ _id: "drafts.homePage", _type: "homePage", hero: { title: "Talent is everywhere." }, ...extra, review });
const approvedDraft = (extra = {}) => {
  const doc = draft(undefined, extra);
  return { ...doc, review: { status: "approved", requestedBy: "u-writer", decidedBy: "u-publisher", approvedHash: contentHash(doc) } };
};

test("only Editors and Administrators count as publishers", () => {
  assert.equal(isPublisher(editor), true);
  assert.equal(isPublisher(administrator), true);
  assert.equal(isPublisher([{ name: "publisher" }]), true);
  assert.equal(isPublisher(contributor), false);
  assert.equal(isPublisher(viewer), false);
  assert.equal(isPublisher([]), false);
  assert.equal(isPublisher(undefined), false);
  assert.equal(isAdministrator(administrator), true);
  assert.equal(isAdministrator(editor), false);
});

test("the content fingerprint follows the content, not system fields, key order or the review", () => {
  const base = { _type: "post", title: "Hello", body: [{ _key: "a", text: "One" }] };
  const hash = contentHash(base);
  assert.match(hash, /^[0-9a-f]+$/);
  assert.equal(contentHash({ body: [{ text: "One", _key: "a" }], title: "Hello", _type: "post" }), hash);
  assert.equal(contentHash({ ...base, _id: "drafts.x", _rev: "r2", _updatedAt: "2026-12-19T10:00:00Z" }), hash);
  assert.equal(contentHash({ ...base, review: { status: "approved" } }), hash);
  assert.equal(contentHash({ ...base, missing: undefined }), hash);
  assert.notEqual(contentHash({ ...base, title: "Hello!" }), hash);
  assert.notEqual(contentHash({ ...base, body: [{ _key: "a", text: "Two" }] }), hash);
  assert.notEqual(contentHash({ ...base, body: [...base.body, { _key: "b", text: "One" }] }), hash);
});

test("a draft moves from draft to review to approved, and back when it changes", () => {
  assert.equal(reviewState(null), "noChanges");
  assert.equal(reviewState(draft(undefined)), "draft");
  assert.equal(reviewState(draft({ status: "inReview", requestedBy: "u-writer" })), "inReview");
  assert.equal(reviewState(draft({ status: "changesRequested" })), "changesRequested");
  const approved = approvedDraft();
  assert.equal(reviewState(approved), "approved");
  assert.equal(reviewState({ ...approved, hero: { title: "Talent is everywhere!" } }), "changedSinceApproval");
  assert.equal(reviewState({ ...approved, _rev: "new-revision" }), "approved");
});

test("a publisher other than the requester approves a draft in review", () => {
  const inReview = draft({ status: "inReview", requestedBy: "u-writer" });
  assert.deepEqual(approvalCheck(inReview, { id: "u-publisher", roles: editor }), { ok: true });
  assert.equal(approvalCheck(inReview, { id: "u-writer", roles: editor }).ok, false);
  assert.deepEqual(approvalCheck(inReview, { id: "u-writer", roles: editor }, { requireSecondApprover: false }), { ok: true });
  assert.equal(approvalCheck(inReview, { id: "u-other", roles: contributor }).ok, false);
  assert.equal(approvalCheck(inReview, { id: "u-other", roles: viewer }).ok, false);
  assert.equal(approvalCheck(inReview, null).ok, false);
  assert.equal(approvalCheck(draft(undefined), { id: "u-publisher", roles: editor }).ok, false);
  assert.equal(approvalCheck(approvedDraft(), { id: "u-publisher", roles: editor }).ok, false);
});

test("Publish opens only for a publisher on the exact version that was approved", () => {
  assert.deepEqual(publishCheck(approvedDraft(), editor), { ok: true });
  assert.deepEqual(publishCheck(approvedDraft(), administrator), { ok: true });
  for (const roles of [contributor, viewer, [], undefined]) {
    const result = publishCheck(approvedDraft(), roles);
    assert.equal(result.ok, false);
    assert.match(result.reason, /publisher publishes/);
  }
  assert.match(publishCheck(null, editor).reason, /no unpublished changes/);
  assert.match(publishCheck(draft(undefined), editor).reason, /Ask for a review/);
  assert.match(publishCheck(draft({ status: "inReview" }), editor).reason, /Waiting/);
  assert.match(publishCheck(draft({ status: "changesRequested" }), editor).reason, /Ask for a review/);
  const edited = { ...approvedDraft(), hero: { title: "Changed after approval" } };
  assert.match(publishCheck(edited, editor).reason, /changed after it was approved/);
  const forged = { ...draft(undefined), review: { status: "approved", approvedHash: "0" } };
  assert.equal(publishCheck(forged, editor).ok, false);
});

test("image addresses come only from well-formed asset references", () => {
  assert.equal(
    imageUrlFromRef("image-abc123-1200x630-png", "abc123", "production"),
    "https://cdn.sanity.io/images/abc123/production/abc123-1200x630.png?w=600&auto=format",
  );
  assert.equal(imageUrlFromRef("image-abc123-1200x630-png", "abc123", "production", 300).endsWith("?w=300&auto=format"), true);
  assert.equal(imageUrlFromRef("image-abc/../x-1200x630-png", "abc123", "production"), null);
  assert.equal(imageUrlFromRef("file-abc123-pdf", "abc123", "production"), null);
  assert.equal(imageUrlFromRef("image-abc123-1200x630-svg", "abc123", "production"), null);
  assert.equal(imageUrlFromRef("image-abc123-1200x630-png", "evil.com/x", "production"), null);
  assert.equal(imageUrlFromRef(undefined, "abc123", "production"), null);
});

test("length advice matches what search results show", () => {
  assert.equal(lengthAdvice("title", "").tone, "caution");
  assert.equal(lengthAdvice("title", "Hirvello").tone, "caution");
  assert.equal(lengthAdvice("title", "Hirvello: hiring help for recruiters").tone, "ok");
  assert.equal(lengthAdvice("title", "x".repeat(61)).tone, "critical");
  assert.equal(lengthAdvice("description", "x".repeat(120)).tone, "ok");
  assert.equal(lengthAdvice("description", "x".repeat(161)).tone, "critical");
  assert.equal(lengthAdvice("description", "   ").message, "Empty: the page's own description is used.");
});

test("an approval publishes once: a version restored from history needs a new review", () => {
  const approved = approvedDraft();
  approved.review.publishedRev = "rev-live";
  // Approved against the version that's live now: ready.
  assert.equal(reviewState(approved, { _id: "homePage", _rev: "rev-live" }), "approved");
  assert.deepEqual(publishCheck(approved, editor, { _id: "homePage", _rev: "rev-live" }), { ok: true });
  // The page was published since (the approval was used, then this version came back from history): review again.
  const later = { _id: "homePage", _rev: "rev-later" };
  assert.equal(reviewState(approved, later), "approvalUsed");
  assert.match(publishCheck(approved, editor, later).reason, /restored from history/);
  // An approval that doesn't name the live version can't show it was given against it.
  assert.equal(reviewState(approvedDraft(), later), "approvalUsed");
  // Approved before the page was ever published: it stands until the first publish, then it's used.
  const first = approvedDraft();
  first.review.publishedRev = "";
  assert.equal(reviewState(first, null), "approved");
  assert.equal(reviewState(first, { _id: "homePage", _rev: "rev-first" }), "approvalUsed");
});
