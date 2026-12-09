"use client";

import { Bell, BellRing } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useBoard } from "@/components/jobs/BoardNavigation";
import { alertName, alertQueryFrom } from "@/components/jobs/board";
import { Button, buttonStyles } from "@/components/ui/Button";
import { errorMessage } from "@/services/api";
import { createAlert } from "@/services/career";

/**
 * Save this search as a job alert: a signed-in candidate's new matches then show in their portal. Signed out, it
 * leads to sign in and back. Hidden on the plain board (an alert on every job would be noise).
 */
export function SaveSearch({ viewer, signInHref }: { viewer: "candidate" | "employer" | "anonymous"; signInHref: string }) {
  const { query } = useBoard();
  const [state, setState] = useState<{ saved?: boolean; error?: string; saving?: boolean }>({});
  const alert = alertQueryFrom(query);
  if (!alert || viewer === "employer") return null;
  if (viewer === "anonymous") {
    return (
      <Link href={signInHref} className={buttonStyles({ variant: "ghost", size: "sm" })}>
        <Bell aria-hidden /> Sign in to save this search
      </Link>
    );
  }
  if (state.saved) {
    return (
      <Link href="/candidate/saved" className={buttonStyles({ variant: "ghost", size: "sm" })}>
        <BellRing aria-hidden /> Alert saved: see it in your portal
      </Link>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        disabled={state.saving}
        onClick={async () => {
          setState({ saving: true });
          try {
            await createAlert(alertName(query), alert);
            setState({ saved: true });
          } catch (error) {
            setState({ error: errorMessage(error) });
          }
        }}
      >
        <Bell aria-hidden /> {state.saving ? "Saving…" : "Save this search"}
      </Button>
      {state.error && <span role="alert" className="text-[12.5px] text-danger">{state.error}</span>}
    </span>
  );
}
