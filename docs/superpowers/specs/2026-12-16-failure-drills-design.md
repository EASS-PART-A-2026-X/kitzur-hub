# Design Spec: Stage 3.13 (Failure Drills, Status Page and Runbook)

Date: 2026-12-16
Target branch: `ex3/3.13-failure-drills`
Depends on: 3.3b (durable queue, startup recovery, `/health/jobs`), 3.4 (`/health/ai`)

## 1. Intent

The course requires "automated and failure tests" and "a short runbook" for EX3 (course
`guides/assignments-and-rules.md#ex3`). Lecture 10 defines the runbook as README sections, one of
them a **Failure drills** table ("what to stop, what the user sees"). Lecture 9's completion check
asks that a request with the AI service stopped returns `503` within a few seconds, not 30 or more,
and that the UI shows a friendly sentence with the AI service stopped and with the backend stopped.
The English video must deliberately show one fault and its recovery.

The owner wants this to look polished, not minimal: a grader should **see** the system break and
heal, as a simple pipeline: red, what happens next, what happens next, green again.

## 2. Goals, non-goals, anti-goals

Goals:
- One command runs every drill against a real Docker Compose stack and prints a clear result table.
- An in-app status page shows live health and, for each outage, a timeline of how the system
  recovered, built only from what the page observes.
- README gains the Failure drills and Troubleshooting runbook sections.

Non-goals:
- No CI job for drills (owner decision). Drills run locally.
- No self-healing under local `uv run`: restarting a dead process is the supervisor's job (Docker),
  not the app's. In that mode the status page simply shows the outage.

Anti-goals (a failure even if it technically works):
- **No crash or chaos endpoints in the product.** The app never breaks itself; drills break it from
  outside (owner decision after weighing a "trigger mayhem" button).
- **No faked pipeline.** Every step on the status page comes from a real observation or a value the
  backend reports. Nothing is animated on a timer to look like progress.
- Drills never touch the owner's real data volume.

## 3. Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| A. In-app "trigger mayhem" button, services crash themselves, Docker restarts them | One click for the grader, but crash code in the product (flag, rate limit, tests), two ways to break things, live-demo risk | Rejected by owner |
| B. Simulated fault mode (service acts broken for N seconds) | Safe, works anywhere, but recovery is acted, not real | Rejected: breaks the plan's "real progress, not a fake bar" rule |
| C. Separate controller service with the Docker socket | Security hole, a fourth service only for demos | Rejected |
| **D. Observe-only status page + external drill script** | Same visual story; the terminal shows who broke it, the page shows who healed it | **Chosen** |

## 4. Design

### 4.1 Drill runner

- Entry point: `scripts/check_all.sh drills` (new section, not part of the default run, since drills
  take minutes). The drill logic lives in its own script under `scripts/`.
- Runs a **separate Compose project** (own project name, own volume, own ports via the existing
  `BACKEND_PORT` / `FRONTEND_PORT` variables) with `AI_MODEL=test`, so it never touches real data
  and never calls a paid model (hard rule 6). Tears it down at the end.
- Each drill: print the prediction, break, observe, assert, restore, print one colored result row
  (drill, expected, observed, time, PASS/FAIL). The script ends with a summary line and a non-zero
  exit code when any drill fails.
- The runner checks over HTTP only (no browser): a plain script, no Node dependency. What the user
  sees is proven by `e2e/ui-states.spec.ts` (one test per friendly sentence, added if missing) and
  by the status page. (Builder check, my call.)
- Demo mode: the runner can run one named drill and hold the fault for N seconds before restoring,
  so the status page cannot miss a short outage on camera. The video points the browser at the
  drill stack's frontend port. (Builder check, my call.)

Drills:

| # | Drill | Break | Expected | Restore |
|---|---|---|---|---|
| 1 | AI down | stop the AI service | an AI request returns `503` within a few seconds; non-AI pages still work; `/health/ai` is `503` | start it, `/health/ai` back to `200` |
| 2 | Backend down | stop the backend | nginx still serves the app; the API path fails; the UI shows its friendly sentence | start it |
| 3 | Backend crash mid-job | start a slow job, then crash the backend process so Docker restarts it | the container comes back on its own; startup recovery requeues the job; the job finishes | none (self-healing) |
| 4 | Queue full | run the backend with a tiny `JOB_QUEUE_MAX` and a slow AI, enqueue past the limit | `429` with the shared error message; `/health/jobs` shows the queue at the limit | restore settings, queue drains |
| 5 | Slow AI | run the AI service with `OFFLINE_STREAM_DELAY_MS` raised | a job still reports progress events while slow and finishes; nothing hangs | restore the delay |
| 6 | Backup and restore | back up the database, delete the volume, restore the backup | data created before the drill is present after restore | none |
| 7 | `/health/jobs` | checked inside drills 3 to 5 | counts match what the drill did | none |

### 4.2 Status page

- Route `/status`, outside the course layout. A small colored dot in the app header (green, amber,
  red) links to it, so students are not handed a large menu item.
- Three tiles, refreshed every few seconds:
  - **Backend**: reachable or not.
  - **AI service**: from `GET /health/ai`.
  - **Job queue**: workers alive, queued, running, oldest queued age, from `GET /health/jobs`.
- When the backend is unreachable the page still renders (nginx serves it): the Backend tile is
  red and the other two show "unknown".
- **Recovery timeline**: when a tile changes state, the page opens an incident and appends steps
  with timestamps, then closes it when everything is green again. Example:
  `Backend unreachable 14:02:11 -> back up, new boot 14:02:17 -> 1 job recovered -> healthy -> job finished 14:02:25`.
  The timeline lives in the browser (it is a view of observations, not stored history).
- Small backend addition so the page can observe a restart and the recovery: `GET /health` adds a
  per-boot identifier and the boot time next to its `status` field (additive, so the Docker health
  check, which only needs a `200`, is unchanged). `GET /health/jobs` adds the jobs recovered on
  startup. `/health` carries the boot identifier because it is the first thing reachable after a
  restart; a changed identifier proves a restart even when the outage was shorter than one poll.
  (Builder check, my call.)
- Hebrew labels in `i18n/locales/he.ts`, Night Studio styling with tokens, every state covered by
  `e2e/ui-states.spec.ts`.

### 4.3 Backup and restore script (owner decision)

- A real script for the owner's own data, not only a drill step: `scripts/backup_db.sh` with
  `backup` and `restore` commands, working on the running Compose stack.
- `backup` takes a consistent copy of the live SQLite database (SQLite's online backup, not a raw
  file copy) and writes a dated file outside the repo's tracked files (`.db` files are never
  committed, hard rule 7).
- `restore` stops the backend, puts the chosen backup in place in the volume, and starts the
  backend again; it asks for confirmation because it overwrites current data.
- Drill 6 calls this same script against the drill stack, so the drill proves the real tool.
- The runbook documents both commands for the real `backend-data` volume.

### 4.4 Runbook

README gains the two missing Lecture 10 sections:
- **Failure drills**: the drill table, a dated copy of the runner's output, and what the user sees.
- **Troubleshooting**: symptom, cause, fix, only for problems actually hit.

The other six sections already exist; they get light edits only where the drills change something.

### 4.5 Video use

Terminal (drill runner) on one side, `/status` on the other: the grader sees the command break the
backend, the tile turn red, the timeline fill, and the tile turn green.

## 5. Constraints

- All repo Hard rules and Code standards (named constants, typed payloads, file size limits,
  docstrings, no inline styles, no em dashes).
- `scripts/check_all.sh` is a gate file: editing it goes through the owner's permission prompt.
- The health payload change regenerates the frontend schema types (one source of truth).

## 6. Left to the builder

- Which command crashes the backend so Docker's restart policy applies. A plain `docker kill` or
  `docker stop` counts as a manual stop and is **not** restarted; killing the server process from
  inside the container probably is. Spike it first.
- Whether nginx keeps reaching the backend after a restart (it resolves `backend` at startup, per
  `compose.yaml`). Check during the spike; if the IP can change, add a resolver so the frontend
  survives a backend restart.
- Poll interval, timeline step wording, and how long a closed incident stays visible.
