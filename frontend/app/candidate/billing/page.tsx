import type { Metadata } from "next";

import { BillingContent } from "@/components/billing/BillingPage";
import { CandidateHeader } from "@/components/candidate/CandidateHeader";

export const metadata: Metadata = { title: "Plan and billing" };

// The candidate's own plan. Applying for jobs is free on every plan; plans add AI help.
export default function CandidateBillingPage() {
  return (
    <div className="max-w-4xl">
      <CandidateHeader title="Plan and billing" subtitle="Your plan, your AI credits and your invoices. Applying for jobs is always free." />
      <BillingContent scope="candidate" />
    </div>
  );
}
