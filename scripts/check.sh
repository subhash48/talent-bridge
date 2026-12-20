#!/usr/bin/env bash
# The project's checks, one command per level, the same ones CI runs (docs/testing.md). From the repository root:
#
#   bash scripts/check.sh lint          ESLint, ruff, workflow rules, migration rules, env exposure
#   bash scripts/check.sh typecheck     TypeScript (website and Studio)
#   bash scripts/check.sh unit          website, Studio and backend tests (backend on SQLite)
#   bash scripts/check.sh integration   the backend's security suite and database tests on Postgres   [Postgres]
#   bash scripts/check.sh db            migrations: fresh database, upgrade from main, integrity       [Postgres]
#   bash scripts/check.sh security      dependency audits, secret scan (with gitleaks), bundle checks
#   bash scripts/check.sh build         website, Studio, and the API image (with Docker)
#   bash scripts/check.sh e2e           the critical journeys on a throwaway stack                    [Postgres]
#   bash scripts/check.sh regression    every journey, then the Firefox and WebKit smoke              [Postgres]
#   bash scripts/check.sh load          100 concurrent users against a throwaway stack (needs k6)     [Postgres]
#   bash scripts/check.sh smoke <web> <api> [staging|production]   read-only checks of a deployed environment
#   bash scripts/check.sh all           lint, typecheck, unit, security, build, then the Postgres levels
#
# [Postgres]: a local server you can throw databases away on, in E2E_ADMIN_URL (default
# postgresql://postgres@127.0.0.1:5432/postgres). Nothing here touches a remote database: the test harnesses refuse
# any host but a local one. PYTHON picks the interpreter with the backend's requirements (default: python).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PYTHON="${PYTHON:-python}"
export E2E_ADMIN_URL="${E2E_ADMIN_URL:-postgresql://postgres@127.0.0.1:5432/postgres}" E2E_PYTHON="$PYTHON"
export NEXT_TELEMETRY_DISABLED=1

step() { printf '\n== %s\n' "$*"; }
suite() { grep -v '^#' backend/tests/SECURITY_SUITE.txt | sed '/^\s*$/d'; }
critical() { grep -v '^#' e2e/critical-journeys.txt | sed '/^\s*$/d'; }

lint() {
  step "ESLint (website)"; (cd frontend && npm run lint)
  step "Ruff (backend, scripts)"
  (cd backend && "$PYTHON" -m ruff check app tests)
  "$PYTHON" -m ruff check --config backend/pyproject.toml scripts loadtest e2e
  step "Workflow rules"; "$PYTHON" scripts/ci/check_workflows.py
  if command -v actionlint > /dev/null; then actionlint; else echo "(actionlint isn't installed: CI runs it)"; fi
  step "Migration rules"; "$PYTHON" scripts/db/migrate.py lint --base origin/main --base origin/staging
  step "Environment variable exposure"; "$PYTHON" scripts/ci/check_env_exposure.py
}

typecheck() {
  step "TypeScript (website)"; (cd frontend && npm run typecheck)
  step "TypeScript (Studio)"; (cd studio && npm run typecheck)
}

unit() {
  step "Website unit tests"; (cd frontend && npm test)
  step "Studio unit tests"; (cd studio && npm test)
  step "Backend tests (SQLite)"; (cd backend && "$PYTHON" -m pytest -q -p no:cacheprovider)
}

integration() {
  local files=()
  while read -r file; do files+=("$file"); done < <(suite)
  step "Security suite and database tests (Postgres)"
  (cd backend && TALENT_BRIDGE_TEST_POSTGRES_URL="$E2E_ADMIN_URL" "$PYTHON" -m pytest -q -p no:cacheprovider \
    "${files[@]}" tests/test_migrations.py tests/test_ashby_concurrency.py tests/test_seed.py)
}

db() {
  step "Migrations (fresh, upgrade from staging, integrity)"
  "$PYTHON" scripts/ci/db_validate.py --base origin/staging --released origin/main --released origin/staging
}

security() {
  step "Dependency audits"
  for folder in frontend studio e2e; do "$PYTHON" scripts/ci/audit_gate.py npm "$folder"; done
  if command -v pip-audit > /dev/null || "$PYTHON" -m pip_audit --version > /dev/null 2>&1; then
    "$PYTHON" scripts/ci/audit_gate.py pip backend/requirements.txt
  else
    echo "(pip-audit isn't installed: pip install pip-audit==2.10.1; CI runs it)"
  fi
  step "Secret scan"
  if command -v gitleaks > /dev/null; then gitleaks git --redact --no-banner --exit-code 1 .; else echo "(gitleaks isn't installed: CI runs it)"; fi
  "$PYTHON" scripts/ci/check_env_exposure.py
}

build() {
  step "Website build (server secrets as canaries) and bundle check"
  (
    cd frontend
    while IFS='=' read -r name value; do export "$name=$value"; done < <("$PYTHON" ../scripts/ci/check_env_exposure.py --print-canaries)
    npm run build
    "$PYTHON" ../scripts/ci/check_env_exposure.py --bundle .next
  )
  step "Studio build and bundle check"
  (cd studio && npm run build) && "$PYTHON" scripts/ci/check_env_exposure.py --bundle studio/dist
  if command -v docker > /dev/null; then
    step "API image"; docker build -q -t hirvello-api:local backend
  else
    echo "(Docker isn't installed: CI builds and starts the API image)"
  fi
}

e2e() { step "Critical journeys"; mapfile -t names < <(critical); bash e2e/run.sh "${names[@]}"; }

regression() {
  step "Every journey"; bash e2e/run.sh
  step "Firefox and WebKit"; E2E_SKIP_BUILD=1 E2E_COMMAND="node browsers.mjs" bash e2e/run.sh
}

load() {
  step "Load test: ${LEVELS:-100} users"
  LEVELS="${LEVELS:-100}" LOADTEST_CANDIDATE_EMAILS=sophia.martinez@example.com,rosa.navarro@example.com \
    LOADTEST_RECRUITER_EMAILS=alex.chen@encord.example LOADTEST_PASSWORD=Demo-pass-2026 \
    E2E_COMMAND="bash ../loadtest/run.sh" bash e2e/run.sh
  "$PYTHON" loadtest/report.py loadtest/results "a local stack"
}

smoke() {
  [ $# -ge 2 ] || { echo "usage: bash scripts/check.sh smoke <web url> <api url> [staging|production]" >&2; exit 2; }
  step "Live checks (${3:-staging})"; "$PYTHON" scripts/ci/live_checks.py --tier "${3:-staging}" --web "$1" --api "$2"
}

level="${1:-}"
shift || true
case "$level" in
  lint | typecheck | unit | integration | db | security | build | e2e | regression | load) "$level" ;;
  smoke) smoke "$@" ;;
  all) lint && typecheck && unit && security && build && integration && db && e2e ;;
  *)
    sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
step "$level: passed"
