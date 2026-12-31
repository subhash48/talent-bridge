"use client";

import { Check } from "lucide-react";
import { useState } from "react";

import { PasswordInput } from "@/components/auth/PasswordInput";
import { Field, fieldErrorId } from "@/components/ui/Field";
import { MIN_PASSWORD, confirmationMessage } from "@/lib/password";
import { cn } from "@/lib/utils";

type Props = {
  password: string;
  confirm: string;
  onPasswordChange: (value: string) => void;
  onConfirmChange: (value: string) => void;
  /** What's wrong with the new password, when the form has decided to show it (usually once it's been sent). */
  passwordError?: string;
  /** The form was sent: a missing or unfinished confirmation now says so too. */
  submitted: boolean;
  passwordLabel?: string;
  confirmLabel?: string;
  /** The new password field's id; the confirmation's is `confirm-${id}` ("password" → "confirm-password"). */
  id?: string;
  /** The account's address, on a form that doesn't ask for it, so a password manager saves the password for it. */
  username?: string;
  autoFocus?: boolean;
  disabled?: boolean;
};

/**
 * Every form where someone chooses a new password: the password, its rules, and the same password again, each with
 * its own show/hide button. Both fields are autocomplete="new-password", so a password manager offers to make one
 * and fills both. The confirmation says at once when it can no longer match, and the form that holds it refuses to
 * send until it does (lib/password.ts confirmationProblem). It stays in this browser: it's never sent, stored or logged.
 * Sign-in forms ask for a password once and don't use this.
 */
export function NewPasswordFields({
  password,
  confirm,
  onPasswordChange,
  onConfirmChange,
  passwordError,
  submitted,
  passwordLabel = "Password",
  confirmLabel = "Confirm password",
  id = "password",
  username,
  autoFocus,
  disabled,
}: Props) {
  const [left, setLeft] = useState(false);
  const confirmId = `confirm-${id}`;
  const rulesId = `${id}-rules`;
  const statusId = `${confirmId}-status`;
  const message = confirmationMessage(password, confirm, { left, submitted });
  const confirmInvalid = message?.tone === "error";

  return (
    <>
      {username !== undefined && (
        // A password manager files the new password under this; nobody sees or edits it.
        <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      )}
      <Field label={passwordLabel} htmlFor={id} error={passwordError}>
        <PasswordInput
          id={id}
          name="new-password"
          autoComplete="new-password"
          required
          autoFocus={autoFocus}
          disabled={disabled}
          minLength={MIN_PASSWORD}
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          aria-invalid={Boolean(passwordError)}
          aria-describedby={passwordError ? fieldErrorId(id) : rulesId}
        />
      </Field>
      {!passwordError && (
        <p id={rulesId} className="-mt-2.5 text-xs text-stone">
          At least {MIN_PASSWORD} characters, with letters and a number.
        </p>
      )}
      <Field label={confirmLabel} htmlFor={confirmId}>
        <div>
          <PasswordInput
            id={confirmId}
            name="confirm-password"
            what="password confirmation"
            autoComplete="new-password"
            required
            disabled={disabled}
            value={confirm}
            onChange={(event) => onConfirmChange(event.target.value)}
            onFocus={() => setLeft(false)}
            onBlur={() => setLeft(true)}
            aria-invalid={confirmInvalid}
            aria-describedby={statusId}
          />
          {/* Always in the page, so screen readers hear each change as it's typed; empty, it takes no room. */}
          <p
            id={statusId}
            aria-live="polite"
            data-testid="password-confirmation"
            data-state={message?.tone ?? "none"}
            className={cn(
              "flex items-center gap-1 text-xs",
              message && "mt-1.5",
              message?.tone === "error" ? "text-danger" : "text-success",
            )}
          >
            {message?.tone === "success" && <Check aria-hidden className="size-3.5 shrink-0" />}
            {message?.text}
          </p>
        </div>
      </Field>
    </>
  );
}
