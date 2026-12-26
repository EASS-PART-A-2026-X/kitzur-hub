#!/usr/bin/env bash
# Collect the AI requests of one demo lecture that have no recorded answer yet.
#
# Runs the app's own analysis job against the offline AI service. Each unanswered request is
# written to PENDING_DIR/<kind>/<digest>.md; save its answer as raw JSON in
# ai-service/app/recordings/<kind>/<digest>.json and run this again until it prints DONE.
# A rejected answer fails the run with the app's own reason. No network, no API key.
#
# Usage: scripts/demo_content/record.sh TRANSCRIPT PENDING_DIR COURSE_NAME COURSE_CODE SEMESTER
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TRANSCRIPT="$1"; PENDING="$2"; shift 2
rm -rf "${PENDING:?}/RadarClassifyRequest" "$PENDING/LectureSummaryRequest" \
  "$PENDING/SummaryOverviewRequest" "$PENDING/LectureTasksRequest" \
  "$PENDING/PracticeCardsRequest" "$PENDING/answers.txt"
mkdir -p "$PENDING"
PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')"
AI_MODEL=test DEMO_PENDING_DIR="$PENDING" DEMO_AI_PORT="$PORT" PYTHONPATH="$ROOT/ai-service" \
  "$ROOT/ai-service/.venv/bin/python" "$ROOT/scripts/demo_content/capture_service.py" 2>"$PENDING/service.log" &
SERVICE=$!
trap 'kill "$SERVICE" 2>/dev/null || true' EXIT
HEALTHY=
for _ in $(seq 50); do
  curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && { HEALTHY=1; break; }
  sleep 0.2
done
if [ -z "$HEALTHY" ]; then
  echo "ERROR: the capture service never became healthy on port $PORT:" >&2
  tail -12 "$PENDING/service.log" >&2
  exit 1
fi
PYTHONPATH="$ROOT/backend" "$ROOT/backend/.venv/bin/python" "$ROOT/scripts/demo_content/analyze.py" \
  "$TRANSCRIPT" "$@" "http://127.0.0.1:$PORT" "$PENDING" || {
  echo "REJECTED: the app refused an answer:"; grep -E "Error|error|retr|segment" "$PENDING/service.log" | tail -12; exit 1; }
