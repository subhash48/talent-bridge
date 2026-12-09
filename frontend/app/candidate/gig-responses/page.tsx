import type { Metadata } from "next";
import { Suspense } from "react";

import { MyResponsesView } from "@/components/gigs/MyResponsesView";

export const metadata: Metadata = { title: "My responses" };

export default function Page() {
  return (
    <Suspense>
      <MyResponsesView />
    </Suspense>
  );
}
