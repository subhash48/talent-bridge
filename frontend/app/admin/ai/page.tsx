import type { Metadata } from "next";

import { AdminAI } from "@/components/admin/AdminAI";

export const metadata: Metadata = { title: "AI providers" };

export default function AdminAIPage() {
  return <AdminAI />;
}
