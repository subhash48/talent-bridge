import { redirect } from "next/navigation";

import { localPath, loginPath, parseAudience } from "@/lib/auth";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// The old Sign in chooser. There's one sign-in page now (/login), and the ways in are on /start; older links keep
// where they were going.
export default async function SignInRedirect({ searchParams }: Props) {
  const params = await searchParams;
  const next = localPath(typeof params.next === "string" ? params.next : null);
  redirect(loginPath({ audience: parseAudience(params.as), next }));
}
