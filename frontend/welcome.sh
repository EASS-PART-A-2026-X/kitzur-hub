#!/bin/sh
# Print a welcome banner with the app URLs when the frontend container starts.
# nginx runs every executable script in /docker-entrypoint.d/ before it starts, and the
# frontend starts only after the backend is healthy, so the banner shows near the end of
# "docker compose up". The host ports come from Compose, because the container cannot see them.
set -eu

FRONTEND_PORT="${FRONTEND_PORT:-8501}"
BACKEND_PORT="${BACKEND_PORT:-8000}"

cat <<EOF

  ============================================================
    Welcome to Kitzur Hub! Your study hub is starting up.
  ============================================================

    App:            http://localhost:${FRONTEND_PORT}
    System status:  http://localhost:${FRONTEND_PORT}/status
    API docs:       http://localhost:${BACKEND_PORT}/docs

    Stop the stack: docker compose down

EOF
