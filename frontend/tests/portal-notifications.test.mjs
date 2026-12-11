import assert from "node:assert/strict";
import test from "node:test";
import { quoteText } from "../lib/evidence.ts";
import { attentionKey, portalNotifications } from "../lib/portal-notifications.ts";

const ME = { applications: [], unreadMessages: 2, latestMessage: { id: "m1", sender: "recruiter", senderName: "Alex Chen", body: "Hi" }, nextInterview: null, recentActivity: [] };
const notice = (id, kind, attention = true) => ({ id, kind, title: id, href: "/candidate", attention });

test("a hiring team's question comes first, and gigs and alerts after everything about applications", () => {
  const items = portalNotifications(ME, [notice("alert:1:3", "alert", false), notice("question:1", "question"), notice("gig:1", "gig")]);
  assert.deepEqual(items.map((item) => item.id), ["question:1", "message:m1", "alert:1:3", "gig:1"]);
});

test("the badge returns for something new that needs the candidate, not for news", () => {
  const before = attentionKey(ME, [notice("question:1", "question")]);
  assert.equal(attentionKey(ME, [notice("question:1", "question"), notice("alert:1:3", "alert", false)]), before);
  assert.notEqual(attentionKey(ME, [notice("question:1", "question"), notice("gig_message:1:1", "gig")]), before);
  assert.equal(attentionKey({ ...ME, unreadMessages: 0 }, []), "");
});

test("a quoted résumé line loses its bullet or number, and nothing else", () => {
  assert.equal(quoteText("- Built REST APIs"), "Built REST APIs");
  assert.equal(quoteText("  • Led a team of 3"), "Led a team of 3");
  assert.equal(quoteText("2) Shipped v2.1"), "Shipped v2.1");
  assert.equal(quoteText("-5% costs, year on year"), "-5% costs, year on year");
  assert.equal(quoteText("2021 - 2023 Engineer"), "2021 - 2023 Engineer");
});
