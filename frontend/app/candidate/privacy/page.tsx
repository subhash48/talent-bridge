import type { Metadata } from "next";

import { PrivacyView } from "@/components/career/PrivacyView";

export const metadata: Metadata = { title: "Privacy" };

export default function Page() {
  return <PrivacyView />;
}
