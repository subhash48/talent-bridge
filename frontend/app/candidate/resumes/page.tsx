import type { Metadata } from "next";

import { ResumesView } from "@/components/career/ResumesView";

export const metadata: Metadata = { title: "Résumés" };

export default function Page() {
  return <ResumesView />;
}
