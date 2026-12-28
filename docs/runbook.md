# Runbook

How Kitzur Hub fails, how it heals, and what to do when something goes wrong.

## Failure drills

The system is broken on purpose from outside, on a throwaway Compose project (`kitzur-drills`, ports 18000 and 18501, its own volume, `AI_MODEL=test`), so your real data is never touched. Nothing in the app can break itself: the status page only watches.

```bash
scripts/check_all.sh drills                                     # every drill, then the stack is removed
python3 scripts/run_drills.py --only backend-crash --hold 10 --keep   # one drill, fault held 10 s, stack left up
open http://localhost:18501/status                              # watch it go red and come back
```

| Drill | What breaks it | What the user sees | How it heals |
|---|---|---|---|
| `ai-down` | `docker compose stop ai-service` | AI actions answer "שירות ה-AI לא זמין כרגע" within a few seconds (`503`); courses, tasks and practice keep working | `start` it; `/health/ai` is `200` again |
| `backend-down` | `docker compose stop backend` | nginx still serves the app; every page shows "אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב." with a retry button (`502` behind the proxy) | `start` it; retry loads the data |
| `backend-crash` | the server process exits mid-job (`sh -c 'kill -TERM 1'` inside the container) | the status page shows "השרת לא עונה", "השרת הופעל מחדש", "עבודה אחת שוחזרה", "הכל תקין" | Docker's `restart: unless-stopped` restarts it by itself; startup recovery requeues the running lecture analysis and it finishes |
| `queue-full` | a queue of 2 with 1 busy worker | a new AI request gets "יש עומס כרגע. חכו כמה שניות ונסו שוב." (`429`); `/health/jobs` shows the queue at its limit | the worker drains the queue |
| `slow-ai` | the whole drill run uses a slow AI stream (`OFFLINE_STREAM_DELAY_MS`); this drill watches one long job | a lecture analysis keeps reporting progress; other requests stay fast | the job finishes |
| `backup-restore` | the database volume is deleted (`down -v`) | the data made before the backup is gone | `scripts/backup_db.sh restore` brings it back |

Why `kill -TERM 1` and not `docker compose kill`: Docker treats `kill` and `stop` as manual stops and never restarts them, and the container's PID 1 ignores `SIGKILL` sent from inside. Only a process that exits on its own shows real self-healing.

### Last run (16 Dec 2026, Docker 29.10.1)

```text
PASS  ai-down             1.9s  question 503 in 0.1s, courses 200, AI back
      expected: AI requests get 503 within seconds, other pages keep working, the AI comes back
PASS  backend-down        4.8s  app 200, api 502, backend back
      expected: nginx still serves the app, the API answers 502, the backend comes back
PASS  backend-crash     125.4s  Docker restarted it: True, new boot: True, jobs recovered: 1, job finished: True
      expected: Docker restarts the crashed backend, startup recovery requeues the job, it finishes
PASS  queue-full        135.4s  429: True (Job queue is full, try again soon), queue at limit: True, drained: True
      expected: a full queue answers 429, /health/jobs shows it at the limit, then it drains
PASS  slow-ai           161.3s  events 8 -> 12, health in 0.00s, job finished: True
      expected: with a slow AI a job keeps reporting progress, the API stays fast, the job finishes
PASS  backup-restore     20.3s  course created 201, gone after volume loss: True, back after restore: True
      expected: after losing the volume, restoring the backup brings back data made before it
Drills: 6 passed, 0 failed
```

## Status page

The status page (`/status`, linked at the bottom of the course side column) polls `/health`, `/health/ai` and `/health/jobs` every 2 seconds. `/health` carries a per-boot id, so a restart shorter than one poll still shows up; `/health/jobs` reports the jobs recovered on startup and the queue limit.

## Backup and restore

```bash
scripts/backup_db.sh backup                       # consistent copy of the live database into backups/
scripts/backup_db.sh restore backups/<file>.db    # asks for yes, saves the current database first
```

`backup` uses SQLite's online backup, so nothing in the WAL is lost, and prints the new file's path.
It needs a running backend. `restore` works with the backend up, stopped, crash looping or removed:

1. Asks for `yes`.
2. Copies the file onto the volume and checks it there. A damaged file, or one made by a newer
   version of the app, is refused while the backend keeps running.
3. Stops the backend and saves the current database to `backups/`. If that fails, nothing is
   replaced and the backend starts again. A damaged current database is kept as raw bytes (with its
   `-wal` file, if there is one); an empty volume has nothing to save, and the script says so.
4. Replaces the database, starts the backend and waits until `/health` answers.

To undo a restore, restore the file named in "Saved the current database to". Backups are never
committed (`*.db` is ignored).

## Troubleshooting

Problems hit while building the failure drills, with their fix.

| Symptom | Cause | Fix |
|---|---|---|
| A crashed container stays `exited` | `docker compose kill` and `stop` are manual stops; Docker's restart policy ignores them | Make the process exit from inside: `docker compose exec backend sh -c 'kill -TERM 1'` |
| `docker compose exec backend kill -TERM 1` exits with `127` | The slim backend image has no `kill` program | Use the shell's built-in: `sh -c 'kill -TERM 1'` |
| `npm run gen:api` exits with `127` | `node_modules` is missing (for example in a fresh worktree) | `cd frontend && npm ci` |
| `openapi.json matches the code` fails right after regenerating | The check diffs against Git's index, and the new files are not staged | `git add frontend/openapi.json frontend/src/api/schema.d.ts frontend/src/api/generated.ts` |
| An e2e test that fakes `502` shows a blank page | A route pattern like `**/api/**` also matches Vite's own `/src/api/*.ts` modules | Match the request path: `(url) => url.pathname.startsWith("/api/")` |
| A restored database is read-only for the backend | A file copied with `docker cp` keeps the host's owner, not the container's `appuser` | `scripts/backup_db.sh restore` writes it through a one-off backend container instead |
