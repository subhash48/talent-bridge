import { Suspense } from "react";

import { BillingDashboard } from "@/components/billing/BillingDashboard";
import { errorMessage } from "@/services/api";
import { getBillingSummary } from "@/services/billing";
import type { BillingScope } from "@/types/billing";

/** A billing page's content: the summary is read on the server, then the dashboard takes over in the browser. */
export async function BillingContent({ scope }: { scope: BillingScope }) {
  const loaded = await getBillingSummary(scope).then(
    (summary) => ({ summary, error: undefined }),
    (error: unknown) => ({ summary: null, error: errorMessage(error) }),
  );
  return (
    // The dashboard reads the address (?plan=, ?checkout=success) in the browser.
    <Suspense>
      <BillingDashboard scope={scope} initial={loaded.summary} initialError={loaded.error} />
    </Suspense>
  );
}
