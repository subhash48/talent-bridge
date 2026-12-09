import type { Metadata } from "next";

import { GigRequestForm } from "@/components/gigs/GigRequestForm";

export const metadata: Metadata = { title: "Post a request" };

export default function Page() {
  return <GigRequestForm />;
}
