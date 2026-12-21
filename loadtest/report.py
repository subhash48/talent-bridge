"""Turn a load-test run's results into the Markdown report the workflow puts in its summary (docs/CI-CD.md).

    python loadtest/report.py <results dir> [target]     # target: what was measured, default "staging"

Reads, for each level n that ran: k6-<n>.json (k6's summary), and when they exist railway-<n>.json (the API
service's CPU and memory over that stage) and status-<n>.txt (how k6 ended). Prints only what was measured; a
missing measurement says "not measured", never a guess.
"""

import json
import re
import sys
from pathlib import Path


def metric(summary: dict, name: str) -> dict:
    return (summary.get("metrics", {}).get(name) or {}).get("values", {})


def ms(value: float | None) -> str:
    return "–" if value is None else f"{value:,.0f} ms"


def main() -> int:
    results = Path(sys.argv[1])
    target = sys.argv[2] if len(sys.argv) > 2 else "staging"
    levels = sorted(
        int(m.group(1)) for p in results.glob("k6-*.json") if (m := re.fullmatch(r"k6-(\d+)\.json", p.name))
    )
    if not levels:
        print("No load-test results: nothing ran.")
        return 1
    print(f"### Load test against {target}\n")
    print(f"Measured on {target} with synthetic accounts. These numbers describe this run only; they don't show that")
    print("Hirvello supports any number of users.\n")
    print(
        "| Concurrent users | Requests | Throughput | Errors | p50 | p95 | p99 | Max | Checks passed | How it ended |"
    )
    print("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |")
    endpoint_rows = []
    resource_rows = []
    for n in levels:
        summary = json.loads((results / f"k6-{n}.json").read_text(encoding="utf-8"))
        duration = metric(summary, "http_req_duration")
        requests = metric(summary, "http_reqs")
        failed = metric(summary, "http_req_failed")
        checks = metric(summary, "checks")
        status_file = results / f"status-{n}.txt"
        ended = status_file.read_text(encoding="utf-8").strip() if status_file.exists() else "finished"
        print(
            f"| {n} | {requests.get('count', 0):,.0f} | {requests.get('rate', 0):,.1f} req/s | "
            f"{100 * failed.get('rate', 0):.2f}% | {ms(duration.get('med'))} | {ms(duration.get('p(95)'))} | "
            f"{ms(duration.get('p(99)'))} | {ms(duration.get('max'))} | {100 * checks.get('rate', 0):.1f}% | {ended} |"
        )
        for name, values in sorted(summary.get("metrics", {}).items()):
            match = re.fullmatch(r"http_req_duration\{name:(.+)\}", name)
            if match and values.get("values", {}).get("count"):  # requests this run never made have no timings
                v = values["values"]
                endpoint_rows.append(
                    f"| {n} | {match.group(1)} | {ms(v.get('med'))} | {ms(v.get('p(95)'))} | {ms(v.get('max'))} |"
                )
        extra = [
            f"{metric(summary, 'sign_ins_failed').get('count', 0):.0f} sign-ins failed",
            f"{metric(summary, 'rate_limited').get('count', 0):.0f} applications rate-limited (expected)",
        ]
        railway_file = results / f"railway-{n}.json"
        if railway_file.exists() and railway_file.read_text().strip().startswith("{"):
            usage = json.loads(railway_file.read_text(encoding="utf-8"))
            cpu, memory = usage.get("CPU_USAGE", {}), usage.get("MEMORY_USAGE_GB", {})
            cpu_limit = usage.get("CPU_LIMIT", {}).get("max")
            memory_limit = usage.get("MEMORY_LIMIT_GB", {}).get("max")
            resource_rows.append(
                f"| {n} | {cpu.get('avg', 0):.2f} / {cpu.get('max', 0):.2f} vCPU"
                f"{f' of {cpu_limit:.0f}' if cpu_limit else ''} | {memory.get('avg', 0):.2f} / {memory.get('max', 0):.2f} GB"
                f"{f' of {memory_limit:.0f}' if memory_limit else ''} | {'; '.join(extra)} |"
            )
        else:
            resource_rows.append(f"| {n} | not measured | not measured | {'; '.join(extra)} |")
    print("\n#### Response times by request\n")
    print("| Users | Request | p50 | p95 | Max |")
    print("| ---: | --- | ---: | ---: | ---: |")
    print("\n".join(endpoint_rows) or "| – | none tagged | | | |")
    print("\n#### The API's resources (Railway, average / peak over the stage)\n")
    print("| Users | CPU | Memory | Notes |")
    print("| ---: | --- | --- | --- |")
    print("\n".join(resource_rows))
    print("\nThe load came from one GitHub-hosted runner; its own CPU can limit the highest levels (see the job log).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
