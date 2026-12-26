#!/usr/bin/env bash
# Online backup of the Kitzur Hub SQLite database, safe while the app runs (WAL included).
# Copies land in /app/data/backups on the backend-data volume; the last 7 are kept.
set -euo pipefail
cd "$(dirname "$0")/../.."
stamp="$(date -u +%Y%m%d-%H%M%S)"
docker compose -f compose.yaml -f deploy/azure/compose.azure.yaml exec -T backend python - "$stamp" <<'PY'
import os, pathlib, sqlite3, sys

db = os.environ["DATABASE_URL"].removeprefix("sqlite:///")
out_dir = pathlib.Path(db).parent / "backups"
out_dir.mkdir(exist_ok=True)
target = out_dir / f"app-{sys.argv[1]}.db"
if not os.path.isfile(db) or os.path.getsize(db) == 0:
    sys.exit(f"backup failed: no database at {db}")
src, dst = sqlite3.connect(db), sqlite3.connect(target)
with dst:
    src.backup(dst)
dst.close()
src.close()
for old in sorted(out_dir.glob("app-*.db"))[:-7]:
    old.unlink()
print("backup ok:", target)
PY
