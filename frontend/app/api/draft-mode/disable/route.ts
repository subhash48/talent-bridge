import { draftMode } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { safeRedirectPath } from "@/lib/cms/shape";

/** Leaves preview mode (the bar at the top of a previewed page links here) and goes back to the published page. */
export async function GET(request: NextRequest) {
  (await draftMode()).disable();
  redirect(safeRedirectPath(request.nextUrl.searchParams.get("redirect")));
}
