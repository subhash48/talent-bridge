// What a new password must be (lib/password.ts). Run with `npm test`.
import assert from "node:assert/strict";
import { test } from "node:test";

import { MIN_PASSWORD, passwordProblem } from "../lib/password.ts";

test("a good password passes", () => {
  assert.equal(passwordProblem("river-lamp-42"), null);
  assert.equal(passwordProblem("Café2026tables"), null);
});

test("too short, no number or no letter", () => {
  assert.equal(passwordProblem("ab1"), `Use at least ${MIN_PASSWORD} characters.`);
  assert.equal(passwordProblem("onlyletters"), "Use letters and at least one number.");
  assert.equal(passwordProblem("1234567890"), "Use letters and at least one number.");
});

test("common passwords and the email address are refused", () => {
  assert.equal(passwordProblem("Password123"), "That password is too easy to guess. Choose another.");
  assert.equal(
    passwordProblem("maria.lopez2026", "maria.lopez@example.com"),
    "Don't use your email address in your password.",
  );
  // A short email name isn't checked: "al" is inside too many good passwords.
  assert.equal(passwordProblem("totally4real", "al@example.com"), null);
});

test("the confirmation must be exactly the new password before the form can be sent", async () => {
  const { CONFIRM_MISSING, PASSWORDS_DIFFER, confirmationOf, confirmationProblem } = await import("../lib/password.ts");
  assert.equal(confirmationOf("river-lamp-42", ""), "empty");
  assert.equal(confirmationOf("river-lamp-42", "river"), "partial");
  assert.equal(confirmationOf("river-lamp-42", "river-lamp-42"), "match");
  assert.equal(confirmationOf("river-lamp-42", "river-lamp-43"), "mismatch");
  assert.equal(confirmationOf("river-lamp-42", "River-lamp-42"), "mismatch"); // case counts
  assert.equal(confirmationOf("river-lamp-42", "river-lamp-42 "), "mismatch"); // so do spaces
  assert.equal(confirmationOf("", "anything"), "mismatch");
  assert.equal(confirmationProblem("river-lamp-42", "river-lamp-42"), null);
  assert.equal(confirmationProblem("river-lamp-42", ""), CONFIRM_MISSING);
  assert.equal(confirmationProblem("river-lamp-42", "river"), PASSWORDS_DIFFER); // unfinished still blocks
  assert.equal(confirmationProblem("river-lamp-42", "lamp"), PASSWORDS_DIFFER);
  // Changing the password after confirming it undoes the match.
  assert.equal(confirmationProblem("river-lamp-421", "river-lamp-42"), PASSWORDS_DIFFER);
});

test("as the confirmation is typed: a mismatch at once, an unfinished one on leaving or sending, a missing one on sending", async () => {
  const { CONFIRM_MISSING, PASSWORDS_DIFFER, confirmationMessage } = await import("../lib/password.ts");
  const typing = { left: false, submitted: false };
  assert.equal(confirmationMessage("river-lamp-42", "", typing), null);
  assert.equal(confirmationMessage("river-lamp-42", "river-l", typing), null);
  assert.deepEqual(confirmationMessage("river-lamp-42", "river-x", typing), { tone: "error", text: PASSWORDS_DIFFER });
  assert.deepEqual(confirmationMessage("river-lamp-42", "river-lamp-42", typing), { tone: "success", text: "Passwords match." });
  assert.deepEqual(confirmationMessage("river-lamp-42", "river-l", { left: true, submitted: false }), { tone: "error", text: PASSWORDS_DIFFER });
  assert.deepEqual(confirmationMessage("river-lamp-42", "river-l", { left: false, submitted: true }), { tone: "error", text: PASSWORDS_DIFFER });
  // Tabbing past an empty confirmation says nothing; sending the form without one does.
  assert.equal(confirmationMessage("river-lamp-42", "", { left: true, submitted: false }), null);
  assert.deepEqual(confirmationMessage("river-lamp-42", "", { left: true, submitted: true }), { tone: "error", text: CONFIRM_MISSING });
});
