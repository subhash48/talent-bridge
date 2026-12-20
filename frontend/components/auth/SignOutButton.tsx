"use client";

import { Button } from "@/components/ui/Button";
import { useSignOut } from "@/hooks/useSignOut";
import type { Audience } from "@/lib/auth";

/** Ends this browser's session and goes back to sign in, for pages outside the portals (/account, /invite). */
export function SignOutButton({ audience = null, label = "Sign out" }: { audience?: Audience | null; label?: string }) {
  const { signOut, signingOut } = useSignOut(audience);
  return (
    <Button variant="secondary" size="lg" className="w-full" disabled={signingOut} onClick={() => void signOut()}>
      {signingOut ? "Signing out…" : label}
    </Button>
  );
}
