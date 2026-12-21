// The deploy checks and the rollback workflow (docs/CI-CD.md) read this to confirm which commit is live. Vercel sets
// VERCEL_GIT_COMMIT_SHA for every deployment it builds from git; a deploy from GitHub Actions builds with
// NEXT_PUBLIC_COMMIT_SHA instead (a commit id is public anyway). Elsewhere it's null.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok", commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_COMMIT_SHA || null },
    { headers: { "cache-control": "no-store" } },
  );
}
