import type { Metadata } from "next";

import { BillingContent } from "@/components/billing/BillingPage";
import { RecruiterHeader } from "@/components/recruiter/RecruiterHeader";

export const metadata: Metadata = { title: "Plan and billing" };

// The workspace's plan: every member sees it, its admins change it (the API refuses anyone else).
export default function RecruiterBillingPage() {
  return (
    <div className="max-w-4xl">
      <RecruiterHeader title="Plan and billing" subtitle="Your workspace's plan, seats, AI credits and invoices." />
      <BillingContent scope="workspace" />
    </div>
  );
}
