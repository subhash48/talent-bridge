"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { AUDIENCE_EYEBROW, AuthCard, authLinkStyles } from "@/components/auth/AuthCard";
import { AuthDivider, GoogleButton } from "@/components/auth/GoogleButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { SUPPORT_EMAIL } from "@/components/site/contact";
import { Button } from "@/components/ui/Button";
import { Field, fieldErrorId } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { authErrorMessage, authRedirectUrl, homePath, loginPath } from "@/lib/auth";
import { MIN_PASSWORD, passwordProblem } from "@/lib/password";
import { SUPABASE_CONFIGURED, createClient } from "@/lib/supabase";
import { ApiError, errorMessage } from "@/services/api";
import { acceptInvitation, previewInvitation } from "@/services/access";
import type { InvitationPreview } from "@/types/access";

type State =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "unusable"; title: string; text: string }
  | { kind: "ready"; invitation: InvitationPreview; signedInAs: string | null; name: string }
  | { kind: "sent"; email: string };

const UNUSABLE: Record<"accepted" | "expired" | "revoked", { title: string; text: string }> = {
  accepted: {
    title: "This invitation was already used",
    text: "Each invitation works once. If it was yours, sign in with the email it was sent to.",
  },
  expired: {
    title: "This invitation has expired",
    text: "Invitations work for a limited time. Ask whoever invited you to send a new one.",
  },
  revoked: {
    title: "This invitation was withdrawn",
    text: "It no longer works. Ask whoever invited you if you should have a new one.",
  },
};

const ROLE_NAMES: Record<string, string> = { admin: "an admin", recruiter: "a recruiter" };

/**
 * An invitation link. It shows which workspace it's for and the address it was sent to, then asks for a verified
 * sign-in with that address (an existing one, Google, or a new password, whose verification email comes back here)
 * and accepts it. The API checks everything again on accept: the link is single-use, expires, and works only for
 * the address it was sent to and the workspace and role it names.
 */
export function InviteAccept({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const here = `/invite/${encodeURIComponent(token)}`;

  const load = useCallback(async () => {
    let invitation: InvitationPreview;
    try {
      invitation = await previewInvitation(token);
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 404 || cause.status === 422)) return setState({ kind: "invalid" });
      return setState({ kind: "unusable", title: "We couldn't open this invitation", text: errorMessage(cause) });
    }
    if (invitation.state !== "open") return setState({ kind: "unusable", ...UNUSABLE[invitation.state] });
    if (invitation.organizationStatus === "suspended" || invitation.organizationStatus === "rejected") {
      return setState({
        kind: "unusable",
        title: "This workspace isn't available",
        text: `Contact ${SUPPORT_EMAIL} if you think this is a mistake.`,
      });
    }
    const user = SUPABASE_CONFIGURED ? (await createClient().auth.getUser()).data.user : null;
    // The name they gave when they made their sign-in, for an account that's new to Hirvello. It grants nothing.
    const name = typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : "";
    setState({ kind: "ready", invitation, signedInAs: user?.email?.toLowerCase() ?? null, name });
  }, [token]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  async function join(name: string) {
    setJoining(true);
    setError(null);
    try {
      const user = await acceptInvitation(token, name);
      window.location.replace(homePath(user));
    } catch (cause) {
      setJoining(false);
      if (cause instanceof ApiError && cause.status === 410) {
        const code = cause.code.replace("invitation_", "") as keyof typeof UNUSABLE;
        return setState({ kind: "unusable", ...(UNUSABLE[code] ?? UNUSABLE.expired) });
      }
      setError(errorMessage(cause));
    }
  }

  async function switchAccount() {
    if (SUPABASE_CONFIGURED) await createClient().auth.signOut({ scope: "local" });
    setError(null);
    setState({ kind: "loading" });
    await load();
  }

  if (state.kind === "loading") {
    return (
      <AuthCard eyebrow={AUDIENCE_EYEBROW.recruiter} title="Opening your invitation…">
        <div className="flex justify-center py-2 text-stone" role="status" aria-label="Loading">
          <LoaderCircle className="size-6 motion-safe:animate-spin" />
        </div>
      </AuthCard>
    );
  }

  if (state.kind === "invalid" || state.kind === "unusable") {
    const copy = state.kind === "invalid" ? { title: "This invitation link isn't valid", text: "Check that you have the whole link, or ask whoever invited you to send it again." } : state;
    return (
      <AuthCard eyebrow={AUDIENCE_EYEBROW.recruiter} title={copy.title} description={copy.text}>
        <div className="flex flex-col gap-3" data-testid="invitation-unusable">
          <Link href={loginPath({ audience: "recruiter" })} className={`${authLinkStyles} text-center text-sm`}>
            Sign in
          </Link>
        </div>
      </AuthCard>
    );
  }

  if (state.kind === "sent") {
    return (
      <AuthCard eyebrow={AUDIENCE_EYEBROW.recruiter} title="Check your email">
        <AuthAlert tone="success">
          We sent a link to <strong className="font-medium">{state.email}</strong>. Open it on this device to verify your
          address and join your team.
        </AuthAlert>
      </AuthCard>
    );
  }

  const { invitation, signedInAs, name } = state;
  const role = ROLE_NAMES[invitation.role] ?? invitation.role;
  const description = (
    <>
      Join <strong className="font-medium text-ink">{invitation.organization}</strong> on Hirvello as {role}. This
      invitation is for <strong className="font-medium text-ink">{invitation.email}</strong>.
    </>
  );

  if (signedInAs) {
    const matches = signedInAs === invitation.email;
    return (
      <AuthCard eyebrow={AUDIENCE_EYEBROW.recruiter} title="You're invited" description={description}>
        <div className="flex flex-col gap-3" data-testid="invitation-ready">
          {error && <AuthAlert>{error}</AuthAlert>}
          {matches ? (
            <Button size="lg" className="w-full" loading={joining} onClick={() => void join(name)}>
              {joining ? "Joining…" : `Join ${invitation.organization}`}
            </Button>
          ) : (
            <AuthAlert tone="info">
              You&apos;re signed in as <strong className="font-medium">{signedInAs}</strong>. Sign in with{" "}
              {invitation.email} to accept this invitation.
            </AuthAlert>
          )}
          <Button variant={matches ? "ghost" : "primary"} size="lg" className="w-full" onClick={() => void switchAccount()}>
            Use a different account
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      eyebrow={AUDIENCE_EYEBROW.recruiter}
      title="You're invited"
      description={description}
      footer={
        <p>
          Already have a Hirvello sign-in?{" "}
          <Link href={loginPath({ audience: "recruiter", next: here })} className={authLinkStyles}>
            Sign in
          </Link>
        </p>
      }
    >
      <div className="flex flex-col gap-5" data-testid="invitation-signed-out">
        <GoogleButton audience="recruiter" intent="signin" next={here} />
        <AuthDivider>or create your sign-in</AuthDivider>
        <InviteSignup email={invitation.email} next={here} onSent={(email) => setState({ kind: "sent", email })} />
      </div>
    </AuthCard>
  );
}

/** A new password sign-in for the invited address only. Its verification email comes back to the invitation. */
function InviteSignup({ email, next, onSent }: { email: string; next: string; onSent: (email: string) => void }) {
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);
  const [checked, setChecked] = useState(false);
  const problems = {
    fullName: fullName.trim() ? undefined : "Enter your name.",
    password: passwordProblem(password, email) ?? undefined,
  };
  const shown: Partial<typeof problems> = checked ? problems : {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (Object.values(problems).some(Boolean)) return;
    setPending(true);
    setError(null);
    setTaken(false);
    const { data, error: signUpError } = await createClient().auth.signUp({
      email,
      password,
      // A name to show. It grants nothing: the invitation decides the workspace and role.
      options: { emailRedirectTo: authRedirectUrl(next), data: { full_name: fullName.trim() } },
    });
    setPending(false);
    if (signUpError) return setError(authErrorMessage(signUpError));
    if (data.user && !data.session && data.user.identities?.length === 0) return setTaken(true);
    if (!data.session) return onSent(email);
    window.location.reload(); // only when the project skips email verification
  }

  if (!SUPABASE_CONFIGURED) return <AuthAlert>Creating a sign-in isn&apos;t available right now.</AuthAlert>;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {error && <AuthAlert>{error}</AuthAlert>}
      {taken && (
        <AuthAlert tone="info">
          This address already has a sign-in.{" "}
          <Link href={loginPath({ audience: "recruiter", next })} className="font-medium underline underline-offset-4">
            Sign in instead
          </Link>
          .
        </AuthAlert>
      )}
      <Field label="Email" htmlFor="invite-email">
        <Input id="invite-email" type="email" value={email} readOnly disabled />
      </Field>
      <Field label="Your name" htmlFor="invite-name" error={shown.fullName}>
        <Input
          id="invite-name"
          autoComplete="name"
          maxLength={100}
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          aria-invalid={Boolean(shown.fullName)}
          aria-describedby={shown.fullName ? fieldErrorId("invite-name") : undefined}
        />
      </Field>
      <Field label="Choose a password" htmlFor="invite-password" error={shown.password}>
        <PasswordInput
          id="invite-password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={Boolean(shown.password)}
          aria-describedby={shown.password ? fieldErrorId("invite-password") : undefined}
        />
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        {pending ? "Creating your sign-in…" : "Create sign-in"}
      </Button>
    </form>
  );
}
