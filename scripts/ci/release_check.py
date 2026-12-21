"""Was this exact code validated on staging? (docs/CI-CD.md, Releases)

    GH_TOKEN=... GITHUB_REPOSITORY=owner/repo python scripts/ci/release_check.py --sha <commit> [--branch origin/staging]

The token is GH_TOKEN (what the workflows pass, as for the gh CLI) or GITHUB_TOKEN.

The Staging Deployment workflow ends by setting the commit status `release/staging-validated` on the staging commit it
deployed and checked. A release is the same code reaching main, so this compares git trees, not commit ids: a merge
commit on main whose tree is identical to a validated staging commit's is that release, byte for byte. Anything else,
including a release that picked up one more change after staging validated it, is refused.

Exit codes: 0 validated (prints which staging commit and run), 1 not validated, 2 couldn't tell (API or git error).
Writes `validated_by=<sha>` to $GITHUB_OUTPUT when it is. Standard library only.
"""

import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request

CONTEXT = "release/staging-validated"


def git(*args: str) -> str:
    return subprocess.run(["git", *args], capture_output=True, text=True, check=True).stdout.strip()


def statuses(repo: str, sha: str, token: str) -> list[dict]:
    request = urllib.request.Request(
        f"https://api.github.com/repos/{repo}/commits/{sha}/statuses?per_page=100",
        headers={
            "authorization": f"Bearer {token}",
            "accept": "application/vnd.github+json",
            "user-agent": "hirvello-ci",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read())


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sha", required=True)
    parser.add_argument("--branch", default="origin/staging", help="where validated commits live")
    parser.add_argument("--depth", type=int, default=200, help="how many of the branch's commits to look through")
    args = parser.parse_args()
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN", "")
    if not repo or not token:
        print("::error::GITHUB_REPOSITORY and a token (GH_TOKEN or GITHUB_TOKEN) are needed to read commit statuses.")
        return 2
    try:
        args.sha = git("rev-parse", "--verify", f"{args.sha}^{{commit}}")
        tree = git("rev-parse", f"{args.sha}^{{tree}}")
        candidates = [args.sha] + git("log", f"-n{args.depth}", "--format=%H %T", args.branch).splitlines()
    except subprocess.CalledProcessError as error:
        print(f"::error::git: {error.stderr.strip()}")
        return 2
    same_tree = [args.sha] + [line.split()[0] for line in candidates[1:] if line.split()[1] == tree]
    try:
        for sha in dict.fromkeys(same_tree):  # in order, without repeats
            for status in statuses(repo, sha, token):  # newest first: the latest word on this context wins
                if status.get("context") != CONTEXT:
                    continue
                if status.get("state") == "success" and status.get("creator", {}).get("login") == "github-actions[bot]":
                    print(f"Validated on staging as {sha} ({status.get('target_url')}).")
                    out = os.environ.get("GITHUB_OUTPUT")
                    if out:
                        with open(out, "a", encoding="utf-8") as handle:
                            handle.write(f"validated_by={sha}\n")
                    return 0
                break
    except urllib.error.URLError as error:
        print(f"::error::GitHub API: {error}")
        return 2
    print(
        f"::error::{args.sha[:12]} isn't code that staging validated: no {args.branch} commit with the same tree has a "
        f"passing {CONTEXT} status. Merge into staging, let the Staging Deployment workflow pass, then release exactly "
        "that (docs/CI-CD.md, Releases)."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
