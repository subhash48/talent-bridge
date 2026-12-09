import type { Metadata } from "next";

import { ScreeningWorkspace } from "@/components/screening/ScreeningWorkspace";

export const metadata: Metadata = { title: "Screening" };

type Props = { searchParams: Promise<{ job?: string | string[] }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Evidence-first screening for one job (?job=), or the first open job. The API scopes every call to the workspace.
export default async function ScreeningPage({ searchParams }: Props) {
  const job = (await searchParams).job;
  const jobId = typeof job === "string" && UUID.test(job) ? job : null;
  return <ScreeningWorkspace key={jobId ?? "default"} jobId={jobId} />;
}
