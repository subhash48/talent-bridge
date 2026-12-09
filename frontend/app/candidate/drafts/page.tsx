import type { Metadata } from "next";

import { DraftsView } from "@/components/career/DraftsView";

export const metadata: Metadata = { title: "Drafts" };

export default function Page() {
  return <DraftsView />;
}
