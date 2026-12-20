"""Checks a deployed Hirvello environment, end to end, against its real services (docs/CI-CD.md, Live checks).

    python scripts/ci/live_checks.py --tier production --web https://hirvello.com --api https://api.example [--sha <commit>]
    python scripts/ci/live_checks.py --tier staging    --web https://staging.hirvello.com --api https://... [--sha ...]

Both tiers, read-only (GET and OPTIONS only, nothing written, no email, no AI call):
  website   the public pages and robots.txt/sitemap.xml answer; signed-out portal pages send to sign-in; the page's own
            scripts and styles load; the security headers are served; /healthz names the commit; on staging,
            robots.txt shuts crawlers out and nothing points at production (--forbid).
  API       /health and /health/ready (the database answers), the job board, a protected route refuses no token,
            CORS refuses another site.
  Supabase  (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) Auth answers and Google sign-in is switched on; the REST API
            with the publishable key reads no row of Hirvello's tables (row-level security, as in tests/test_rls.py).
  Sanity    (SANITY_PROJECT_ID, SANITY_DATASET) published content is readable and no draft is readable without a token.

Staging only, with its synthetic test accounts (LIVE_TEST_PASSWORD and LIVE_*_EMAIL, docs/CI-CD.md): real Supabase
sign-ins (Supabase Auth, not the e2e stand-in): each account reaches its own side of the API and is refused the
others; an account Hirvello hasn't linked is refused (it would be sent to recruiter onboarding, never let in); a
wrong password and an unknown address get the same answer. Production never signs anyone in.

Staging only, with --live-ai: one real AI request. The test candidate asks for coaching on one practice interview
answer (for the first job on the board; the answer isn't stored), and the coaching must come from the AI provider,
not the rules fallback. One request per run: it costs a fraction of a cent on staging's AI key.

Exit codes: 0 everything passed, 1 something failed. Warnings don't fail the run. Standard library only.
"""

import argparse
import importlib
import json
import os
import re
import sys
import urllib.parse
from pathlib import Path

# deploy_check.py, next to this file: the same GET that never follows a redirect off the site.
sys.path.insert(0, str(Path(__file__).resolve().parent))
get = importlib.import_module("deploy_check").get

PUBLIC_PAGES = [
    "/",
    "/product",
    "/for-recruiters",
    "/for-small-businesses",
    "/for-candidates",
    "/pricing",
    "/about",
    "/contact",
    "/blog",
    "/jobs",
    "/gigs",
    "/start",
    "/login",
    "/signup",
    "/signup/business",
    "/forgot-password",
    "/onboarding/recruiter",
    "/privacy",
    "/terms",
]
SIGNED_IN_PAGES = ["/candidate", "/recruiter/today", "/hire", "/admin", "/account"]
# Tables whose rows would matter most if row-level security ever let the publishable key read them.
PRIVATE_TABLES = [
    "users",
    "candidates",
    "applications",
    "messages",
    "companies",
    "workspace_invitations",
    "audit_events",
    "candidate_resumes",
    "interviews",
]
REQUIRED_HEADERS = {
    "x-content-type-options": lambda v: v == "nosniff",
    "referrer-policy": lambda v: bool(v),
    "content-security-policy": lambda v: "frame-ancestors" in v,
    "strict-transport-security": lambda v: v.startswith("max-age="),
}

results: list[tuple[str, bool, str]] = []
warnings: list[str] = []


def check(area: str, ok: bool, what: str) -> bool:
    results.append((area, ok, what))
    print(f"{'PASS' if ok else 'FAIL'} [{area}] {what}", flush=True)
    return ok


def warn(what: str) -> None:
    warnings.append(what)
    print(f"::warning::{what}", flush=True)


def lower(headers: dict[str, str]) -> dict[str, str]:
    return {k.lower(): v for k, v in headers.items()}


def json_of(raw: bytes) -> object:
    try:
        return json.loads(raw)
    except ValueError:
        return None


def request(url: str, *, method: str = "GET", headers: dict[str, str] | None = None, data: dict | None = None):
    """For the few calls deploy_check.get can't make (OPTIONS, Supabase's headers, sign-in)."""
    import urllib.error
    import urllib.request

    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(
        url, data=body, method=method, headers={"user-agent": "hirvello-live-checks", **(headers or {})}
    )
    if body:
        req.add_header("content-type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return response.status, lower(dict(response.headers)), response.read()
    except urllib.error.HTTPError as error:
        return error.code, lower(dict(error.headers)), error.read()
    except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
        return 0, {}, str(error).encode()


def website(args: argparse.Namespace) -> None:
    web = args.web.rstrip("/")
    for page in PUBLIC_PAGES:
        status, _, _ = get(web + page)
        check("website", 200 <= status < 400, f"{page} answers (HTTP {status})")
    for page in SIGNED_IN_PAGES:
        status, headers, _ = get(web + page, hops=0)
        location = lower(headers).get("location", "")
        check(
            "website",
            300 <= status < 400 and "/login" in location or status in (401, 403),
            f"{page} signed out goes to sign-in (HTTP {status} {location[:60]})",
        )

    status, headers, raw = get(web + "/")
    headers = lower(headers)
    html = raw.decode("utf-8", errors="ignore")
    for name, valid in REQUIRED_HEADERS.items():
        check(
            "security",
            valid(headers.get(name, "")),
            f"the home page sends {name} ({headers.get(name, 'missing')[:60]})",
        )
    assets = sorted(set(re.findall(r"/_next/static/[^\"'\s]+\.(?:js|css)", html)))[:8]
    check("website", bool(assets), f"the home page links its scripts and styles ({len(assets)} checked)")
    for asset in assets:
        status, _, _ = get(web + asset)
        check("website", status == 200, f"{asset[:70]} loads (HTTP {status})")

    status, _, raw = get(web + "/healthz")
    health = json_of(raw) or {}
    live = health.get("commit") if isinstance(health, dict) else None
    if args.sha:
        check("website", status == 200 and live == args.sha, f"/healthz runs {args.sha} (it says {live})")
    else:
        check("website", status == 200, f"/healthz answers (HTTP {status})")
        if not live:
            warn("/healthz names no commit: this build can't say which version it is")

    status, headers, raw = get(web + "/robots.txt")
    robots = raw.decode("utf-8", errors="ignore")
    if args.tier == "production":
        check(
            "seo",
            status == 200 and "Sitemap:" in robots and not re.search(r"(?m)^Disallow:\s*/\s*$", robots),
            "robots.txt lets crawlers in and names the sitemap",
        )
        status, _, raw = get(web + "/sitemap.xml")
        check("seo", status == 200 and b"<urlset" in raw, f"sitemap.xml is a sitemap (HTTP {status})")
    else:
        check(
            "seo",
            status == 200 and re.search(r"(?m)^Disallow:\s*/\s*$", robots) is not None,
            "robots.txt shuts crawlers out",
        )
        check(
            "seo",
            "noindex" in lower(headers).get("x-robots-tag", "") or "noindex" in html,
            "pages say noindex (X-Robots-Tag or meta robots)",
        )

    if args.forbid:
        scripts = [web + a for a in assets if a.endswith(".js")]
        texts = [html] + [get(src)[2].decode("utf-8", errors="ignore") for src in scripts]
        for forbidden in args.forbid:
            host = urllib.parse.urlsplit(forbidden).netloc or forbidden
            check("isolation", not any(host in text for text in texts), f"nothing on the page points at {host}")


def api(args: argparse.Namespace) -> None:
    base = args.api.rstrip("/")
    status, _, raw = get(base + "/health")
    health = json_of(raw) or {}
    check("api", status == 200 and health.get("status") == "ok", f"/health is ok (HTTP {status})")
    if args.sha:
        check("api", health.get("commit") == args.sha, f"/health runs {args.sha} (it says {health.get('commit')})")
    check("api", health.get("database") == "postgresql", f"the API uses Postgres ({health.get('database')})")
    if health.get("ai_provider") == "mock":
        warn("the API's AI provider is the mock: AI answers are canned on this environment")
    status, _, raw = get(base + "/health/ready")
    ready = json_of(raw) or {}
    check(
        "database",
        status == 200 and ready.get("database") == "ok",
        f"/health/ready reaches the database (HTTP {status})",
    )
    status, _, raw = get(base + "/api/v1/careers/search?limit=1")
    board = json_of(raw) or {}
    check(
        "api", status == 200 and isinstance(board.get("items"), list), f"the job board's search answers (HTTP {status})"
    )
    status, _, _ = get(base + "/api/v1/me")
    check("auth", status == 401, f"a protected route refuses a request without a token (HTTP {status})")
    status, _, _ = get(base + "/api/v1/me", token="not-a-real-token")
    check("auth", status == 401, f"a protected route refuses a forged token (HTTP {status})")
    status, headers, _ = request(
        base + "/api/v1/me",
        method="OPTIONS",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    check("security", "access-control-allow-origin" not in headers, "CORS refuses another site")
    status, _, _ = get(base + "/docs")
    if status == 200:
        warn("the API's interactive docs (/docs) are public on this environment")


def supabase(args: argparse.Namespace) -> None:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")
    if not url or not key:
        warn("SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY isn't set: Supabase wasn't checked")
        return
    status, _, raw = request(url + "/auth/v1/settings", headers={"apikey": key})
    settings = json_of(raw) or {}
    external = settings.get("external", {}) if isinstance(settings, dict) else {}
    check("auth", status == 200, f"Supabase Auth answers (HTTP {status})")
    check("auth", external.get("email") is True, "email and password sign-in is on")
    check("auth", external.get("google") is True, "Google sign-in is on")
    for table in PRIVATE_TABLES:
        status, _, raw = request(f"{url}/rest/v1/{table}?select=*&limit=1", headers={"apikey": key})
        rows = json_of(raw)
        exposed = status == 200 and isinstance(rows, list) and len(rows) > 0
        check("rls", not exposed, f"the publishable key reads no row of {table} (HTTP {status})")


def sanity(_: argparse.Namespace) -> None:
    project = os.environ.get("SANITY_PROJECT_ID", "").strip()
    dataset = os.environ.get("SANITY_DATASET", "production").strip()
    if not project:
        warn("SANITY_PROJECT_ID isn't set: the Marketing Studio's content wasn't checked")
        return
    base = f"https://{project}.apicdn.sanity.io/v2025-02-19/data/query/{dataset}?query="
    status, _, raw = request(base + urllib.parse.quote("count(*[!(_id in path('drafts.**'))])"))
    published = (json_of(raw) or {}).get("result") if status == 200 else None
    check("cms", isinstance(published, int), f"published content is readable (HTTP {status}, {published} documents)")
    status, _, raw = request(base + urllib.parse.quote("count(*[_id in path('drafts.**')])"))
    drafts = (json_of(raw) or {}).get("result") if status == 200 else None
    check("cms", status in (200, 401, 403) and not drafts, f"no draft is readable without a token ({drafts or 0})")


def sign_in(email: str, password: str) -> tuple[int, dict]:
    url = os.environ["SUPABASE_URL"].rstrip("/")
    status, _, raw = request(
        f"{url}/auth/v1/token?grant_type=password",
        method="POST",
        headers={"apikey": os.environ["SUPABASE_PUBLISHABLE_KEY"]},
        data={"email": email, "password": password},
    )
    body = json_of(raw)
    return status, body if isinstance(body, dict) else {}


def accounts(args: argparse.Namespace) -> None:
    password = os.environ.get("LIVE_TEST_PASSWORD", "")
    people = {
        kind: os.environ.get(f"LIVE_{kind.upper()}_EMAIL", "").strip()
        for kind in ("candidate", "business", "recruiter", "unlinked")
    }
    if not password or not os.environ.get("SUPABASE_URL") or not any(people.values()):
        warn(
            "no staging test accounts are configured (LIVE_TEST_PASSWORD, LIVE_*_EMAIL): real sign-ins weren't checked"
        )
        return
    base = args.api.rstrip("/") + "/api/v1"
    # route -> who may use it; everyone else must be refused (403)
    # A small business sees its own workspace's applicants on /candidates, as a recruiting team sees its own.
    sides = {
        "/candidate/me": {"candidate"},
        "/candidates?limit=1": {"recruiter", "business"},
        "/admin/organizations": set(),
    }
    for kind, email in people.items():
        if not email:
            continue
        status, session = sign_in(email, password)
        token = session.get("access_token")
        if not check("auth", status == 200 and bool(token), f"{kind}: signs in with Supabase Auth (HTTP {status})"):
            continue
        status, _, raw = get(base + "/me", token=token)
        me = json_of(raw) or {}
        if kind == "unlinked":
            check(
                "auth",
                status == 403,
                f"unlinked: an account Hirvello hasn't set up is refused (HTTP {status}), never let in",
            )
            continue
        check("auth", status == 200, f"{kind}: /me answers (HTTP {status}, role {me.get('role')})")
        for route, allowed in sides.items():
            status, _, _ = get(base + route, token=token)
            if kind in allowed:
                check("authorization", status == 200, f"{kind}: reaches {route} (HTTP {status})")
            else:
                check("authorization", status in (401, 403, 404), f"{kind}: refused {route} (HTTP {status})")
    known = next((e for e in people.values() if e), "")
    status_wrong, wrong = sign_in(known, password + "-wrong")
    status_unknown, unknown = sign_in(f"nobody-{os.getpid()}@example.invalid", password)
    same = status_wrong == status_unknown and wrong.get("error_code") == unknown.get("error_code")
    check(
        "auth",
        status_wrong >= 400 and same,
        f"a wrong password and an unknown address get the same answer ({status_wrong}/{status_unknown})",
    )


def live_ai(args: argparse.Namespace) -> None:
    email = os.environ.get("LIVE_CANDIDATE_EMAIL", "").strip()
    password = os.environ.get("LIVE_TEST_PASSWORD", "")
    if not email or not password or not os.environ.get("SUPABASE_URL"):
        check("ai", False, "--live-ai needs the staging candidate account (LIVE_CANDIDATE_EMAIL, LIVE_TEST_PASSWORD)")
        return
    base = args.api.rstrip("/") + "/api/v1"
    _, session = sign_in(email, password)
    status, _, raw = get(base + "/careers/search?limit=1")
    items = (json_of(raw) or {}).get("items") or [] if status == 200 else []
    if not check(
        "ai", bool(items) and bool(session.get("access_token")), "a job and a signed-in candidate to ask about"
    ):
        return
    status, _, raw = request(
        base + "/copilot/interview/practice",
        method="POST",
        headers={"authorization": f"Bearer {session['access_token']}"},
        data={
            "job_id": items[0]["id"],
            "question": "Tell me about a time you solved a hard problem.",
            "answer": "I traced a slow report to a missing index, added it, and cut the run from minutes to seconds.",
        },
    )
    body = json_of(raw) or {}
    points = body.get("points") if isinstance(body, dict) else None
    check(
        "ai",
        status == 200 and bool(points) and body.get("generator") == "ai",
        f"the AI provider coaches a practice answer (HTTP {status}, generator {body.get('generator')}, "
        f"{len(points or [])} points)" + ("" if status != 422 else ": does the test candidate have a résumé?"),
    )


def summary(args: argparse.Namespace) -> None:
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not path:
        return
    failed = [r for r in results if not r[1]]
    lines = [f"### Live checks: {args.tier} ({len(results) - len(failed)}/{len(results)} passed)", ""]
    lines += ["| | Area | Check |", "| --- | --- | --- |"]
    lines += [f"| {'✅' if ok else '❌'} | {area} | {what.replace('|', '/')} |" for area, ok, what in results]
    lines += [""] + [f"> ⚠️ {w}" for w in warnings]
    with open(path, "a", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--tier", choices=["staging", "production"], required=True)
    parser.add_argument("--web", required=True, help="the website's base URL")
    parser.add_argument("--api", required=True, help="the API's base URL (without /api/v1)")
    parser.add_argument("--sha", default="", help="the commit both must run (empty: don't check)")
    parser.add_argument("--forbid", action="append", default=[], help="a host the website must not reference")
    parser.add_argument("--live-ai", action="store_true", help="staging: one real AI request (see above)")
    args = parser.parse_args()
    if args.live_ai and args.tier != "staging":
        parser.error("--live-ai runs on staging only: production smoke tests make no AI request")
    website(args)
    api(args)
    supabase(args)
    sanity(args)
    if args.tier == "staging":
        accounts(args)
        if args.live_ai:
            live_ai(args)
    summary(args)
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} live checks passed, {len(warnings)} warnings.")
    return 1 if failed or not results else 0


if __name__ == "__main__":
    sys.exit(main())
