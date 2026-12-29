#!/usr/bin/env bash
# The end-to-end run: a fresh database with every migration and the demo seed, a stand-in for Supabase Auth,
# a stand-in for Sanity's content lake (the Marketing Studio), the backend and a production build of the frontend,
# each on its own port, then the journeys in journeys.mjs in a headless browser. It stops what it started when it
# ends. See e2e/README.md.
#
#   E2E_ADMIN_URL=postgresql://postgres@127.0.0.1:5432/postgres bash e2e/run.sh [journey ...]
#   E2E_REPORT=results.json ... writes every check as JSON; E2E_COMMAND="node browsers.mjs" runs that instead.
#
# Nothing here reads backend/.env or frontend/.env.local, sends a real email or uses ports 3000 and 8000. The stack's
# ports default to 3100, 8200, 8300, 8400 and 3500 (the Marketing Studio); E2E_WEB_PORT, E2E_AUTH_PORT, E2E_API_PORT,
# E2E_SANITY_PORT and E2E_STUDIO_PORT move it, so two runs can share a machine.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
PYTHON="${E2E_PYTHON:-python}"
ADMIN_URL="${E2E_ADMIN_URL:-postgresql://postgres@127.0.0.1:5432/postgres}"
AUTH_PORT="${E2E_AUTH_PORT:-8200}" API_PORT="${E2E_API_PORT:-8300}" WEB_PORT="${E2E_WEB_PORT:-3100}" SANITY_PORT="${E2E_SANITY_PORT:-8400}"
STUDIO_PORT="${E2E_STUDIO_PORT:-3500}"

export E2E_ADMIN_URL="$ADMIN_URL" E2E_PYTHON="$PYTHON" E2E_DATABASE_URL="${ADMIN_URL%/*}/${E2E_DB_NAME:-tb_e2e}"
export E2E_AUTH_URL="http://localhost:$AUTH_PORT" E2E_WEB_URL="http://localhost:$WEB_PORT" E2E_AUTH_PORT="$AUTH_PORT" \
  E2E_API_URL="http://localhost:$API_PORT/api/v1" E2E_API_BASE="http://localhost:$API_PORT"
# The Marketing Studio's side (fake-sanity.mjs): made-up project, token and webhook secret, valid only on this stack.
export E2E_SANITY_URL="http://localhost:$SANITY_PORT" E2E_SANITY_PROJECT=e2e-hirvello E2E_SANITY_TOKEN=e2e-sanity-read-token \
  E2E_REVALIDATE_SECRET=e2e-revalidate-secret FAKE_SANITY_PORT="$SANITY_PORT" FAKE_SANITY_TOKEN=e2e-sanity-read-token
# The Studio's publishes reach the website the way Sanity's webhook brings them (journeys' own document loads don't).
export FAKE_SANITY_PROJECT="$E2E_SANITY_PROJECT" FAKE_SANITY_WEBHOOK_URL="$E2E_WEB_URL/api/revalidate" \
  FAKE_SANITY_WEBHOOK_SECRET="$E2E_REVALIDATE_SECRET" E2E_STUDIO_URL="http://localhost:$STUDIO_PORT"
# The backend's settings all come from here: it runs from e2e/, where there's no .env to read.
export PYTHONPATH="$ROOT/backend" DATABASE_URL="$E2E_DATABASE_URL" SUPABASE_URL="$E2E_AUTH_URL" \
  SUPABASE_SECRET_KEY=e2e-secret FRONTEND_URL="$E2E_WEB_URL" CORS_ORIGINS="$E2E_WEB_URL" AI_PROVIDER=mock \
  ENVIRONMENT=development SEED_DEMO_DATA=false CONTACT_BUSINESS_EMAIL=business@hirvello.example \
  CONTACT_SUPPORT_EMAIL=support@hirvello.example
# The AI providers' side (fake-ai.mjs, on E2E_AI_PORT, 8500 unless moved): every provider's address is the stand-in's
# and every key is made up, valid only on this stack. Gemini gets no key (a provider the admin page shows as missing)
# and xAI's models stay switched off in the registry. Two are test settings, which production ignores: a model counts
# as measured, and a provider that failed isn't paused. The time limits are short so that a provider that hangs costs
# a journey seconds: one attempt gets 4 of the 10 a request may take.
AI_PORT="${E2E_AI_PORT:-8500}"
unset GEMINI_API_KEY
export E2E_AI_URL="http://127.0.0.1:$AI_PORT" FAKE_AI_PORT="$AI_PORT" \
  OPENAI_API_KEY=e2e-openai-key ANTHROPIC_API_KEY=e2e-anthropic-key GROQ_API_KEY=e2e-groq-key \
  XAI_API_KEY=e2e-xai-key DEEPGRAM_API_KEY=e2e-deepgram-key ELEVENLABS_API_KEY=e2e-elevenlabs-key \
  ELEVENLABS_VOICE_ID=e2eStandInVoice0001 AI_CANDIDATE_DATA_PROVIDERS=openai,anthropic,groq,deepgram,elevenlabs \
  AI_PLATFORM_BUDGET_USD=5 AI_TEST_ASSUMED_QUALITY=0.9 AI_TEST_PROVIDER_PAUSE_SECONDS=0 \
  AI_ATTEMPT_TIMEOUT_SECONDS=4 AI_ROUTER_DEADLINE_SECONDS=10
export OPENAI_BASE_URL="$E2E_AI_URL/openai/v1" ANTHROPIC_BASE_URL="$E2E_AI_URL/anthropic/v1" \
  GROQ_BASE_URL="$E2E_AI_URL/groq/openai/v1" XAI_BASE_URL="$E2E_AI_URL/xai/v1" \
  GEMINI_BASE_URL="$E2E_AI_URL/gemini/v1beta" DEEPGRAM_BASE_URL="$E2E_AI_URL/deepgram/v1" \
  ELEVENLABS_BASE_URL="$E2E_AI_URL/elevenlabs/v1"
# Applications made by describing experience (application-journeys.mjs): switched on for this stack, with recordings
# kept in a folder of their own that every run starts empty. It stands in for the private bucket: nothing in it has a
# URL, so a recording is only ever read through the API, which checks who is asking each time.
export E2E_MEDIA_DIR="${E2E_MEDIA_DIR:-$HERE/.media}"
rm -rf "$E2E_MEDIA_DIR" && mkdir -p "$E2E_MEDIA_DIR"
export VIDEO_APPLICATIONS_ENABLED=true MEDIA_STORAGE=local MEDIA_STORAGE_DIR="$E2E_MEDIA_DIR"

pids=()
stop() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  # On Windows (Git Bash) a killed shell job can leave its program running: stop whatever holds the ports.
  if command -v taskkill > /dev/null; then
    for port in $AUTH_PORT $API_PORT $WEB_PORT $SANITY_PORT $STUDIO_PORT $AI_PORT; do
      for pid in $(netstat -ano | grep LISTENING | grep -E "[:.]$port +" | awk '{print $NF}' | sort -u); do
        taskkill //PID "$pid" //F > /dev/null 2>&1 || true
      done
    done
  fi
}
trap stop EXIT
ready() {
  for _ in $(seq 90); do curl -sf -o /dev/null "$1" && return 0; sleep 1; done
  echo "Nothing answered at $1" >&2
  return 1
}

cd "$HERE"
[ -d node_modules ] || npm install --no-audit --no-fund
"$PYTHON" make_db.py
"$PYTHON" -m app.db.seed > /dev/null

node fake-auth.mjs & pids+=($!)
ready "$E2E_AUTH_URL/auth/v1/health"
# Up before the build: the website's static pages ask it for content while they're built (it starts empty).
node fake-sanity.mjs > /dev/null & pids+=($!)
ready "$E2E_SANITY_URL/health"
node fake-ai.mjs & pids+=($!)
ready "$E2E_AI_URL/health"
# The seeded people who sign in: Alex (full workspace), Sophia and Rosa (candidates at several employers), Sam (Simple Hire).
for email in alex.chen@encord.example sophia.martinez@example.com rosa.navarro@example.com sam@samscafe.example; do
  curl -sf -X POST "$E2E_AUTH_URL/__seed" -H "content-type: application/json" \
    -d "{\"email\":\"$email\",\"password\":\"Demo-pass-2026\"}" > /dev/null
  "$PYTHON" -m app.db.accounts link "$email"
done

"$PYTHON" -m uvicorn app.main:app --port "$API_PORT" --log-level warning & pids+=($!)
ready "http://localhost:$API_PORT/health"

cd "$ROOT/frontend"
export NEXT_PUBLIC_SUPABASE_URL="$E2E_AUTH_URL" NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=e2e-publishable-key \
  NEXT_PUBLIC_API_URL="http://localhost:$API_PORT/api/v1" NEXT_PUBLIC_SITE_URL="$E2E_WEB_URL" \
  NEXT_PUBLIC_SANITY_PROJECT_ID="$E2E_SANITY_PROJECT" NEXT_PUBLIC_SANITY_DATASET=production SANITY_API_HOST="$E2E_SANITY_URL" \
  SANITY_API_READ_TOKEN="$E2E_SANITY_TOKEN" SANITY_REVALIDATE_SECRET="$E2E_REVALIDATE_SECRET"
# E2E_NEXT_BUILD_FLAGS: extra `next build` flags, e.g. --webpack where Next's native compiler can't load (it then
# uses @next/swc-wasm-nodejs, which must be installed). CI uses the default build.
read -ra build_flags <<< "${E2E_NEXT_BUILD_FLAGS:-}"
if [ -z "${E2E_SKIP_BUILD:-}" ]; then npx next build "${build_flags[@]}" > "$HERE/next-build.log" 2>&1 || {
  tail -30 "$HERE/next-build.log"
  exit 1
}; fi
npx next start -p "$WEB_PORT" > /dev/null 2>&1 & pids+=($!)
ready "$E2E_WEB_URL"

# The Marketing Studio itself, built against the stand-in content lake, when the studio journey runs (all journeys run
# when none are named). Its preview opens this run's website.
wants_studio() {
  [ $# -eq 0 ] && return 0
  for name in "$@"; do [ "$name" = studio ] && return 0; done
  return 1
}
if [ -z "${E2E_COMMAND:-}" ] && wants_studio "$@"; then
  cd "$ROOT/studio"
  [ -d node_modules ] || npm ci --no-audit --no-fund
  SANITY_STUDIO_PROJECT_ID="$E2E_SANITY_PROJECT" SANITY_STUDIO_DATASET=production SANITY_STUDIO_API_HOST="$E2E_SANITY_URL" \
    SANITY_STUDIO_PREVIEW_ORIGIN="$E2E_WEB_URL" npx sanity build dist --yes > "$HERE/studio-build.log" 2>&1 || {
    tail -30 "$HERE/studio-build.log"
    exit 1
  }
  npx sanity preview dist --port "$STUDIO_PORT" > /dev/null 2>&1 & pids+=($!)
  ready "$E2E_STUDIO_URL"
else
  export E2E_STUDIO_URL=""
fi

cd "$HERE"
# E2E_COMMAND runs something else against the same stack instead of the journeys: CI uses it for the cross-browser
# smoke (node browsers.mjs) and the load test (k6). It sees every E2E_* variable above.
if [ -n "${E2E_COMMAND:-}" ]; then
  bash -c "$E2E_COMMAND"
else
  node journeys.mjs "$@"
fi
