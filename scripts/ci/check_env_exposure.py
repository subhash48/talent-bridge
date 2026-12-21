"""Fails when a secret could reach a browser or the repository (docs/CI-CD.md, Security).

    python scripts/ci/check_env_exposure.py                          # the repository
    python scripts/ci/check_env_exposure.py --bundle frontend/.next  # a production build of the frontend
    python scripts/ci/check_env_exposure.py --bundle studio/dist     # the Marketing Studio's build

The repository check refuses committed env files (only the .env.example templates belong in git), key files, and any
NEXT_PUBLIC_ or SANITY_STUDIO_ variable whose name sounds secret: Next.js copies every NEXT_PUBLIC_ value, and Sanity
every SANITY_STUDIO_ value, into the JavaScript anyone can download.

The bundle check reads what browsers download from a build: the static chunks and the prerendered pages. CI builds the
frontend with every server secret the apps read set to a canary (CANARY + its name, see .github/workflows/ci.yml), so
a canary found there means some code, or next.config's `env`, put a server value into the browser. It also looks for
values that are secret whatever they're called: Supabase secret keys, private keys, Groq keys, database passwords.

Standard library only, so it runs before anything is installed.
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CANARY = "ci-canary-do-not-ship-"
# The names of the server-only secrets the backend or the frontend's server code reads (backend/app/core/config.py,
# .env.example). Names only: --print-canaries prints each with a fake value, never a real one.
SERVER_ONLY_NAMES = [
    "DATABASE_URL",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "RESEND_API_KEY",
    "ASHBY_API_KEY",
    "ASHBY_WEBHOOK_SECRET",
    "SANITY_API_READ_TOKEN",
    "SANITY_REVALIDATE_SECRET",
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
]
SECRET_NAME = re.compile(r"SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|TOKEN|DATABASE|API_KEY|WEBHOOK|CREDENTIAL")
PUBLIC_NAME = re.compile(r"\b(?:NEXT_PUBLIC|SANITY_STUDIO)_[A-Z0-9_]+")
ENV_FILE = re.compile(r"(^|/)\.env(\.[^/]+)?$")
KEY_FILE = re.compile(r"\.(pem|key|p12|pfx)$|(^|/)id_(rsa|ed25519|ecdsa)$")
LEAK_PATTERNS = [
    ("a Supabase secret key", re.compile(r"sb_secret_[A-Za-z0-9_-]{10,}")),
    ("a private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("a Groq API key", re.compile(r"gsk_[A-Za-z0-9]{20,}")),
    ("a database URL with a password", re.compile(r"postgres(?:ql)?://[^:\s/\"'`]+:[^@\s\"'`]+@")),
    # A token in JavaScript is a quoted string; unquoted runs like this turn up inside base64 blobs (wasm).
    ("a Sanity API token", re.compile(r"[\"'`]sk[A-Za-z0-9]{80,}[\"'`]")),
    ("a Resend API key", re.compile(r"\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}")),
    ("a Stripe secret or restricted key", re.compile(r"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}")),
    ("a Stripe webhook signing secret", re.compile(r"\bwhsec_[A-Za-z0-9]{20,}")),
]
SOURCE_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".cjs", ".jsx", ".json", ".example", ".yml", ".yaml", ".toml"}


def tracked_files() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True)
    return [name for name in out.stdout.decode("utf-8").split("\0") if name]


def check_repository() -> list[str]:
    problems = []
    files = tracked_files()
    for name in files:
        if ENV_FILE.search(name) and not name.endswith(".env.example"):
            problems.append(f"{name}: an env file is committed. Keep real values in the platform's settings.")
        if KEY_FILE.search(name):
            problems.append(f"{name}: a key file is committed.")
    for name in files:
        path = ROOT / name
        if not (name.startswith(("frontend/", "studio/", ".github/")) or name.endswith("vercel.json")):
            continue
        if path.suffix not in SOURCE_SUFFIXES or "node_modules/" in name or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for variable in sorted(set(PUBLIC_NAME.findall(text))):
            if SECRET_NAME.search(variable.removeprefix("NEXT_PUBLIC_").removeprefix("SANITY_STUDIO_")):
                problems.append(
                    f"{name}: {variable} would be copied into the browser's JavaScript, and its name says it's secret."
                )
    return problems


def browser_files(build: Path) -> list[Path]:
    if not (build / "static").is_dir() or not (build / "server").is_dir():  # not a Next.js build: every file is public
        return [p for p in build.rglob("*") if p.is_file()]
    static = [p for p in (build / "static").rglob("*") if p.is_file()]
    pages = [
        p
        for p in (build / "server" / "app").rglob("*")
        if p.is_file() and p.suffix in {".html", ".rsc", ".body", ".meta"}
    ]
    return static + pages


def check_bundle(build: Path) -> list[str]:
    if not build.is_dir() or not any(build.iterdir()):
        return [f"{build}: no production build here (run `npm run build` first)."]
    problems = []
    files = browser_files(build)
    for path in files:
        text = path.read_text(encoding="utf-8", errors="ignore")
        where = path.relative_to(build).as_posix()
        for found in sorted(set(re.findall(re.escape(CANARY) + r"[A-Z0-9_]+", text))):
            problems.append(f"{where}: the server secret {found.removeprefix(CANARY)} is in what browsers download.")
        for label, pattern in LEAK_PATTERNS:
            if pattern.search(text):
                problems.append(f"{where}: contains {label}.")
    print(f"Read {len(files)} files browsers can download from {build}.")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--bundle", type=Path, help="a frontend build directory (frontend/.next) to check instead")
    parser.add_argument("--print-canaries", action="store_true", help="print NAME=canary lines for $GITHUB_ENV")
    args = parser.parse_args()
    if args.print_canaries:
        print("\n".join(f"{name}={CANARY}{name}" for name in SERVER_ONLY_NAMES))
        return 0
    problems = check_bundle(args.bundle) if args.bundle else check_repository()
    for problem in problems:
        print(f"::error::{problem}")
    if not problems:
        print("No secret can reach a browser or the repository this way.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
