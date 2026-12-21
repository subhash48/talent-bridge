"""The vulnerability policy, applied to each scanner's findings (docs/CI-CD.md, Security findings and exceptions).

    python scripts/ci/audit_gate.py npm frontend          # npm audit, in that folder
    python scripts/ci/audit_gate.py pip backend/requirements.txt
    python scripts/ci/audit_gate.py sarif <codeql-results-dir>
    python scripts/ci/audit_gate.py trivy <trivy-report.json>

What fails (blocks the merge or the release):
  npm     a critical advisory anywhere, or a high one in a package the app runs (not only a build or test tool)
  pip     any known vulnerability (PyPI advisories carry no severity)
  sarif   a CodeQL result whose rule's security-severity is 9.0 or more (critical)
  trivy   a critical vulnerability with a fix available, in the API's image
Everything else is listed in the summary for review, and fails nothing.

A finding can be accepted for a while in .github/security-exceptions.json: its advisory id (GHSA-..., CVE-..., PYSEC-...,
or a CodeQL rule id), the reason, who accepted it and an expiry date. An expired exception stops applying, so the
finding fails again until it's fixed or reviewed again. Standard library only (pip-audit and npm must be installed).
"""

import datetime
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXCEPTIONS = ROOT / ".github" / "security-exceptions.json"


def exceptions() -> dict[str, dict]:
    if not EXCEPTIONS.exists():
        return {}
    today = datetime.datetime.now(datetime.UTC).date().isoformat()
    active = {}
    for item in json.loads(EXCEPTIONS.read_text(encoding="utf-8")):
        if not all(item.get(key) for key in ("id", "reason", "accepted_by", "expires")):
            print(f"::error::{EXCEPTIONS.name}: every exception needs id, reason, accepted_by and expires: {item}")
            sys.exit(1)
        if item["expires"] >= today:
            active[item["id"]] = item
        else:
            print(f"::warning::The exception for {item['id']} expired on {item['expires']}: it applies no more.")
    return active


def report(title: str, blocking: list[str], review: list[str], accepted: list[str]) -> int:
    lines = [f"### {'❌' if blocking else '✅'} {title}", ""]
    lines += [f"- ❌ **blocks**: {item}" for item in blocking]
    lines += [f"- ⚠️ review: {item}" for item in review[:40]]
    if len(review) > 40:
        lines.append(f"- ⚠️ ... and {len(review) - 40} more to review")
    lines += [f"- ☑️ accepted until {item}" for item in accepted]
    if not (blocking or review or accepted):
        lines.append("No known vulnerabilities.")
    text = "\n".join(lines) + "\n"
    sys.stdout.reconfigure(encoding="utf-8")
    print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as handle:
            handle.write(text + "\n")
    for item in blocking:
        print(f"::error::{title}: {item}")
    return 1 if blocking else 0


def advisory_ids(via: list) -> list[str]:
    return [str(v.get("url", "")).rsplit("/", 1)[-1] or v.get("title", "") for v in via if isinstance(v, dict)]


def npm(folder: str) -> int:
    def audit(*extra: str) -> dict:
        result = subprocess.run(
            [shutil.which("npm") or "npm", "audit", "--json", *extra],
            cwd=ROOT / folder,
            capture_output=True,
            text=True,
            check=False,
        )
        try:
            return json.loads(result.stdout or "{}").get("vulnerabilities", {})
        except ValueError:
            print(f"::error::npm audit in {folder} didn't answer: {result.stderr[:300]}")
            sys.exit(1)

    everything, runtime = audit(), audit("--omit=dev")
    accepted_ids = exceptions()
    blocking, review, accepted = [], [], []
    for package, info in sorted(everything.items()):
        severity = info.get("severity", "")
        ids = advisory_ids(info.get("via", [])) or [package]
        where = "runs in the app" if package in runtime else "build or test tool only"
        label = f"{package} ({severity}, {where}): {', '.join(ids)}"
        blocks = severity == "critical" or (severity == "high" and package in runtime)
        exempt = [i for i in ids if i in accepted_ids]
        if blocks and exempt and len(exempt) == len(ids):
            accepted.append(f"{accepted_ids[exempt[0]]['expires']}: {label} ({accepted_ids[exempt[0]]['reason']})")
        elif blocks:
            blocking.append(label)
        else:
            review.append(label)
    return report(f"npm audit: {folder}", blocking, review, accepted)


def pip(requirements: str) -> int:
    result = subprocess.run(
        [
            shutil.which("pip-audit") or "pip-audit",
            "-r",
            str(ROOT / requirements),
            "-f",
            "json",
            "--progress-spinner",
            "off",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    try:
        data = json.loads(result.stdout or "{}")
    except ValueError:
        print(f"::error::pip-audit didn't answer: {result.stderr[:300]}")
        return 1
    accepted_ids = exceptions()
    blocking, accepted = [], []
    for dependency in data.get("dependencies", []):
        for vuln in dependency.get("vulns", []):
            ids = [vuln["id"], *vuln.get("aliases", [])]
            fix = ", ".join(vuln.get("fix_versions", [])) or "no fix yet"
            label = f"{dependency['name']} {dependency.get('version')}: {vuln['id']} (fixed in {fix})"
            exempt = next((i for i in ids if i in accepted_ids), None)
            if exempt:
                accepted.append(f"{accepted_ids[exempt]['expires']}: {label} ({accepted_ids[exempt]['reason']})")
            else:
                blocking.append(label)
    return report(f"pip-audit: {requirements}", blocking, [], accepted)


def sarif(folder: str) -> int:
    accepted_ids = exceptions()
    blocking, review, accepted = [], [], []
    files = sorted(Path(folder).glob("*.sarif"))
    if not files:
        print(f"::error::No CodeQL results in {folder}: the analysis didn't run.")
        return 1
    for path in files:
        for run in json.loads(path.read_text(encoding="utf-8")).get("runs", []):
            rules = {}
            for component in [run.get("tool", {}).get("driver", {}), *run.get("tool", {}).get("extensions", [])]:
                for rule in component.get("rules", []):
                    rules[rule.get("id")] = rule
            for result in run.get("results", []):
                rule = rules.get(result.get("ruleId"), {})
                severity = float(rule.get("properties", {}).get("security-severity", 0) or 0)
                location = result.get("locations", [{}])[0].get("physicalLocation", {})
                where = (
                    f"{location.get('artifactLocation', {}).get('uri')}:{location.get('region', {}).get('startLine')}"
                )
                label = f"{result.get('ruleId')} (severity {severity:.1f}) at {where}: {result.get('message', {}).get('text', '')[:140]}"
                if severity >= 9.0 and result.get("ruleId") in accepted_ids:
                    accepted.append(f"{accepted_ids[result['ruleId']]['expires']}: {label}")
                elif severity >= 9.0:
                    blocking.append(label)
                else:
                    review.append(label)
    return report(f"CodeQL: {', '.join(p.stem for p in files)}", blocking, review, accepted)


def trivy(report_file: str) -> int:
    path = Path(report_file)
    if not path.is_file():
        print(f"::error::No Trivy report at {report_file}: the scan didn't run.")
        return 1
    accepted_ids = exceptions()
    blocking, review, accepted = [], [], []
    for target in json.loads(path.read_text(encoding="utf-8")).get("Results", []):
        for vuln in target.get("Vulnerabilities") or []:
            fixed = vuln.get("FixedVersion") or ""
            label = (
                f"{vuln.get('PkgName')} {vuln.get('InstalledVersion')}: {vuln.get('VulnerabilityID')} "
                f"({vuln.get('Severity')}, {'fixed in ' + fixed if fixed else 'no fix yet'}) in {target.get('Target')}"
            )
            if vuln.get("Severity") == "CRITICAL" and fixed and vuln.get("VulnerabilityID") in accepted_ids:
                accepted.append(f"{accepted_ids[vuln['VulnerabilityID']]['expires']}: {label}")
            elif vuln.get("Severity") == "CRITICAL" and fixed:
                blocking.append(label)
            elif vuln.get("Severity") in ("CRITICAL", "HIGH"):
                review.append(label)
    return report("Trivy: the API's container image", blocking, review, accepted)


def main() -> int:
    if len(sys.argv) != 3 or sys.argv[1] not in {"npm", "pip", "sarif", "trivy"}:
        print(__doc__)
        return 2
    return {"npm": npm, "pip": pip, "sarif": sarif, "trivy": trivy}[sys.argv[1]](sys.argv[2])


if __name__ == "__main__":
    sys.exit(main())
