#!/usr/bin/env bash
# Runs loadtest/k6/hirvello.js once per level of concurrent users, lowest first, with a pause between levels, and stops
# climbing when a level fails badly. Results go to LOADTEST_RESULTS (default loadtest/results); report.py summarises
# them. Needs k6 on PATH and API_URL (plus SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and the LOADTEST_* accounts for the
# signed-in users). .github/workflows/load-test.yml runs it against staging, or against the throwaway e2e stack:
#
#   LEVELS=100 DURATION=2m E2E_COMMAND="bash ../loadtest/run.sh" bash e2e/run.sh     # nothing outside this machine
#
# Never point it at production: the workflow refuses production's hosts before it gets here.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
RESULTS="${LOADTEST_RESULTS:-$HERE/results}"
LEVELS="${LEVELS:-10,50,100}"
DURATION="${DURATION:-2m}"
PAUSE="${LOADTEST_PAUSE:-60}"
# On the e2e stack, run.sh exports these: aim at it unless told otherwise.
export API_URL="${API_URL:-${E2E_API_BASE:-}}" SUPABASE_URL="${SUPABASE_URL:-${E2E_AUTH_URL:-}}" \
  SUPABASE_PUBLISHABLE_KEY="${SUPABASE_PUBLISHABLE_KEY:-${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:-}}"
[ -n "$API_URL" ] || { echo "API_URL isn't set" >&2; exit 2; }

mkdir -p "$RESULTS"
resume="$RESULTS/load-test.docx"
printf 'Load Test Candidate\nSynthetic account for load tests\nSkills\nPython, SQL, customer service\n' \
  | "${E2E_PYTHON:-python3}" "$ROOT/e2e/make_resume.py" "$resume"

first=1
for n in ${LEVELS//,/ }; do
  [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le 500 ] || { echo "Levels are 1 to 500 users: $n" >&2; exit 2; }
  if [ "$first" = 0 ]; then sleep "$PAUSE"; fi # let the service settle between levels
  first=0
  echo "== $n concurrent users for $DURATION"
  start=$(date -u +%FT%TZ)
  code=0
  k6 run --quiet -e VUS="$n" -e DURATION="$DURATION" -e RESUME_PATH="$resume" \
    -e SUMMARY_PATH="$RESULTS/k6-$n.json" "$HERE/k6/hirvello.js" || code=$?
  echo "$start $(date -u +%FT%TZ)" > "$RESULTS/window-$n.txt"
  echo "Runner load after $n users: $(cut -d' ' -f1-3 /proc/loadavg 2>/dev/null || echo unknown)" >> "$RESULTS/runner.txt"
  if [ "$code" = 0 ]; then
    echo finished > "$RESULTS/status-$n.txt"
  else
    echo "stopped early (k6 exit $code): too many errors" > "$RESULTS/status-$n.txt"
    echo "$n users: k6 stopped early (exit $code). Higher levels weren't run." >&2
    exit 1
  fi
done
