#!/usr/bin/env bash
# Capture offline desktop and phone screenshots with overflow and console-error checks.
#
# Starts throwaway offline ai-service, backend (temporary SQLite DB), and Vite frontend
# servers unless --base-url is supplied, then runs scripts/visual_check.mjs and cleans up.
#
# Usage:
#   scripts/visual_check.sh [--routes csv] [--base-url url] [--out dir] [--themes csv]
#                           [--analyze ids] [--capture full|viewport] [--clip selector]
#
# Defaults:
#   --routes  /,/courses/1,/courses/1/lectures,/courses/1/tasks
#   --themes  light,dark
#   --out     temporary directory under /tmp/kh-visual-XXXXXX
#   --analyze none: lecture ids (csv) to analyze offline before capturing (throwaway stack only)
#   --capture full: "viewport" keeps each PNG one screen tall (fewer image tiles to inspect)
#   --clip    none: CSS selector of one element to capture instead of the page
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AI_PORT=8111
API_PORT=8110
WEB_PORT=5179
WAIT_TIMEOUT_S=45
POLL_INTERVAL_S=1
# An offline analysis of a seeded lecture finishes in a few seconds; this is a generous cap.
ANALYZE_TIMEOUT_S=90

ROUTES="/,/courses/1,/courses/1/lectures,/courses/1/tasks"
THEMES="light,dark"
BASE_URL=""
OUT_DIR=""
ANALYZE=""
CAPTURE="full"
CLIP=""

TMP_DB="/tmp/kh-visual-$$.db"
LOG_DIR=""
PIDS=()

usage() {
  sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

stop_tree() {
  local pid="$1"
  local child
  while IFS= read -r child; do
    [[ -n "$child" ]] && stop_tree "$child"
  done < <(pgrep -P "$pid" 2>/dev/null || true)
  kill "$pid" 2>/dev/null || true
}

cleanup() {
  local pid
  for pid in "${PIDS[@]:-}"; do
    [[ -n "$pid" ]] && stop_tree "$pid"
  done
  for pid in "${PIDS[@]:-}"; do
    [[ -n "$pid" ]] && wait "$pid" 2>/dev/null || true
  done
  rm -f "${TMP_DB}" "${TMP_DB}-shm" "${TMP_DB}-wal"
  [[ -n "$LOG_DIR" ]] && rm -rf "$LOG_DIR"
}

wait_for_url() {
  local name="$1" url="$2" log_file="$3"
  local deadline=$((SECONDS + WAIT_TIMEOUT_S))
  while ((SECONDS < deadline)); do
    if curl -fsS -o /dev/null "$url" 2>/dev/null; then
      return 0
    fi
    sleep "$POLL_INTERVAL_S"
  done
  printf 'visual-check: %s failed to respond at %s within %ss\n' \
    "$name" "$url" "$WAIT_TIMEOUT_S" >&2
  [[ -f "$log_file" ]] && tail -n 60 "$log_file" >&2
  exit 1
}

# Start an offline analysis of each lecture and wait until no analysis job is active.
analyze_lectures() {
  local api="$1" id deadline
  for id in ${ANALYZE//,/ }; do
    curl -fsS -o /dev/null -X POST "$api/lectures/$id/analyze"
    deadline=$((SECONDS + ANALYZE_TIMEOUT_S))
    until curl -fsS "$api/lectures/$id/analysis" | grep -q '"active_job_id":null'; do
      if ((SECONDS >= deadline)); then
        printf 'visual-check: lecture %s analysis did not finish within %ss\n' \
          "$id" "$ANALYZE_TIMEOUT_S" >&2
        exit 1
      fi
      sleep "$POLL_INTERVAL_S"
    done
  done
}

while (($#)); do
  case "$1" in
    --routes)
      ROUTES="$2"
      shift 2
      ;;
    --base-url)
      BASE_URL="$2"
      shift 2
      ;;
    --out)
      OUT_DIR="$2"
      shift 2
      ;;
    --themes)
      THEMES="$2"
      shift 2
      ;;
    --analyze)
      ANALYZE="$2"
      shift 2
      ;;
    --capture)
      CAPTURE="$2"
      shift 2
      ;;
    --clip)
      CLIP="$2"
      shift 2
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -n "$ANALYZE" && -n "$BASE_URL" ]]; then
  printf 'visual-check: --analyze needs the throwaway stack, drop --base-url\n' >&2
  exit 2
fi

if [[ -z "$OUT_DIR" ]]; then
  OUT_DIR="$(mktemp -d /tmp/kh-visual-XXXXXX)"
else
  mkdir -p "$OUT_DIR"
fi

if [[ -z "$BASE_URL" ]]; then
  LOG_DIR="$(mktemp -d /tmp/kh-visual-logs-XXXXXX)"
  trap cleanup EXIT INT TERM

  (
    cd "$ROOT/ai-service"
    AI_MODEL="test" OPENROUTER_API_KEY="" EXAM_AI_MODEL="" \
      exec uv run fastapi run --port "$AI_PORT"
  ) >"$LOG_DIR/ai.log" 2>&1 &
  PIDS+=($!)

  (
    cd "$ROOT/backend"
    DATABASE_URL="sqlite:///$TMP_DB" AI_SERVICE_URL="http://127.0.0.1:$AI_PORT" \
      exec uv run fastapi run --port "$API_PORT"
  ) >"$LOG_DIR/backend.log" 2>&1 &
  PIDS+=($!)

  (
    cd "$ROOT/frontend"
    BACKEND_URL="http://127.0.0.1:$API_PORT" \
      exec npx vite --host 127.0.0.1 --port "$WEB_PORT" --strictPort
  ) >"$LOG_DIR/frontend.log" 2>&1 &
  PIDS+=($!)

  wait_for_url "ai-service" "http://127.0.0.1:$AI_PORT/health" "$LOG_DIR/ai.log"
  wait_for_url "backend" "http://127.0.0.1:$API_PORT/health" "$LOG_DIR/backend.log"
  wait_for_url "frontend" "http://127.0.0.1:$WEB_PORT/" "$LOG_DIR/frontend.log"
  BASE_URL="http://127.0.0.1:$WEB_PORT"
  [[ -n "$ANALYZE" ]] && analyze_lectures "http://127.0.0.1:$API_PORT"
fi

node "$ROOT/scripts/visual_check.mjs" \
  --base-url "$BASE_URL" \
  --routes "$ROUTES" \
  --themes "$THEMES" \
  --out "$OUT_DIR" \
  --capture "$CAPTURE" \
  ${CLIP:+--clip "$CLIP"}
