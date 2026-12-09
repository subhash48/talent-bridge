import type { Metadata } from "next";

import { TrackerView } from "@/components/career/TrackerView";

export const metadata: Metadata = { title: "Application tracker" };

export default function Page() {
  return <TrackerView />;
}
