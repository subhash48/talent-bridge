import { useSyncExternalStore } from "react";

// Whether this browser holds a Supabase session, read from the session cookie's name alone. It only decides which
// links the public header offers: every page and the API check the session itself.
const hasSession = () => /(?:^|;\s*)sb-[^=;]*-auth-token(?:\.\d+)?=/.test(document.cookie);

// The cookie changes in other tabs and on sign-out, so look again whenever the window is focused.
const subscribe = (onChange: () => void) => {
  window.addEventListener("focus", onChange);
  return () => window.removeEventListener("focus", onChange);
};

/** False on the server and for the first render, so the page hydrates as signed out and then settles. */
export function useSignedIn(): boolean {
  return useSyncExternalStore(subscribe, hasSession, () => false);
}
