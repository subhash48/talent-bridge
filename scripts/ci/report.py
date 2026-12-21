"""Test reports for the Actions summary: what ran, what passed, what failed (docs/CI-CD.md, Reports).

    python scripts/ci/report.py junit <title> <file.xml> ...            # pytest --junitxml results
    python scripts/ci/report.py e2e <title> <results.json>              # e2e/journeys.mjs E2E_REPORT
    python scripts/ci/report.py flaky <first.json> <second.json>         # two runs of the same journeys

Prints Markdown (append it to $GITHUB_STEP_SUMMARY). `junit` and `e2e` exit 1 when a report is missing or empty, so
a step that ran nothing can't read as a pass. `flaky` lists checks that passed in one run and failed in the other, and
exits 1 when there are any. Standard library only.
"""

import json
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path


def junit(title: str, files: list[str]) -> int:
    totals = defaultdict(int)
    failures: list[str] = []
    for name in files:
        path = Path(name)
        if not path.is_file():
            print(f"### {title}\n\n❌ No report at {name}: the tests didn't run.\n")
            return 1
        for suite in ET.parse(path).getroot().iter("testsuite"):
            for key in ("tests", "failures", "errors", "skipped"):
                totals[key] += int(suite.get(key, 0))
            totals["time"] += float(suite.get("time", 0))
            for case in suite.iter("testcase"):
                if case.find("failure") is not None or case.find("error") is not None:
                    failures.append(f"{case.get('classname')}::{case.get('name')}")
    passed = totals["tests"] - totals["failures"] - totals["errors"] - totals["skipped"]
    mark = "✅" if not failures and totals["tests"] else "❌"
    print(f"### {mark} {title}\n")
    print(
        f"{passed} passed, {totals['failures'] + totals['errors']} failed, {totals['skipped']} skipped "
        f"of {totals['tests']} in {totals['time']:.0f}s\n"
    )
    for failure in failures[:50]:
        print(f"- ❌ `{failure}`")
    print()
    return 0 if totals["tests"] else 1


def load(name: str) -> list[dict]:
    path = Path(name)
    if not path.is_file():
        return []
    return json.loads(path.read_text(encoding="utf-8")).get("results", [])


def e2e(title: str, name: str) -> int:
    results = load(name)
    if not results:
        print(f"### {title}\n\n❌ No journey results at {name}: nothing ran, or the stack didn't start.\n")
        return 1
    by_journey: dict[str, list[dict]] = defaultdict(list)
    for result in results:
        by_journey[result["journey"]].append(result)
    failed = [r for r in results if not r["ok"]]
    print(f"### {'✅' if not failed else '❌'} {title}\n")
    print(f"{len(results) - len(failed)}/{len(results)} checks passed in {len(by_journey)} journeys\n")
    print("| Journey | Passed | Failed |\n| --- | ---: | ---: |")
    for journey, items in by_journey.items():
        bad = sum(not r["ok"] for r in items)
        print(f"| {'❌' if bad else '✅'} {journey} | {len(items) - bad} | {bad} |")
    if failed:
        print("\n**Failed checks**\n")
        for r in failed[:60]:
            detail = f" — {r['detail'][:160]}" if r.get("detail") else ""
            print(f"- `{r['journey']}`: {r['name']}{detail}")
    print()
    return 0


def flaky(first: str, second: str) -> int:
    def outcome(results: list[dict]) -> dict[tuple[str, str], bool]:
        return {(r["journey"], r["name"]): r["ok"] for r in results}

    a, b = outcome(load(first)), outcome(load(second))
    if not a or not b:
        print("### Flaky checks\n\n❌ One of the two runs has no results to compare.\n")
        return 1
    differing = sorted(key for key in a.keys() & b.keys() if a[key] != b[key])
    only_one = sorted(a.keys() ^ b.keys())
    print("### Flaky checks (the same journeys, run twice)\n")
    if not differing and not only_one:
        print(f"None: all {len(a)} checks had the same outcome both times.\n")
        return 0
    for journey, name in differing:
        print(
            f"- 🔁 `{journey}`: {name} ({'passed' if a[(journey, name)] else 'failed'} first, then "
            f"{'passed' if b[(journey, name)] else 'failed'})"
        )
    for journey, name in only_one:
        print(f"- ❔ `{journey}`: {name} (ran in one run only)")
    print()
    return 1 if differing else 0


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # the summary's marks, on a Windows console too
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    command, *rest = sys.argv[1:]
    if command == "junit":
        return junit(rest[0], rest[1:])
    if command == "e2e":
        return e2e(rest[0], rest[1])
    if command == "flaky":
        return flaky(rest[0], rest[1])
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
