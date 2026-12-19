// The deploy checks and the rollback workflow (docs/CI-CD.md) read this to confirm which commit is live. Vercel sets
// VERCEL_GIT_COMMIT_SHA for every deployment built from git; elsewhere it's null.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok", commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null },
    { headers: { "cache-control": "no-store" } },
  );
}
