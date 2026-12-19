"use client";

import dynamic from "next/dynamic";

// Its own chunk, fetched only when a previewed page renders this.
const VisualEditingClient = dynamic(() => import("@/components/cms/VisualEditingClient"), { ssr: false });

export function PreviewEditing() {
  return <VisualEditingClient />;
}
