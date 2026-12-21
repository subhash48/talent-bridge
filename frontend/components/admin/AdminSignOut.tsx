"use client";

import { useSignOut } from "@/hooks/useSignOut";

export function AdminSignOut() {
  const { signOut, signingOut } = useSignOut(null);
  return (
    <button
      type="button"
      disabled={signingOut}
      onClick={() => void signOut()}
      className="rounded-md px-2 py-1 font-medium text-charcoal transition-colors hover:text-ink disabled:opacity-60"
    >
      {signingOut ? "Signing out…" : "Sign out"}
    </button>
  );
}
