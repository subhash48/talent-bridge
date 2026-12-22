import type { Metadata } from "next";

import { BillingContent } from "@/components/billing/BillingPage";
import { requireWorkspace } from "@/lib/session";

export const metadata: Metadata = { title: "Plan and billing" };

// The business's plan: everyone in the workspace sees it, its admin changes it.
export default async function HireBillingPage() {
  const user = await requireWorkspace("simple");
  return (
    <div className="max-w-4xl">
      <h1 className="text-[1.5rem] font-semibold tracking-tight text-ink sm:text-[1.75rem]">Plan and billing</h1>
      <p className="mt-1 mb-5 text-[0.9375rem] text-stone">
        {user.workspace?.name ?? "Your business"}: your plan, what it includes, and your invoices.
      </p>
      <BillingContent scope="workspace" />
    </div>
  );
}
