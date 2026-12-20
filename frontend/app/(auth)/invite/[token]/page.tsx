import type { Metadata } from "next";

import { InviteAccept } from "@/components/auth/InviteAccept";

export const metadata: Metadata = { title: "Your invitation", robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

// An invitation link from Hirvello or a workspace admin. Everything about it (whose it is, whether it still works,
// which workspace and role it gives) is the API's to say; the page only shows it and asks for the right sign-in.
export default async function InvitationPage({ params }: Props) {
  const { token } = await params;
  return <InviteAccept token={token} />;
}
