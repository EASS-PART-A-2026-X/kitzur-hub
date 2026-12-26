#!/usr/bin/env bash
# Back up or restore the backend's SQLite database in a Compose stack.
#
#   scripts/backup_db.sh backup          write backups/app-YYYYmmdd-HHMMSS.db and print its path
#                                        (needs a running backend)
#   scripts/backup_db.sh restore FILE    save the current database, then replace it with FILE
#                                        (asks first; works with the backend up or down)
#
# COMPOSE_PROJECT_NAME picks the stack (the failure drills use their own); ASSUME_YES=1 skips
# the question (drills only). Backups stay out of Git: *.db is ignored.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Where the volume is mounted; only a database inside it can be restored.
VOLUME=/app/data
TMP=$VOLUME/backup-in-progress.db
BACKUP_DIR=backups
HEALTH_URL=http://127.0.0.1:8000/health
HEALTH_TRIES=60
SQLITE_MAGIC="SQLite format 3"
SAFETY_NOTE="Saved the current database to"
# Exit codes of SAVE_PY; Python, sh and Docker use neither.
NO_DATABASE=44
SAVED_RAW=45

# Prints the database file DATABASE_URL names inside the container, as the backend resolves it.
DB_PATH_PY='import os, sys
from sqlalchemy import make_url
from app.settings import get_settings
url = make_url(get_settings().database_url)
if url.get_backend_name() != "sqlite" or url.database in (None, "", ":memory:"):
    sys.exit("DATABASE_URL does not name a SQLite file")
print(os.path.abspath(url.database))'

# SQLite's online backup API copies a consistent snapshot while the backend keeps writing;
# a plain file copy could miss pages still in the WAL file. Connecting creates a missing file, so
# without the check a wrong path would give an empty "backup".
BACKUP_PY='import os, sqlite3, sys
if not os.path.exists(sys.argv[1]) or os.path.getsize(sys.argv[1]) == 0:
    sys.exit(f"No database to back up at {sys.argv[1]}")
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
dst.close()
src.close()'

# Writes stdin next to the database and checks it there: a cut file still starts like a database,
# and a schema revision this code does not know would stop the backend at startup.
STAGE_PY='import os, shutil, sqlite3, sys
from alembic.script import ScriptDirectory
from app.migrate import alembic_config
staged = sys.argv[1]
problem = "the copy was interrupted"
try:
    with open(staged, "wb") as out:
        shutil.copyfileobj(sys.stdin.buffer, out)
    db = sqlite3.connect(f"file:{staged}?mode=ro&immutable=1", uri=True)
    found = [row[0] for row in db.execute("PRAGMA quick_check")]
    problem = "" if found == ["ok"] else "damaged database: " + "; ".join(found)
    if db.execute("SELECT 1 FROM sqlite_master WHERE name = ?", ("alembic_version",)).fetchone():
        scripts = ScriptDirectory.from_config(alembic_config())
        known = {script.revision for script in scripts.walk_revisions()}
        used = {row[0] for row in db.execute("SELECT version_num FROM alembic_version")}
        if used - known:
            problem = f"made by a newer version (schema {used - known})"
    db.close()
except sqlite3.DatabaseError as error:
    problem = f"damaged database: {error}"
finally:
    if problem:
        os.remove(staged)
sys.exit(problem or 0)'

# Prints a copy of the database with its WAL merged in. SQLite opens only a scratch copy, because
# closing a damaged database can delete its WAL. A damaged database is a common reason to
# restore, so its raw bytes are printed then.
SAVE_PY='import os, shutil, sqlite3, sys, tempfile
path, no_database, saved_raw = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
if not os.path.exists(path) or os.path.getsize(path) == 0:
    sys.exit(no_database)
with tempfile.TemporaryDirectory() as folder:
    copy, code = os.path.join(folder, "copy.db"), 0
    shutil.copyfile(path, copy)
    if os.path.exists(path + "-wal"):
        shutil.copyfile(path + "-wal", copy + "-wal")
    try:
        db = sqlite3.connect(copy)
        db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        intact = [row[0] for row in db.execute("PRAGMA quick_check")] == ["ok"]
        db.close()
    except sqlite3.DatabaseError:
        intact = False
    if not intact:
        copy, code = path, saved_raw
    with open(copy, "rb") as file:
        shutil.copyfileobj(file, sys.stdout.buffer)
    sys.stdout.flush()
sys.exit(code)'

HEALTH_PY='import sys, urllib.request
urllib.request.urlopen(sys.argv[1], timeout=2)'

new_backup_path() {
  mkdir -p "$BACKUP_DIR"
  # The process id keeps two backups taken in the same second apart.
  echo "$BACKUP_DIR/app-$(date +%Y%m%d-%H%M%S)-$$.db"
}

backup() {
  DB="$(docker compose exec -T backend python -c "$DB_PATH_PY")"
  docker compose exec -T backend python -c "$BACKUP_PY" "$DB" "$TMP"
  local out
  out="$(new_backup_path)"
  docker compose cp "backend:$TMP" "$out" >/dev/null
  docker compose exec -T backend rm -f "$TMP"
  echo "$out"
}

# A container of its own reaches the volume whether the backend is up, down or crash looping, and
# writes files as the app user.
one_off() {
  local entrypoint="$1"
  shift
  docker compose run --rm --no-deps -T --entrypoint "$entrypoint" backend "$@"
}

# Copies the stopped backend's database to the host, and stops the restore when it cannot.
save_current() {
  local out status=0
  out="$(new_backup_path)"
  one_off python -c "$SAVE_PY" "$DB" "$NO_DATABASE" "$SAVED_RAW" </dev/null >"$out" || status=$?
  if [[ $status == "$NO_DATABASE" ]]; then
    rm -f "$out"
    echo "No current database to save"
    return
  fi
  if [[ ($status != 0 && $status != "$SAVED_RAW") || ! -s "$out" ]]; then
    rm -f "$out"
    echo "Could not save the current database, so it was not replaced" >&2
    exit 1
  fi
  if [[ $status == "$SAVED_RAW" ]]; then
    echo "The current database is damaged; its raw files are kept as they are" >&2
    one_off sh -c 'if [ -f "$1-wal" ]; then cat "$1-wal"; fi' sh "$DB" </dev/null >"$out-wal"
    [[ -s "$out-wal" ]] || rm -f "$out-wal"
  fi
  echo "$SAFETY_NOTE $out"
}

# --no-recreate keeps an existing container as it is; "up" also works when there is none.
start_backend() {
  docker compose up -d --no-deps --no-recreate backend >/dev/null
}

# Runs when a restore stops halfway: drop the unused copy and bring the backend back.
undo_restore() {
  one_off rm -f "$DB.restore" </dev/null || true
  start_backend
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
  DB="$(one_off python -c "$DB_PATH_PY" </dev/null)"
  # Anywhere else, the one-off container would write to its own disk and lose it.
  if [[ "$DB" != "$VOLUME"/* ]]; then
    echo "Cannot restore, nothing changed: $DB is not on the volume $VOLUME" >&2
    exit 1
  fi
  # Checked on the volume before anything stops, so a bad file costs nothing.
  if ! one_off python -c "$STAGE_PY" "$DB.restore" <"$file"; then
    echo "Cannot restore, nothing changed: $file" >&2
    exit 1
  fi
  trap undo_restore EXIT
  docker compose stop backend >/dev/null
  save_current
  # Renamed over the database, so a broken copy never replaces it. The old WAL files go first:
  # SQLite would replay them into the new database.
  one_off sh -c 'rm -f "$1-wal" "$1-shm" && mv "$1.restore" "$1"' sh "$DB" </dev/null
  trap - EXIT
  start_backend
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
