"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { AuthAlert } from "@/components/auth/AuthAlert";
import { authLinkStyles } from "@/components/auth/AuthCard";
import { Button } from "@/components/ui/Button";
import { Field, fieldErrorId } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { homePath } from "@/lib/auth";
import { createClient } from "@/lib/supabase";
import { ApiError, errorMessage } from "@/services/api";
import { createWorkspace, getAccountStatus } from "@/services/accounts";
import { getCurrentUser } from "@/services/me";

type Loaded =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "blocked"; message: string; href: string; link: string };

/**
 * A small business's details, once its owner's email is verified: the business's name, where it is, their name, and
 * that they agree to Hirvello's terms. The API checks it all again, makes the Simple Hire workspace with them as its
 * admin, and limits how many one address can make. A new business can post at once; Hirvello verifies it before
 * lifting the limit on how many jobs are open on the board.
 */
export function WorkspaceSetupForm() {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const status = await getAccountStatus();
        if (status.account === "staff") {
          window.location.replace(homePath(await getCurrentUser()));
          return;
        }
        if (status.account === "candidate") {
          return setLoaded({
            kind: "blocked",
            message: "This sign-in is a candidate account. Set up your business with a different email address.",
            href: "/candidate",
            link: "Open your candidate portal",
          });
        }
        if (!status.emailVerified) {
          return setLoaded({
            kind: "blocked",
            message: "Verify your email first: open the link we sent you, then come back here.",
            href: "/login?as=business",
            link: "Back to sign in",
          });
        }
        const { data } = await createClient().auth.getUser();
        const said = data.user?.user_metadata?.full_name;
        setName(typeof said === "string" ? said.trim() : "");
        setLoaded({ kind: "ready" });
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) {
          return setLoaded({
            kind: "blocked",
            message: "Your sign-in has ended. Sign in again to set up your business.",
            href: "/login?as=business",
            link: "Sign in",
          });
        }
        setLoaded({ kind: "blocked", message: errorMessage(cause), href: "/", link: "Back to Hirvello" });
      }
    })();
  }, []);

  const problems = {
    company: company.trim() ? undefined : "Enter your business's name.",
    location: location.trim().length >= 2 ? undefined : "Enter where your business is, e.g. Austin, TX.",
    name: name.trim() ? undefined : "Enter your name.",
    agreed: agreed ? undefined : "Agree to the terms to continue.",
  };
  const shown: Partial<typeof problems> = checked ? problems : {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (Object.values(problems).some(Boolean)) return;
    setPending(true);
    setError(null);
    try {
      const user = await createWorkspace({ fullName: name, companyName: company, location, acceptedTerms: agreed });
      window.location.replace(homePath(user));
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(false);
    }
  }

  if (loaded.kind === "loading") {
    return (
      <div className="flex justify-center py-6 text-stone" role="status" aria-label="Loading">
        <LoaderCircle className="size-6 motion-safe:animate-spin" />
      </div>
    );
  }
  if (loaded.kind === "blocked") {
    return (
      <div className="flex flex-col gap-4">
        <AuthAlert tone="info">{loaded.message}</AuthAlert>
        <Link href={loaded.href} className={`${authLinkStyles} text-center text-sm`}>
          {loaded.link}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {error && <AuthAlert>{error}</AuthAlert>}
      <Field label="Business name" htmlFor="company" error={shown.company}>
        <Input
          id="company"
          autoComplete="organization"
          maxLength={120}
          value={company}
          onChange={(event) => setCompany(event.target.value)}
          aria-invalid={Boolean(shown.company)}
          aria-describedby={shown.company ? fieldErrorId("company") : undefined}
        />
      </Field>
      <Field label="Where is it?" htmlFor="location" error={shown.location}>
        <Input
          id="location"
          autoComplete="address-level2"
          maxLength={200}
          placeholder="City, State"
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          aria-invalid={Boolean(shown.location)}
          aria-describedby={shown.location ? fieldErrorId("location") : "location-hint"}
        />
      </Field>
      {!shown.location && (
        <p id="location-hint" className="-mt-4 text-xs text-faint">
          New jobs start with this location.
        </p>
      )}
      <Field label="Your name" htmlFor="name" error={shown.name}>
        <Input
          id="name"
          autoComplete="name"
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={Boolean(shown.name)}
          aria-describedby={shown.name ? fieldErrorId("name") : undefined}
        />
      </Field>
      <div>
        <label className="flex items-start gap-3 text-sm leading-relaxed text-charcoal">
          <input
            id="terms"
            type="checkbox"
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
            aria-invalid={Boolean(shown.agreed)}
            aria-describedby={shown.agreed ? "terms-error" : undefined}
            className="mt-1 size-4 shrink-0 accent-brand"
          />
          <span>
            I hire for this business, and I agree to Hirvello&apos;s{" "}
            <Link href="/terms" target="_blank" className={authLinkStyles}>
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" target="_blank" className={authLinkStyles}>
              Privacy Policy
            </Link>
            , including treating applicants&apos; details with care.
          </span>
        </label>
        {shown.agreed && (
          <p id="terms-error" className="mt-1.5 text-xs text-danger">
            {shown.agreed}
          </p>
        )}
      </div>
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending ? "Setting up Simple Hire…" : "Start hiring"}
      </Button>
    </form>
  );
}
