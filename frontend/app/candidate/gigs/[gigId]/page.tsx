import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ManageGigView } from "@/components/gigs/ManageGigView";
import { isUuid } from "@/lib/selected-application";

export const metadata: Metadata = { title: "My request" };

// One of the signed-in person's own requests. The API answers 404 for anyone else's.
export default async function Page({ params }: { params: Promise<{ gigId: string }> }) {
  const { gigId } = await params;
  if (!isUuid(gigId)) notFound();
  return <ManageGigView key={gigId} gigId={gigId} />;
}
