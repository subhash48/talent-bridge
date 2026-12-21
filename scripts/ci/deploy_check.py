"""Checks one deployed Hirvello app: it answers, it runs the expected commit, and its basic routes work.

    python scripts/ci/deploy_check.py backend  https://api.example --sha <commit> [--expect-database postgresql]
    python scripts/ci/deploy_check.py frontend https://web.example --sha <commit> [--forbid <text> ...]

backend   /health says ok and names the commit (RAILWAY_GIT_COMMIT_SHA, or app/BUILD_COMMIT for a deploy from
          GitHub Actions), /health/ready reaches the database, the job board's search answers, and an API route
          refuses a request without a token (401), so sign-in is enforced.
frontend  /healthz names the commit (VERCEL_GIT_COMMIT_SHA or NEXT_PUBLIC_COMMIT_SHA), and the home page and the job
          board render. With
          --forbid, the home page and its scripts must not contain that text: a preview or staging build must never
          point at the production API or Supabase project.

The commit is polled until it matches (--timeout seconds), since a domain can take a moment to move to a new
deployment. --allow-unknown-commit accepts a deployment too old to report its commit (rollbacks to versions from
before /health and /healthz named it), but never a different commit.

Vercel protects previews behind its sign-in. Set VERCEL_AUTOMATION_BYPASS_SECRET (Vercel > Settings > Deployment
Protection > Protection Bypass for Automation) and it's sent with every request. Exit codes: 0 checked and healthy,
1 a check failed, 3 the deployment is protected and no bypass secret was given (nothing was checked).

Standard library only. Writes a short report to $GITHUB_STEP_SUMMARY when it's set.
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

PROTECTED = 3
results: list[tuple[bool, str]] = []


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def get(url: str, *, token: str | None = None, hops: int = 5) -> tuple[int, dict[str, str], bytes]:
    """GET without following redirects off the site, so Vercel's sign-in page is never mistaken for the app."""
    headers = {"user-agent": "hirvello-deploy-check", "cache-control": "no-cache"}
    bypass = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET")
    if bypass:
        headers["x-vercel-protection-bypass"] = bypass
    if token:
        headers["authorization"] = f"Bearer {token}"
    try:
        with OPENER.open(urllib.request.Request(url, headers=headers), timeout=30) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        location = error.headers.get("location", "")
        if 300 <= error.code < 400 and location and hops > 0:
            target = urllib.parse.urljoin(url, location)
            if urllib.parse.urlsplit(target).netloc == urllib.parse.urlsplit(url).netloc:
                return get(target, token=token, hops=hops - 1)
        return error.code, dict(error.headers), error.read()
    except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
        return 0, {}, str(error).encode()


def is_protected(status: int, headers: dict[str, str]) -> bool:
    location = {k.lower(): v for k, v in headers.items()}.get("location", "")
    return status == 401 or (300 <= status < 400 and "vercel.com/sso-api" in location)


def check(ok: bool, what: str) -> bool:
    results.append((ok, what))
    print(("PASS " if ok else "FAIL ") + what, flush=True)
    return ok


def poll_commit(url: str, sha: str, timeout: int, allow_unknown: bool) -> tuple[str, dict]:
    """Wait for the health route to name `sha`. Returns ("ok" | "unknown" | "protected" | "failed", last body)."""
    deadline = time.monotonic() + timeout
    body: dict = {}
    seen = "nothing"
    while True:
        status, headers, raw = get(url)
        if is_protected(status, headers):
            return "protected", body
        if status == 200:
            try:
                body = json.loads(raw)
            except ValueError:
                body = {}
            live = body.get("commit")
            seen = live or "no commit"
            if live and sha and live == sha:
                return "ok", body
            if not live and allow_unknown and body.get("status") == "ok":
                return "unknown", body
            if not sha and body.get("status") == "ok":
                return "ok", body
        elif status == 404 and allow_unknown:
            return "unknown", body
        else:
            seen = f"HTTP {status}"
        if time.monotonic() >= deadline:
            print(f"{url} still shows {seen} after {timeout}s", flush=True)
            return "failed", body
        time.sleep(10)


def check_backend(base: str, args: argparse.Namespace) -> int:
    state, health = poll_commit(f"{base}/health", args.sha, args.timeout, args.allow_unknown_commit)
    if state == "protected":
        print(f"{base} is protected and no bypass secret was given: not checked.")
        return PROTECTED
    expected = args.sha or "any commit"
    check(state in {"ok", "unknown"}, f"/health is ok and runs {expected} (it says {health.get('commit')})")
    if state == "unknown":
        print("::warning::This deployment doesn't report its commit (it predates /health naming it).")
    if args.expect_database:
        check(
            health.get("database") == args.expect_database,
            f"the API uses {args.expect_database} ({health.get('database')})",
        )
    status, _, raw = get(f"{base}/health/ready")
    if status == 404 and args.allow_unknown_commit:
        print("::warning::This deployment has no /health/ready (it predates it): the database wasn't checked.")
    else:
        try:
            ready = json.loads(raw) if status == 200 else {}
        except ValueError:
            ready = {}
        check(status == 200 and ready.get("database") == "ok", f"/health/ready reaches the database (HTTP {status})")
    status, _, raw = get(f"{base}/api/v1/careers/search?limit=1")
    try:
        board = json.loads(raw) if status == 200 else {}
    except ValueError:
        board = {}
    check(status == 200 and isinstance(board.get("items"), list), f"the job board's search answers (HTTP {status})")
    status, _, _ = get(f"{base}/api/v1/me")
    check(status == 401, f"an API route refuses a request without a token (HTTP {status}, expected 401)")
    return 0


def check_frontend(base: str, args: argparse.Namespace) -> int:
    state, health = poll_commit(f"{base}/healthz", args.sha, args.timeout, args.allow_unknown_commit)
    if state == "protected":
        print(f"{base} is protected (Vercel Authentication) and no bypass secret was given: not checked.")
        return PROTECTED
    expected = args.sha or "any commit"
    check(state in {"ok", "unknown"}, f"/healthz runs {expected} (it says {health.get('commit')})")
    if state == "unknown":
        print("::warning::This deployment doesn't report its commit (it predates /healthz).")
    status, headers, home = get(f"{base}/")
    content_type = {k.lower(): v for k, v in headers.items()}.get("content-type", "")
    check(status == 200 and "text/html" in content_type, f"the home page renders (HTTP {status})")
    status, _, _ = get(f"{base}/jobs")
    check(status == 200, f"the job board page renders (HTTP {status})")
    if args.forbid:
        html = home.decode("utf-8", errors="ignore")
        scripts = sorted(set(re.findall(r"/_next/static/[^\"'\s]+\.js", html)))[:60]
        texts = [html] + [
            get(urllib.parse.urljoin(base + "/", src))[2].decode("utf-8", errors="ignore") for src in scripts
        ]
        for forbidden in args.forbid:
            found = any(forbidden in text for text in texts)
            check(not found, f"no reference to {forbidden} in the page or its {len(scripts)} scripts")
    return 0


def summary(kind: str, base: str, outcome: int) -> None:
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not path:
        return
    lines = [f"### {kind.capitalize()} check: {base}", ""]
    if outcome == PROTECTED:
        lines.append("Not checked: the deployment is protected and no bypass secret was given.")
    lines += [f"- {'✅' if ok else '❌'} {what}" for ok, what in results]
    with open(path, "a", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("kind", choices=["backend", "frontend"])
    parser.add_argument("url", help="the deployment's base URL")
    parser.add_argument("--sha", default="", help="the commit that must be live (empty: any)")
    parser.add_argument("--timeout", type=int, default=300, help="seconds to wait for that commit")
    parser.add_argument("--allow-unknown-commit", action="store_true")
    parser.add_argument("--expect-database", help="backend: the database /health must report, e.g. postgresql")
    parser.add_argument("--forbid", action="append", default=[], help="frontend: text that must not appear")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    outcome = check_backend(base, args) if args.kind == "backend" else check_frontend(base, args)
    summary(args.kind, base, outcome)
    if outcome == PROTECTED:
        return PROTECTED
    return 0 if results and all(ok for ok, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
