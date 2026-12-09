import type { Metadata } from "next";

import { SavedView } from "@/components/career/SavedView";

export const metadata: Metadata = { title: "Saved & alerts" };

export default function Page() {
  return <SavedView />;
}
