// Where people land after signing in (lib/auth.ts): candidates in their portal, staff in their company's workspace
// (the recruiter workspace or Simple Hire) only while Hirvello has it active, Hirvello's own staff in the admin portal,
// and anyone with more or less than one place at /account. Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AUTH_NEXT_COOKIE,
  audienceLanding,
  authContinuePath,
  authRedirectUrl,
  candidateCompletePath,
  fitsAudience,
  homePath,
  isInvitePath,
  landingPath,
  localPath,
  loginPath,
  parseAudience,
  places,
  splitFullName,
} from "../lib/auth.ts";

const candidate = { role: "candidate" };
const owner = { role: "admin", workspace: { mode: "simple", status: "active" } };
const recruiter = { role: "recruiter", workspace: { mode: "full", status: "active" } };
const keys = (user) => places(user).map((place) => place.key);

test("each person's places follow their record: role, their workspace's mode and status, and the admin flag", () => {
  assert.deepEqual(keys(candidate), ["candidate"]);
  assert.deepEqual(keys(owner), ["hire"]);
  assert.deepEqual(keys(recruiter), ["recruiter"]);
  assert.deepEqual(keys({ role: "admin", workspace: { mode: "full", status: "active" } }), ["recruiter"]);
  // A workspace Hirvello hasn't made active opens nothing.
  for (const status of ["pending", "suspended", "rejected"]) {
    assert.deepEqual(keys({ role: "admin", workspace: { mode: "full", status } }), [], status);
  }
  // Hirvello's own staff also get the admin portal; a candidate never does, whatever the flag says.
  assert.deepEqual(keys({ ...recruiter, isPlatformAdmin: true }), ["recruiter", "admin"]);
  assert.deepEqual(keys({ role: "admin", workspace: null, isPlatformAdmin: true }), ["admin"]);
  assert.deepEqual(keys({ role: "candidate", isPlatformAdmin: true }), ["candidate"]);
  // Staff with no workspace have nowhere to go yet.
  assert.deepEqual(keys({ role: "recruiter", workspace: null }), []);
});

test("home is their one place; with none or several, the account page", () => {
  assert.equal(homePath(candidate), "/candidate");
  assert.equal(homePath(owner), "/hire");
  assert.equal(homePath(recruiter), "/recruiter");
  // A workspace from before migration 029 has no status on the wire: active.
  assert.equal(homePath({ role: "admin", workspace: { mode: "simple" } }), "/hire");
  assert.equal(homePath({ role: "admin", workspace: { mode: "full", status: "pending" } }), "/account");
  assert.equal(homePath({ role: "recruiter", workspace: null }), "/account");
  assert.equal(homePath({ ...recruiter, isPlatformAdmin: true }), "/account");
  assert.equal(homePath({ role: "admin", workspace: null, isPlatformAdmin: true }), "/admin");
});

test("after signing in, a page in one of their own areas is kept, anything else is their home", () => {
  assert.equal(landingPath(owner, "/hire/applicants"), "/hire/applicants");
  assert.equal(landingPath(owner, "/recruiter/today"), "/hire");
  assert.equal(landingPath(recruiter, "/hire"), "/recruiter");
  assert.equal(landingPath(candidate, "/candidate/messages"), "/candidate/messages");
  assert.equal(landingPath(candidate, "/recruiter"), "/candidate");
  assert.equal(landingPath(recruiter, "//evil.example"), "/recruiter");
  // The admin portal only for Hirvello's own staff.
  assert.equal(landingPath(recruiter, "/admin"), "/recruiter");
  assert.equal(landingPath({ ...recruiter, isPlatformAdmin: true }, "/admin"), "/admin");
  // A closed workspace's pages never open, even when asked for.
  assert.equal(landingPath({ role: "admin", workspace: { mode: "full", status: "suspended" } }, "/recruiter/today"), "/account");
  // Anyone may go back to an invitation they were accepting, or to the account page.
  assert.equal(landingPath(candidate, "/invite/abc"), "/invite/abc");
  assert.equal(landingPath(recruiter, "/account"), "/account");
});

test("the audience a link asks for: three, and the old employer link means anyone", () => {
  assert.equal(parseAudience("candidate"), "candidate");
  assert.equal(parseAudience("business"), "business");
  assert.equal(parseAudience("recruiter"), "recruiter");
  assert.equal(parseAudience("employer"), null);
  assert.equal(parseAudience(["recruiter"]), null);
  assert.equal(parseAudience(undefined), null);
  // Candidates sign in as candidates; everyone else as a business or a recruiter.
  assert.ok(fitsAudience(candidate, "candidate"));
  assert.ok(!fitsAudience(candidate, "recruiter"));
  assert.ok(!fitsAudience(candidate, "business"));
  assert.ok(fitsAudience(owner, "business"));
  assert.ok(fitsAudience(owner, "recruiter")); // lands in Simple Hire: the account decides, not the page
  assert.ok(!fitsAudience(recruiter, "candidate"));
  assert.ok(fitsAudience(candidate, null));
});

test("signed in, another side's sign-in page asks for that account; their own side opens straight away", () => {
  // A candidate following the header's Recruiters or Small Business link is asked to sign in, not sent home.
  assert.equal(audienceLanding(candidate, "recruiter"), null);
  assert.equal(audienceLanding(candidate, "business"), null);
  assert.equal(audienceLanding(candidate, "candidate"), "/candidate");
  // A small business isn't a recruiting team, and the other way round.
  assert.equal(audienceLanding(owner, "business"), "/hire");
  assert.equal(audienceLanding(owner, "recruiter"), null);
  assert.equal(audienceLanding(recruiter, "recruiter"), "/recruiter");
  assert.equal(audienceLanding(recruiter, "business"), null);
  assert.equal(audienceLanding(recruiter, "candidate"), null);
  // A workspace waiting for approval opens nothing from any door.
  assert.equal(audienceLanding({ role: "recruiter", workspace: { mode: "full", status: "pending" } }, "recruiter"), null);
  // Where they were going still counts, within their own areas only.
  assert.equal(audienceLanding(candidate, "candidate", "/jobs/7/apply"), "/jobs/7/apply");
  assert.equal(audienceLanding(recruiter, "recruiter", "/recruiter/jobs"), "/recruiter/jobs");
  assert.equal(audienceLanding(recruiter, "recruiter", "/admin"), "/recruiter");
});

test("an invitation's page is recognised only as a local path", () => {
  assert.ok(isInvitePath("/invite/abc"));
  assert.ok(!isInvitePath("/invite"));
  assert.ok(!isInvitePath("/invites/abc"));
  assert.ok(!isInvitePath("//evil.example/invite/abc"));
  assert.ok(!isInvitePath(null));
});

test("only local paths are followed", () => {
  assert.equal(localPath("/candidate"), "/candidate");
  assert.equal(localPath("https://evil.example"), null);
  assert.equal(localPath("//evil.example"), null);
  assert.equal(localPath("/\\evil"), null);
  // A browser drops a tab or a line break, then reads "//evil.example": off the site.
  for (const sneaky of ["/\t/evil.example", "/\n/evil.example", "/\r//evil.example", "/\u0000/evil.example"]) {
    assert.equal(localPath(sneaky), null, JSON.stringify(sneaky));
  }
  assert.equal(localPath("/candidate?application=a1#messages"), "/candidate?application=a1#messages");
});

test("candidates may go back to the public job board after signing in; staff may not", () => {
  assert.equal(landingPath(candidate, "/jobs"), "/jobs");
  assert.equal(landingPath(candidate, "/gigs/g1"), "/gigs/g1");
  assert.equal(landingPath(recruiter, "/gigs/g1"), "/recruiter"); // gigs use a candidate account
  assert.equal(landingPath(candidate, "/jobs/j1/apply"), "/jobs/j1/apply");
  assert.equal(landingPath(candidate, "/jobs?q=chef&arrangement=remote"), "/jobs?q=chef&arrangement=remote");
  // Only /jobs itself and what's under it, not a path that merely starts with the same letters.
  assert.equal(landingPath(candidate, "/jobsearch"), "/candidate");
  assert.equal(landingPath(recruiter, "/jobs/j1"), "/recruiter");
  assert.equal(landingPath(owner, "/jobs"), "/hire");
});

test("a path is judged by where it really leads once resolved", () => {
  // "/jobs/../recruiter" opens /recruiter, which isn't a candidate's.
  assert.equal(landingPath(candidate, "/jobs/../recruiter"), "/candidate");
  assert.equal(landingPath(candidate, "/jobs/%2e%2e/recruiter"), "/candidate");
  assert.equal(landingPath(candidate, "/candidate/../hire"), "/candidate");
  assert.equal(landingPath(recruiter, "/invite/../admin"), "/recruiter");
  // Staying inside is fine, and the resolved form is what's followed.
  assert.equal(landingPath(candidate, "/jobs/a/../j1"), "/jobs/j1");
  // Off-site tricks still fail, for every role.
  for (const sneaky of ["//evil.example", "/\\evil.example", "/\t/evil.example", "https://evil.example/jobs", "/\n//evil.example/jobs"]) {
    assert.equal(landingPath(candidate, sneaky), "/candidate", JSON.stringify(sneaky));
  }
});

test("Google sign-in comes back to /auth/continue with who it was for and where to go", () => {
  assert.equal(
    authContinuePath({ audience: "candidate", intent: "signin", next: "/jobs/j1/apply" }),
    "/auth/continue?as=candidate&intent=signin&next=%2Fjobs%2Fj1%2Fapply",
  );
  assert.equal(authContinuePath({ audience: "business", intent: "signup" }), "/auth/continue?as=business&intent=signup");
  assert.equal(
    authContinuePath({ audience: "recruiter", intent: "signin", next: "/invite/abc" }),
    "/auth/continue?as=recruiter&intent=signin&next=%2Finvite%2Fabc",
  );
  // A next that could leave the site is dropped rather than carried through Google.
  assert.equal(authContinuePath({ audience: null, intent: "signin", next: "//evil.example" }), "/auth/continue?intent=signin");
  assert.equal(
    authContinuePath({ audience: null, intent: "signup", via: "email" }),
    "/auth/continue?intent=signup&via=email",
  );
});

test("sign-in and sign-up links keep the page to return to", () => {
  assert.equal(loginPath({}), "/login");
  assert.equal(loginPath({ audience: "candidate", reason: "signed_out" }), "/login?as=candidate&reason=signed_out");
  assert.equal(loginPath({ audience: "recruiter", next: "/recruiter/jobs" }), "/login?as=recruiter&next=%2Frecruiter%2Fjobs");
  assert.equal(loginPath({ next: "https://evil.example" }), "/login");
  assert.equal(candidateCompletePath(null), "/signup/complete");
  assert.equal(candidateCompletePath("/jobs/j1/apply"), "/signup/complete?next=%2Fjobs%2Fj1%2Fapply");
});

test("a full name splits into first and last, or asks again", () => {
  assert.deepEqual(splitFullName("Sophia Martinez"), { firstName: "Sophia", lastName: "Martinez" });
  assert.deepEqual(splitFullName("  Ana  María de la Cruz "), { firstName: "Ana", lastName: "María de la Cruz" });
  assert.equal(splitFullName("Cher"), null);
  assert.equal(splitFullName("   "), null);
  assert.equal(splitFullName(null), null);
  assert.equal(splitFullName(`A ${"b".repeat(101)}`), null);
});

test("a sign-in's return address goes to /auth/confirm and remembers where it was going", () => {
  const cookies = [];
  globalThis.window = { location: { origin: "https://www.hirvello.com", protocol: "https:" } };
  globalThis.document = { set cookie(value) { cookies.push(value); } };
  try {
    const next = "/auth/continue?as=candidate&intent=signin&next=%2Fjobs%2F1%2Fapply";
    assert.equal(authRedirectUrl(next), `https://www.hirvello.com/auth/confirm?next=${encodeURIComponent(next)}`);
    assert.equal(cookies.at(-1), `${AUTH_NEXT_COOKIE}=${encodeURIComponent(next)}; Path=/; Max-Age=900; SameSite=Lax; Secure`);
    // Anything that could leave the site is never remembered or passed on.
    assert.equal(authRedirectUrl("https://evil.example/x"), "https://www.hirvello.com/auth/confirm?next=%2F");
    assert.ok(cookies.at(-1).startsWith(`${AUTH_NEXT_COOKIE}=%2F;`));
    globalThis.window.location = { origin: "http://localhost:3000", protocol: "http:" };
    authRedirectUrl("/reset-password");
    assert.ok(!cookies.at(-1).includes("Secure"));
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
});
