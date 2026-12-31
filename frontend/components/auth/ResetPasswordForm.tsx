"use client";

import { useState, type FormEvent } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { NewPasswordFields } from "@/components/auth/NewPasswordFields";
import { Button } from "@/components/ui/Button";
import { authErrorMessage } from "@/lib/auth";
import { confirmationProblem, passwordProblem } from "@/lib/password";
import { createClient } from "@/lib/supabase";

/** Sets a password for the session a reset or invitation link started, then opens the user's
 * workspace (or redirectTo). The password is chosen here by its owner and goes only to Supabase Auth.
 * email: the account's, so the password can't be made from it. */
export function ResetPasswordForm({
  submitLabel = "Set new password",
  redirectTo = "/",
  email = "",
  passwordLabel = "New password",
}: {
  submitLabel?: string;
  redirectTo?: string;
  email?: string;
  passwordLabel?: string;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showProblems, setShowProblems] = useState(false);

  const problems = {
    password: passwordProblem(password, email) ?? undefined,
    confirm: confirmationProblem(password, confirm) ?? undefined,
  };
  const shown: Partial<typeof problems> = showProblems ? problems : {};

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowProblems(true);
    if (problems.password || problems.confirm) return;
    setPending(true);
    setError(null);
    const { error: updateError } = await createClient().auth.updateUser({ password });
    if (updateError) {
      setError(authErrorMessage(updateError));
      setPending(false);
      return;
    }
    window.location.replace(redirectTo); // "/" opens their workspace, by the role the API has on record
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      {error && <AuthAlert>{error}</AuthAlert>}
      <NewPasswordFields
        password={password}
        confirm={confirm}
        onPasswordChange={setPassword}
        onConfirmChange={setConfirm}
        passwordError={shown.password}
        submitted={showProblems}
        passwordLabel={passwordLabel}
        confirmLabel={`Confirm ${passwordLabel.toLowerCase()}`}
        username={email || undefined}
        autoFocus
      />
      <Button type="submit" size="lg" loading={pending} className="mt-1 w-full">
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
