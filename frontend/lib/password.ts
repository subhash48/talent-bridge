/**
 * What a new Hirvello password must be, checked as it's typed. Passwords only ever go to Supabase Auth,
 * which checks them again (its own minimum and, when switched on, leaked-password protection); its
 * "weak_password" answer is shown as it says it.
 */
export const MIN_PASSWORD = 8;

// The most common passwords that pass the length and the letters-and-a-number rule anyway.
const COMMON = new Set([
  "password1",
  "password12",
  "password123",
  "passw0rd",
  "qwerty123",
  "qwertyuiop1",
  "abc12345",
  "abcd1234",
  "iloveyou1",
  "welcome1",
  "welcome123",
  "letmein1",
  "monkey123",
  "dragon123",
  "football1",
  "baseball1",
  "sunshine1",
  "princess1",
  "admin123",
  "hirvello1",
  "talentbridge1",
]);

export const CONFIRM_MISSING = "Enter your password again to confirm it.";
export const PASSWORDS_DIFFER = "The passwords don't match.";

/**
 * How the confirmation compares with the new password, as it's typed. "partial": so far it's the start of the
 * password, so it may still become it; "mismatch": it can't any more. Only for the browser: the confirmation is
 * never sent anywhere, stored or logged.
 */
export type Confirmation = "empty" | "partial" | "match" | "mismatch";

export function confirmationOf(password: string, confirm: string): Confirmation {
  if (!confirm) return "empty";
  if (confirm === password) return "match";
  return password.startsWith(confirm) ? "partial" : "mismatch";
}

/** Why the form can't be sent with this confirmation, or null when it's exactly the new password. */
export function confirmationProblem(password: string, confirm: string): string | null {
  const state = confirmationOf(password, confirm);
  if (state === "match") return null;
  return state === "empty" ? CONFIRM_MISSING : PASSWORDS_DIFFER;
}

/**
 * What the confirmation field says now. A confirmation that can't become the password says so at once; one that's
 * still the start of it waits until the person leaves the field or tries to send the form, and a missing one only
 * once they try to send it.
 */
export function confirmationMessage(
  password: string,
  confirm: string,
  { left, submitted }: { left: boolean; submitted: boolean },
): { tone: "error" | "success"; text: string } | null {
  const state = confirmationOf(password, confirm);
  if (state === "match") return { tone: "success", text: "Passwords match." };
  if (state === "mismatch" || (state === "partial" && (left || submitted))) return { tone: "error", text: PASSWORDS_DIFFER };
  if (state === "empty" && submitted) return { tone: "error", text: CONFIRM_MISSING };
  return null;
}

/** Why a new password can't be used, or null when it can. */
export function passwordProblem(password: string, email = ""): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) return "Use letters and at least one number.";
  if (COMMON.has(password.toLowerCase())) return "That password is too easy to guess. Choose another.";
  const name = email.split("@")[0]?.toLowerCase() ?? "";
  if (name.length >= 4 && password.toLowerCase().includes(name))
    return "Don't use your email address in your password.";
  return null;
}
