#!/usr/bin/env bash
# Start the full Kitzur Hub Docker Compose stack in 1:1 zero-token offline dummy mode.
#
# Usage:
#   scripts/run_dummy_env.sh            start (or rebuild) keeping the existing DB volume
#   scripts/run_dummy_env.sh --reset    wipe the DB volume and re-seed fresh demo data
#
# Tuning:
#   OFFLINE_STREAM_DELAY_MS=30 scripts/run_dummy_env.sh     faster live streaming cadence
#   OFFLINE_STREAM_DELAY_MS=150 scripts/run_dummy_env.sh    slower live streaming cadence
#   BACKEND_PORT=8500 FRONTEND_PORT=8501 scripts/run_dummy_env.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RESET=0

while (($#)); do
  case "$1" in
    --reset)
      RESET=1
      shift
      ;;
    -h | --help)
      sed -n '2,11p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\nUse --reset or --help.\n' "$1" >&2
      exit 2
      ;;
  esac
done

BACKEND_PORT="${BACKEND_PORT:-8500}"
FRONTEND_PORT="${FRONTEND_PORT:-8501}"
OFFLINE_STREAM_DELAY_MS="${OFFLINE_STREAM_DELAY_MS:-90}"

# Explicitly pin offline test mode and blank keys so local .env secrets can never trigger paid calls.
export AI_MODEL="test"
export EXAM_AI_MODEL=""
export OPENROUTER_API_KEY=""
export OFFLINE_STREAM_DELAY_MS
export BACKEND_PORT
export FRONTEND_PORT

cd "$ROOT"

if ((RESET)); then
  printf 'Resetting Kitzur Hub dummy stack and wiping DB volume...\n'
  docker compose down -v
fi

printf 'Starting Kitzur Hub in 1:1 zero-token dummy mode (OFFLINE_STREAM_DELAY_MS=%sms)...\n' \
  "$OFFLINE_STREAM_DELAY_MS"
docker compose up --build --wait

cat <<EOF

Kitzur Hub dummy stack is ready (zero OpenRouter token spend):
  Frontend UI:  http://localhost:${FRONTEND_PORT}
  Backend API:  http://localhost:${BACKEND_PORT}
  AI mode:      AI_MODEL=${AI_MODEL}, OFFLINE_STREAM_DELAY_MS=${OFFLINE_STREAM_DELAY_MS}ms

To test the full 3-chunk liquid-wave lecture analysis flow:
  1. Open http://localhost:${FRONTEND_PORT}, choose a course, and upload:
       samples/lecture-dummy-multichunk.transcript.md
  2. Click "Analyze lecture" to watch all 4 stages stream live (radar hits,
     3 summary chunks + merge, choice flashcards, and extracted lecture tasks).

Tips:
  - Tune streaming speed:  OFFLINE_STREAM_DELAY_MS=40 scripts/run_dummy_env.sh
  - Instant offline mode:  OFFLINE_STREAM_DELAY_MS=0 scripts/run_dummy_env.sh
  - Wipe DB & re-seed:     scripts/run_dummy_env.sh --reset
  - Stop the stack:        docker compose down
EOF
