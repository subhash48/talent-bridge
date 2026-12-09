import type { Metadata } from "next";

import { MyGigsView } from "@/components/gigs/MyGigsView";

export const metadata: Metadata = { title: "My requests" };

export default function Page() {
  return <MyGigsView />;
}
