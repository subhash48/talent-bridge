"""The rules every GitHub Actions workflow here follows, on top of actionlint (docs/CI-CD.md, Workflow rules).

    python scripts/ci/check_workflows.py

- Every third-party action is pinned to a full commit SHA (a tag can be moved to other code), with the tag in a
  comment; local workflows and actions (./...) are exempt.
- No workflow runs on pull_request_target or workflow_run: both run with secrets on code a pull request controls.
- Every workflow sets top-level `permissions:` (the token gets nothing it wasn't given).
- Every job has `timeout-minutes` (a job that calls a reusable workflow inherits that workflow's).
- No input is compared with `false`: GitHub's expressions coerce null (any input on a push or pull request) and
  false to 0, so `inputs.x != false` is false when nothing was passed. Use `toJSON(inputs.x) != 'false'`.

Standard library only: it reads the YAML as text, which is enough for these rules.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
USES = re.compile(r"^\s*(?:-\s+)?uses:\s*([^\s#]+)\s*(#.*)?$")
PINNED = re.compile(r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$")
INPUT_VS_FALSE = re.compile(r"\binputs\.[\w-]+\s*[!=]=\s*false\b")


def jobs(text: str) -> dict[str, str]:
    """Each job's block of text, by job id (two-space indented keys under `jobs:`)."""
    body = text.split("\njobs:\n", 1)[1] if "\njobs:\n" in text else ""
    blocks: dict[str, list[str]] = {}
    current = None
    for line in body.splitlines():
        match = re.match(r"^  ([A-Za-z0-9_-]+):\s*$", line)
        if match:
            current = match.group(1)
            blocks[current] = []
        elif current and (line.startswith("   ") or not line.strip()):
            blocks[current].append(line)
        elif line.strip() and not line.startswith(" "):
            break
    return {name: "\n".join(lines) for name, lines in blocks.items()}


def main() -> int:
    problems = []
    files = sorted((ROOT / ".github" / "workflows").glob("*.yml")) + sorted(
        (ROOT / ".github").glob("actions/*/action.yml")
    )
    for path in files:
        name = path.relative_to(ROOT).as_posix()
        text = path.read_text(encoding="utf-8")
        for number, line in enumerate(text.splitlines(), 1):
            if INPUT_VS_FALSE.search(line):
                problems.append(f"{name}:{number}: null and false compare equal; use toJSON(inputs.x) != 'false'")
            match = USES.match(line)
            if not match or match.group(1).startswith("./"):
                continue
            if not PINNED.match(match.group(1)):
                problems.append(f"{name}:{number}: pin {match.group(1)} to a full commit SHA")
            elif not (match.group(2) or "").strip("# "):
                problems.append(f"{name}:{number}: say which version {match.group(1)[:-41]} is pinned to (# vX.Y.Z)")
        if name.endswith("action.yml"):
            continue
        if re.search(r"^\s*(pull_request_target|workflow_run)\s*:", text, re.MULTILINE):
            problems.append(f"{name}: pull_request_target and workflow_run run with secrets; use pull_request")
        if not re.search(r"^permissions:", text, re.MULTILINE):
            problems.append(f"{name}: set top-level permissions (e.g. contents: read)")
        for job, block in jobs(text).items():
            if "timeout-minutes:" not in block and not re.search(r"^\s{4}uses:", block, re.MULTILINE):
                problems.append(f"{name}: job {job} has no timeout-minutes")
    for problem in problems:
        print(f"::error::{problem}")
    print(f"{len(files)} workflow files checked: {'no problems' if not problems else f'{len(problems)} problem(s)'}.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
