#!/usr/bin/env bash
# Back up or restore the backend's SQLite database in the running Compose stack.
#
#   scripts/backup_db.sh backup          write backups/app-YYYYmmdd-HHMMSS.db and print its path
#   scripts/backup_db.sh restore FILE    save the current database, then replace it with FILE
#                                        (asks first)
#
# COMPOSE_PROJECT_NAME picks the stack (the failure drills use their own); ASSUME_YES=1 skips
# the question (drills only). Backups stay out of Git: *.db is ignored.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DB=/app/data/app.db
TMP=/app/data/backup-in-progress.db
BACKUP_DIR=backups
HEALTH_URL=http://127.0.0.1:8000/health
HEALTH_TRIES=60
SQLITE_MAGIC="SQLite format 3"
SAFETY_NOTE="Saved the current database to"

# SQLite's online backup API copies a consistent snapshot while the backend keeps writing;
# a plain file copy could miss pages still in the WAL file.
BACKUP_PY='import sqlite3, sys
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
dst.close()
src.close()'

HEALTH_PY='import sys, urllib.request
urllib.request.urlopen(sys.argv[1], timeout=2)'

backup() {
  docker compose exec -T backend python -c "$BACKUP_PY" "$DB" "$TMP"
  mkdir -p "$BACKUP_DIR"
  local out
  # The process id keeps two backups taken in the same second apart.
  out="$BACKUP_DIR/app-$(date +%Y%m%d-%H%M%S)-$$.db"
  docker compose cp "backend:$TMP" "$out" >/dev/null
  docker compose exec -T backend rm -f "$TMP"
  echo "$out"
}

restore() {
  local file="${1:-}"
  if [[ -z "$file" || ! -f "$file" ]]; then
    echo "No such backup: ${file:-<missing argument>}" >&2
    exit 1
  fi
  if [[ "$(head -c ${#SQLITE_MAGIC} "$file")" != "$SQLITE_MAGIC" ]]; then
    echo "Not a SQLite database: $file" >&2
    exit 1
  fi
  if [[ "${ASSUME_YES:-}" != 1 ]]; then
    local answer
    read -r -p "Type yes to overwrite the current database: " answer
    [[ "$answer" == yes ]] || { echo "Cancelled, nothing changed."; exit 1; }
  fi
  # Assigned on its own line so a failed safety copy stops the restore (set -e).
  local safety
  safety="$(backup)"
  echo "$SAFETY_NOTE $safety"
  docker compose stop backend >/dev/null
  # From here on, any failure still brings the backend back up.
  trap 'docker compose start backend >/dev/null' EXIT
  # Written through a one-off backend container, so the file belongs to the app user. The copy
  # lands next to the database and is renamed over it, so a broken copy never replaces it, and
  # the old WAL and shared-memory files go with the old database.
  docker compose run --rm --no-deps -T --entrypoint sh backend \
    -c 'cat > "$1.restore" && mv "$1.restore" "$1" && rm -f "$1-wal" "$1-shm"' sh "$DB" <"$file"
  trap - EXIT
  docker compose start backend >/dev/null
  local try
  for ((try = 0; try < HEALTH_TRIES; try++)); do
    if docker compose exec -T backend python -c "$HEALTH_PY" "$HEALTH_URL" 2>/dev/null; then
      echo "Restored $file"
      return
    fi
    sleep 1
  done
  echo "Restored $file, but the backend did not answer /health within ${HEALTH_TRIES}s" >&2
  exit 1
}

case "${1:-}" in
  backup) backup ;;
  restore) restore "${2:-}" ;;
  *) echo "usage: scripts/backup_db.sh backup | restore FILE" >&2; exit 2 ;;
esac
