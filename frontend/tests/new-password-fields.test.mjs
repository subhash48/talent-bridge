// Every form where someone chooses a new password asks for it twice, through one shared component
// (components/auth/NewPasswordFields.tsx), and sign-in forms never do. Run with `npm test`.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHARED = "components/auth/NewPasswordFields.tsx";

function sources(dir) {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return sources(relative);
    return /\.tsx?$/.test(entry.name) ? [relative] : [];
  });
}

const files = ["app", "components", "lib", "services"].flatMap(sources);
const read = (file) => readFileSync(path.join(root, file), "utf8");

test("a new password is typed only into the shared fields", () => {
  const typed = files.filter((file) => read(file).includes("new-password"));
  assert.deepEqual(typed, [SHARED]);
});

test("every form that sets a password with Supabase Auth renders the shared fields and checks the confirmation", () => {
  const setters = files.filter((file) => /auth\.(signUp|updateUser)\(/.test(read(file)));
  assert.deepEqual(setters.sort(), [
    "components/auth/BusinessSignupForm.tsx",
    "components/auth/InviteAccept.tsx",
    "components/auth/ResetPasswordForm.tsx",
    "components/auth/SignupForm.tsx",
  ]);
  for (const file of setters) {
    const source = read(file);
    assert.match(source, /<NewPasswordFields\b/, `${file} renders NewPasswordFields`);
    assert.match(source, /confirmationProblem\(/, `${file} refuses to send until the confirmation matches`);
  }
});

test("the shared fields: both new-password, each with its own show/hide button, the confirmation's status announced", () => {
  const source = read(SHARED);
  assert.equal(source.match(/autoComplete="new-password"/g)?.length, 2);
  assert.equal(source.match(/<PasswordInput\b/g)?.length, 2);
  assert.match(source, /what="password confirmation"/);
  assert.match(source, /aria-live="polite"/);
  assert.doesNotMatch(source, /console\.|localStorage|sessionStorage|document\.cookie|fetch\(/);
});

test("the confirmation never leaves the browser: only the password goes to Supabase Auth", () => {
  for (const file of ["components/auth/SignupForm.tsx", "components/auth/BusinessSignupForm.tsx", "components/auth/InviteAccept.tsx", "components/auth/ResetPasswordForm.tsx"]) {
    const source = read(file);
    const calls = source.match(/auth\.(signUp|updateUser)\(\{[\s\S]*?\n\s*\}\);|auth\.updateUser\(\{[^)]*\}\)/g) ?? [];
    assert.ok(calls.length > 0, `${file} sets a password`);
    for (const call of calls) assert.doesNotMatch(call, /confirm/i, `${file} sends no confirmation`);
    assert.doesNotMatch(source, /console\.(log|info|debug|warn|error)/, `${file} logs nothing`);
  }
});

test("sign-in forms ask for the password once", () => {
  for (const file of ["components/auth/LoginForm.tsx", "components/auth/LoginCard.tsx"]) {
    const source = read(file);
    assert.doesNotMatch(source, /NewPasswordFields|confirm-password|Confirm password/, `${file} has no confirmation`);
  }
  assert.match(read("components/auth/LoginForm.tsx"), /autoComplete="current-password"/);
});
