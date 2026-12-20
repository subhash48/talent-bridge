"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { AuthDivider, GoogleButton } from "@/components/auth/GoogleButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { Button } from "@/components/ui/Button";
import { Field, fieldErrorId } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { authErrorMessage, authRedirectUrl } from "@/lib/auth";
import { MIN_PASSWORD, passwordProblem } from "@/lib/password";
import { SUPABASE_CONFIGURED, createClient } from "@/lib/supabase";

type Form = { fullName: string; email: string; password: string; confirm: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Where a new small business account goes once its email is verified: the business's details. */
export const BUSINESS_ONBOARDING_PATH = "/onboarding/workspace";

/**
 * A small business owner's own sign-in, for setting up Simple Hire. Supabase Auth keeps the password and sends the
 * verification email; its link opens the business's details, then Simple Hire. Nothing exists in Hirvello until
 * then, and the email must be verified first. Google does the same in one step: its address is already verified, so
 * /auth/continue goes straight to the business's details. Recruiting teams don't sign up here: Hirvello invites them.
 */
export function BusinessSignupForm() {
  const [form, setForm] = useState<Form>({ fullName: "", email: "", password: "", confirm: "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [showProblems, setShowProblems] = useState(false);

  const email = form.email.trim();
  const problems = {
    fullName: form.fullName.trim() ? undefined : "Enter your name.",
    email: EMAIL.test(email) ? undefined : "Enter your email address.",
    password: passwordProblem(form.password, email) ?? undefined,
    confirm: form.confirm === form.password ? undefined : "The passwords don't match.",
  };
  const shown: Partial<typeof problems> = showProblems ? problems : {};

  function update(field: keyof Form) {
    return (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [field]: event.target.value }));
  }

  async function signUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowProblems(true);
    if (Object.values(problems).some(Boolean)) return;
    setPending(true);
    setError(null);
    setTaken(false);
    const next = BUSINESS_ONBOARDING_PATH;
    const { data, error: signUpError } = await createClient().auth.signUp({
      email,
      password: form.password,
      options: {
        emailRedirectTo: authRedirectUrl(next),
        // Shown back on the set-up page; it grants nothing. The API makes the workspace once it's asked to.
        data: { full_name: form.fullName.trim(), account_type: "business" },
      },
    });
    if (signUpError) {
      setError(authErrorMessage(signUpError));
      setPending(false);
      return;
    }
    // Supabase answers an address that already has an account with a user that has no identities, and sends nothing.
    if (data.user && !data.session && data.user.identities?.length === 0) {
      setTaken(true);
      setPending(false);
      return;
    }
    if (!data.session) {
      setSentTo(email);
      return;
    }
    window.location.replace(next); // only when the project skips email verification
  }

  if (!SUPABASE_CONFIGURED) return <AuthAlert>Creating an account isn&apos;t available right now.</AuthAlert>;

  if (sentTo) {
    return (
      <AuthAlert tone="success">
        Check your email to verify it. We sent a link to <strong className="font-medium">{sentTo}</strong>. Open it on
        this device to set up your business.
      </AuthAlert>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <GoogleButton audience="business" intent="signup" disabled={pending} />
      <AuthDivider>or sign up with email</AuthDivider>
      <form onSubmit={signUp} noValidate className="flex flex-col gap-4">
        {error && <AuthAlert>{error}</AuthAlert>}
        {taken && (
          <AuthAlert tone="info">
            An account with this email already exists.{" "}
            <Link href="/login?as=business" className="font-medium underline underline-offset-4">
              Sign in instead
            </Link>
            , or{" "}
            <Link href="/forgot-password?as=business" className="font-medium underline underline-offset-4">
              reset your password
            </Link>
            .
          </AuthAlert>
        )}
        <Field label="Your name" htmlFor="full-name" error={shown.fullName}>
          <Input
            id="full-name"
            autoComplete="name"
            required
            maxLength={100}
            autoFocus
            value={form.fullName}
            onChange={update("fullName")}
            aria-invalid={Boolean(shown.fullName)}
            aria-describedby={shown.fullName ? fieldErrorId("full-name") : undefined}
          />
        </Field>
        <Field label="Email" htmlFor="email" error={shown.email}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={form.email}
            onChange={update("email")}
            aria-invalid={Boolean(shown.email)}
            aria-describedby={shown.email ? fieldErrorId("email") : undefined}
          />
        </Field>
        <Field label="Password" htmlFor="password" error={shown.password}>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            required
            minLength={MIN_PASSWORD}
            value={form.password}
            onChange={update("password")}
            aria-invalid={Boolean(shown.password)}
            aria-describedby={shown.password ? fieldErrorId("password") : "password-rules"}
          />
        </Field>
        {!shown.password && (
          <p id="password-rules" className="-mt-2 text-xs text-faint">
            At least {MIN_PASSWORD} characters, with letters and a number.
          </p>
        )}
        <Field label="Confirm password" htmlFor="confirm-password" error={shown.confirm}>
          <Input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            value={form.confirm}
            onChange={update("confirm")}
            aria-invalid={Boolean(shown.confirm)}
            aria-describedby={shown.confirm ? fieldErrorId("confirm-password") : undefined}
          />
        </Field>
        <Button type="submit" size="lg" loading={pending} className="mt-1 w-full">
          {pending ? "Creating your sign-in…" : "Continue"}
        </Button>
      </form>
    </div>
  );
}
