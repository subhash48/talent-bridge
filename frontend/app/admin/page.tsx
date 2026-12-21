import type { Metadata } from "next";

import { AdminPortal } from "@/components/admin/AdminPortal";

export const metadata: Metadata = { title: "Organizations" };

export default function AdminPage() {
  return <AdminPortal />;
}
