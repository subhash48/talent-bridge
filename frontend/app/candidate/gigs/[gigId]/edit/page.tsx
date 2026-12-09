import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GigRequestForm } from "@/components/gigs/GigRequestForm";
import { isUuid } from "@/lib/selected-application";
import { getGig } from "@/services/gigs";

export const metadata: Metadata = { title: "Edit request" };

export default async function Page({ params }: { params: Promise<{ gigId: string }> }) {
  const { gigId } = await params;
  if (!isUuid(gigId)) notFound();
  const gig = await getGig(gigId, true);
  if (!gig || !gig.isOwner) notFound();
  return <GigRequestForm existing={gig} />;
}
