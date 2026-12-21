"""Railway and Vercel lookups for the rollback and load-test workflows (docs/CI-CD.md). Standard library only.

    python scripts/ci/platforms.py railway-find     --sha <commit>   # the Railway deployment built from that commit
    python scripts/ci/platforms.py railway-rollback --sha <commit>   # roll the service back to it, wait until live
    python scripts/ci/platforms.py railway-live                      # the commit the live deployment was built from
    python scripts/ci/platforms.py railway-metrics  --start <iso> --end <iso>   # CPU and memory over a window (JSON)
    python scripts/ci/platforms.py vercel-find      --sha <commit> --branch main|staging   # that commit's deployment
    python scripts/ci/platforms.py vercel-live      --host <domain>  # the deployment a domain serves, and its commit

Railway: RAILWAY_TOKEN is a project token (Project Settings > Tokens), which is scoped to one environment, so the
staging and production GitHub environments each hold their own and neither can touch the other. RAILWAY_SERVICE_ID
names the API service. Vercel: VERCEL_TOKEN, VERCEL_PROJECT_ID, and VERCEL_TEAM_ID when the project is in a team.

Nothing here deploys new code: a Railway rollback redeploys the image and variables an earlier deployment used.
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

RAILWAY_API = "https://backboard.railway.com/graphql/v2"
VERCEL_API = "https://api.vercel.com"
LIVE = {"SUCCESS"}
FINISHED_BADLY = {"FAILED", "CRASHED", "REMOVED", "SKIPPED"}


def fail(message: str) -> None:
    print(f"::error::{message}", file=sys.stderr)
    sys.exit(1)


def need(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        fail(f"{name} isn't set: see docs/CI-CD.md, Secrets and variables.")
    return value


def request(url: str, *, data: dict | None = None, headers: dict[str, str]) -> dict:
    body = json.dumps(data).encode() if data is not None else None
    headers = {"content-type": "application/json", "user-agent": "hirvello-ci", **headers}
    req = urllib.request.Request(url, data=body, headers=headers, method="POST" if body else "GET")
    try:
        with urllib.request.urlopen(req, timeout=60) as response:
            return json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as error:
        fail(f"{urllib.parse.urlsplit(url).netloc} answered HTTP {error.code}: {error.read()[:300]!r}")
    except urllib.error.URLError as error:
        fail(f"couldn't reach {urllib.parse.urlsplit(url).netloc}: {error.reason}")
    return {}


# Railway


def railway(query: str, variables: dict | None = None) -> dict:
    answer = request(
        RAILWAY_API,
        data={"query": query, "variables": variables or {}},
        headers={"Project-Access-Token": need("RAILWAY_TOKEN")},
    )
    if answer.get("errors"):
        fail(f"Railway: {answer['errors'][0].get('message')}")
    return answer["data"]


def railway_scope() -> dict:
    return railway("query { projectToken { projectId environmentId } }")["projectToken"]


def commit_of(meta: object) -> str:
    """The commit a deployment was built from: Railway's own field for a GitHub build, or for an upload from GitHub
    Actions (`railway up --message "<tier> <sha>"`, staging.yml and production.yml) the commit named in its meta."""
    meta = meta if isinstance(meta, dict) else {}
    named = str(meta.get("commitHash") or meta.get("commitSha") or "")
    if named:
        return named
    for value in meta.values():
        if isinstance(value, str) and (found := re.search(r"\b(?:staging|production) ([0-9a-f]{40})\b", value)):
            return found.group(1)
    return ""


def railway_deployments(first: int = 50) -> list[dict]:
    scope = railway_scope()
    data = railway(
        """query($input: DeploymentListInput!, $first: Int) {
             deployments(input: $input, first: $first) { edges { node { id status createdAt canRollback meta } } }
           }""",
        {"input": {**scope, "serviceId": need("RAILWAY_SERVICE_ID")}, "first": first},
    )
    nodes = [edge["node"] for edge in data["deployments"]["edges"]]
    return sorted(nodes, key=lambda node: node["createdAt"], reverse=True)


def railway_find(sha: str) -> dict:
    matches = [d for d in railway_deployments(100) if commit_of(d["meta"]).startswith(sha)]
    built = [d for d in matches if d["status"] not in {"FAILED", "CRASHED", "SKIPPED", "BUILDING", "QUEUED"}]
    if not built:
        fail(f"Railway has no deployment built from {sha} among this service's last 100 (it may have expired).")
    return built[0]


def cmd_railway_find(args: argparse.Namespace) -> None:
    found = railway_find(args.sha)
    print(
        json.dumps(
            {
                "id": found["id"],
                "status": found["status"],
                "createdAt": found["createdAt"],
                "canRollback": found.get("canRollback"),
                "commit": commit_of(found["meta"]),
            }
        )
    )


def cmd_railway_rollback(args: argparse.Namespace) -> None:
    target = railway_find(args.sha)
    if target["status"] in LIVE and railway_deployments(1)[0]["id"] == target["id"]:
        print(f"Railway already runs {target['id']} from {args.sha}.")
        return
    if target.get("canRollback") is False:
        fail(f"Railway says deployment {target['id']} can't be rolled back to (its image may have expired).")
    started = time.time()
    if not railway("mutation($id: String!) { deploymentRollback(id: $id) }", {"id": target["id"]}).get(
        "deploymentRollback"
    ):
        fail("Railway refused the rollback.")
    print(f"Rolling the API back to deployment {target['id']} ({args.sha})...", flush=True)
    deadline = started + args.timeout
    while time.time() < deadline:
        time.sleep(15)
        newest = railway_deployments(5)[0]
        if newest["createdAt"] < time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(started - 60)):
            continue  # the rollback's deployment hasn't appeared yet
        print(f"  {newest['id']}: {newest['status']}", flush=True)
        if newest["status"] in LIVE:
            print(json.dumps({"id": newest["id"], "rolled_back_to": target["id"], "commit": commit_of(newest["meta"])}))
            return
        if newest["status"] in FINISHED_BADLY:
            fail(f"The rollback deployment {newest['id']} ended {newest['status']}.")
    fail(f"The rollback wasn't live after {args.timeout}s.")


def cmd_railway_live(_: argparse.Namespace) -> None:
    live = next((d for d in railway_deployments(20) if d["status"] in LIVE), None)
    print(json.dumps({"id": live and live["id"], "commit": live and commit_of(live["meta"])}))


def cmd_railway_metrics(args: argparse.Namespace) -> None:
    scope = railway_scope()
    data = railway(
        """query($projectId: String, $environmentId: String, $serviceId: String, $startDate: DateTime!,
                 $endDate: DateTime, $measurements: [MetricMeasurement!]!) {
             metrics(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId,
                     startDate: $startDate, endDate: $endDate, measurements: $measurements, sampleRateSeconds: 30) {
               measurement values { ts value }
             }
           }""",
        {
            **scope,
            "serviceId": need("RAILWAY_SERVICE_ID"),
            "startDate": args.start,
            "endDate": args.end,
            "measurements": ["CPU_USAGE", "MEMORY_USAGE_GB", "CPU_LIMIT", "MEMORY_LIMIT_GB"],
        },
    )
    out = {}
    for series in data["metrics"]:
        values = [point["value"] for point in series["values"]]
        if values:
            out[series["measurement"]] = {"avg": sum(values) / len(values), "max": max(values), "samples": len(values)}
    print(json.dumps(out))


# Vercel


def vercel(path: str, params: dict[str, str] | None = None) -> dict:
    query = dict(params or {})
    if os.environ.get("VERCEL_TEAM_ID"):
        query["teamId"] = os.environ["VERCEL_TEAM_ID"]
    url = f"{VERCEL_API}{path}?{urllib.parse.urlencode(query)}"
    return request(url, headers={"authorization": f"Bearer {need('VERCEL_TOKEN')}"})


def cmd_vercel_find(args: argparse.Namespace) -> None:
    params = {"projectId": need("VERCEL_PROJECT_ID"), "limit": "100", "state": "READY"}
    if args.branch == "main":
        params["target"] = "production"
    deployments = vercel("/v6/deployments", params).get("deployments", [])
    matches = [
        d
        for d in deployments
        if (d.get("meta") or {}).get("githubCommitSha", "").startswith(args.sha)
        and (args.branch == "main" or (d.get("meta") or {}).get("githubCommitRef") == args.branch)
    ]
    if not matches:
        fail(f"Vercel has no ready {args.branch} deployment of {args.sha} among the project's last 100.")
    best = max(matches, key=lambda d: d.get("created", 0))
    print(json.dumps({"id": best["uid"], "url": f"https://{best['url']}", "commit": best["meta"]["githubCommitSha"]}))


def cmd_vercel_live(args: argparse.Namespace) -> None:
    host = urllib.parse.urlsplit(args.host).netloc or args.host
    found = vercel(f"/v13/deployments/{host}")
    print(
        json.dumps(
            {"id": found.get("id"), "url": found.get("url"), "commit": (found.get("meta") or {}).get("githubCommitSha")}
        )
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    for name, handler in [("railway-find", cmd_railway_find), ("railway-rollback", cmd_railway_rollback)]:
        p = sub.add_parser(name)
        p.add_argument("--sha", required=True)
        p.add_argument("--timeout", type=int, default=900)
        p.set_defaults(handler=handler)
    sub.add_parser("railway-live").set_defaults(handler=cmd_railway_live)
    p = sub.add_parser("railway-metrics")
    p.add_argument("--start", required=True)
    p.add_argument("--end", required=True)
    p.set_defaults(handler=cmd_railway_metrics)
    p = sub.add_parser("vercel-find")
    p.add_argument("--sha", required=True)
    p.add_argument("--branch", required=True, choices=["main", "staging"])
    p.set_defaults(handler=cmd_vercel_find)
    p = sub.add_parser("vercel-live")
    p.add_argument("--host", required=True)
    p.set_defaults(handler=cmd_vercel_live)
    args = parser.parse_args()
    args.handler(args)


if __name__ == "__main__":
    main()
