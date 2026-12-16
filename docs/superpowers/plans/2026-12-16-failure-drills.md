# Failure Drills, Status Page and Runbook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove on a real Compose stack that Kitzur Hub breaks and heals, show it live on an
observe-only status page, and document it as the runbook.

**Architecture:** A stdlib Python drill runner (`scripts/drills/`) drives a separate Compose
project from outside and prints a colored result table. The backend reports a per-boot identity
and startup recovery count; a React status page polls the three health endpoints and turns each
change into a recovery timeline with a pure reducer. `scripts/backup_db.sh` backs up and restores
the live SQLite database.

**Tech Stack:** FastAPI, SQLModel, pytest; React 19, TanStack Query, Mantine, Vitest, MSW,
Playwright; Docker Compose; Python 3 stdlib for scripts; bash for the backup script.

**Spec:** `docs/superpowers/specs/2026-12-16-failure-drills-design.md`

## Global Constraints

- Every Hard rule and Code standard in `AGENTS.md`: no magic strings or numbers, typed payloads,
  docstrings and JSDoc everywhere, files at most 300 lines (components 200, tests 400), no inline
  styles, no em dashes, labels only in `frontend/src/i18n/locales/he.ts`.
- No crash or chaos endpoints in the product. The app never breaks itself.
- No faked pipeline: every timeline step comes from an observation or a backend-reported value.
- Drills never touch the owner's real `backend-data` volume; they run Compose project
  `kitzur-drills` with `AI_MODEL=test`, `BACKEND_PORT=18000`, `FRONTEND_PORT=18501`.
- Tests never call Docker or the network (hard rule 6): drill logic is tested with fakes.
- No CI job for drills. `scripts/check_all.sh drills` is a new section outside the default run.
- `scripts/check_all.sh` is a gate file: its edit goes through the owner's permission prompt.
- Commits: the owner commits; `/finish-stage` commits, pushes and opens the PR. Tasks end with a
  green targeted check, not a commit.

## Review Focus

1. Backend restarts faster than one poll: the page never sees it unreachable, but the changed boot
   identifier still records a "restarted" incident (test in Task 2).
2. Page opened while the backend is already down: red tile, an incident that starts at
   "unreachable" with no earlier boot, no claim of a crash it did not see (test in Task 2).
3. Backend down while the AI service is fine: AI and queue tiles show "unknown", and no AI incident
   opens because the AI probe goes through the backend (test in Task 2).
4. Drill runner interrupted (Ctrl+C or a failing assert) mid-drill: services restored and the
   drill project torn down in a `finally` path (test in Task 5).
5. `restore` given a missing file: clear error, nothing stopped or overwritten (check in Task 6).

---

### Task 0: Claim the stage and spike the two unknowns

**Files:**
- Modify: `docs/progress.json` (through the script only), `docs/decisions.md`
- Possibly modify: `frontend/nginx.conf`

- [ ] **Step 1:** `python3 scripts/progress.py 3.13 in_progress --agent claude`, then create branch
  `ex3/3.13-failure-drills` from `main`, and confirm `git status` is clean.
- [ ] **Step 2: Crash method spike.** With `AI_MODEL=test docker compose -p kitzur-drills up --build --wait`
  (ports 18000 and 18501), try in order and keep the first one after which
  `docker compose -p kitzur-drills ps backend` shows the container restarted by itself
  (`RestartCount` grows in `docker inspect`): (a) `docker compose kill -s SIGKILL backend`,
  (b) `docker compose exec backend kill -TERM 1`, (c) any other in-container exit of PID 1.
  Plain `docker stop` and `docker compose stop` are manual stops and are not expected to restart.
- [ ] **Step 3: nginx spike.** After each restart from Step 2, `curl -s -o /dev/null -w "%{http_code}" localhost:18501/api/health`
  must print `200` within 15 s. If it stays `502`, add Docker's resolver to `frontend/nginx.conf`
  (`resolver 127.0.0.11 valid=10s;`, upstream in a variable, and a `rewrite` that strips `/api`
  since a variable `proxy_pass` no longer strips the prefix) and repeat.
- [ ] **Step 4:** Append both findings to `docs/decisions.md` (date `2026-12-16`, decision, why).
  Tear down with `docker compose -p kitzur-drills down -v`.

---

### Task 1: Backend reports boot identity and startup recovery

**Files:**
- Modify: `backend/app/models/job.py` (`JobsHealth`), `backend/app/main.py`, `backend/app/worker.py`, `backend/app/state.py`
- Create: `backend/app/models/health.py`
- Modify: `backend/tests/test_health.py`, `frontend/openapi.json`, `frontend/src/api/schema.d.ts` (generated)

**Interfaces:**
- Produces: `GET /health` returns `ServiceHealth { status: "ok", boot_id: str, started_at: datetime (aware UTC) }`.
  `GET /health/jobs` returns `JobsHealth` plus `recovered_on_startup: int` and `queue_max: int`.
- `WorkerPool.recovered_on_startup: int` set by `recover_on_startup()`; `AppState.started_at: datetime`.

- [ ] **Step 1: Write the failing tests** in `backend/tests/test_health.py`:
  - `test_health_reports_boot`: `/health` is `200`, `status == "ok"`, `boot_id` is a non-empty
    string equal to the worker pool's `boot_id`, `started_at` parses as an aware datetime.
  - `test_boot_id_changes_on_restart`: two `create_app` instances on the same database file
    (follow `test_persistence.py`) report different `boot_id`s.
  - `test_health_jobs_reports_recovery`: a job left `running` by an earlier boot (reuse
    `queue_helpers.py`) gives `recovered_on_startup == 1` on the next app's `/health/jobs`;
    `queue_max` equals the app's `QueueSettings.queue_max`.
- [ ] **Step 2:** `cd backend && uv run pytest tests/test_health.py -q`: the three new tests FAIL.
- [ ] **Step 3: Implement.** `ServiceHealth` SQLModel in `app/models/health.py`; `/health` takes the
  app state dependency and reads `workers.boot_id` and `state.started_at` (set from `clock()` in
  `lifespan`); `recover_on_startup()` stores its count on the pool; `health_jobs` fills the two
  new fields. Status value is a named constant, not a bare `"ok"`.
- [ ] **Step 4:** `uv run pytest tests/test_health.py -q` PASS, then `scripts/check_all.sh backend`.
- [ ] **Step 5:** Regenerate the contract: `cd backend && uv run python -m scripts.export_openapi`,
  then `cd frontend && npm run gen:api`. `scripts/check_all.sh frontend` passes.

---

### Task 2: Recovery timeline reducer (pure, frontend)

**Files:**
- Create: `frontend/src/lib/incidents.ts`, `frontend/tests/incidents.test.ts`
- Modify: `frontend/src/config/constants.ts`

**Interfaces:**
- Consumes: `ServiceHealth`, `JobsHealth` types from `api/types.ts` (add friendly names there).
- Produces:
  - `SERVICE_STATE = { UP, DOWN, UNKNOWN }`, `INCIDENT_STEP = { BACKEND_DOWN, BACKEND_RESTARTED, BACKEND_BACK, JOBS_RECOVERED, AI_DOWN, AI_BACK, QUEUE_FULL, QUEUE_DRAINED, ALL_HEALTHY }` and `STATUS_POLL_MS` (with a one-line why) in `constants.ts`.
  - `type Observation = { at: Date; backend: ServiceHealth | null; ai: boolean | null; jobs: JobsHealth | null }` (`null` means the probe failed or was not possible).
  - `type IncidentStep = { kind: IncidentStepKind; at: Date; count?: number }`;
    `type Incident = { id: number; steps: IncidentStep[]; closedAt: Date | null }`;
    `type StatusTimeline = { lastBootId: string | null; open: Incident | null; closed: Incident[] }`.
  - `observe(timeline: StatusTimeline, obs: Observation): StatusTimeline` (pure).
  - `serviceStates(obs: Observation): { backend: ServiceState; ai: ServiceState; jobs: ServiceState }`.

- [ ] **Step 1: Write the failing tests** (`incidents.test.ts`), one per rule:
  - backend `null` after a known boot opens an incident with `BACKEND_DOWN`; backend back with a
    new `boot_id` appends `BACKEND_RESTARTED`, then `JOBS_RECOVERED` with `count` from
    `recovered_on_startup` when it is above zero, then `ALL_HEALTHY` and the incident closes.
  - backend back with the same `boot_id` appends `BACKEND_BACK`, not `BACKEND_RESTARTED`.
  - Review Focus 1: no `null` observation, but `boot_id` changes between two polls: one incident
    with `BACKEND_RESTARTED` (+ `JOBS_RECOVERED` when above zero) that closes at once.
  - Review Focus 2: first observation ever has backend `null`: incident opens with `BACKEND_DOWN`,
    no restart step is invented; `lastBootId` stays `null`.
  - Review Focus 3: backend `null` gives `ai` and `jobs` `UNKNOWN` in `serviceStates`, and no
    `AI_DOWN` step is added.
  - `ai === false` with backend up: `AI_DOWN`, then `AI_BACK` and `ALL_HEALTHY` when it returns.
  - `jobs.queued >= jobs.queue_max`: `QUEUE_FULL`, then `QUEUE_DRAINED` when below.
  - Repeated identical observations add no duplicate steps; `closed` keeps at most
    `INCIDENTS_KEPT` (constant) incidents, newest first.
- [ ] **Step 2:** `cd frontend && npx vitest run tests/incidents.test.ts`: FAIL (module missing).
- [ ] **Step 3:** Implement `observe` and `serviceStates` in `lib/incidents.ts`. Developer note on
  why the boot identifier, not the outage, proves a restart.
- [ ] **Step 4:** Same command PASS.

---

### Task 3: Status page, tiles, timeline and side-column dot

**Files:**
- Create: `frontend/src/hooks/useSystemStatus.ts`, `frontend/src/pages/StatusPage.tsx`,
  `frontend/src/components/status/StatusTile.tsx`, `frontend/src/components/status/RecoveryTimeline.tsx`,
  `frontend/src/components/status/StatusDot.tsx`, `frontend/src/app/status.css`,
  `frontend/tests/status-page.test.tsx`
- Modify: `frontend/src/app/routes.tsx`, `frontend/src/config/constants.ts` (`ROUTE_PATTERNS.status`, `ROUTES.status`),
  `frontend/src/api/keys.ts` (`queryKeys.health.*`), `frontend/src/components/CourseSidebar.tsx`,
  `frontend/src/i18n/locales/he.ts` (`status.*`)

**Interfaces:**
- Consumes: Task 2's `observe`, `serviceStates`, `StatusTimeline`; Task 1's types.
- Produces: `useSystemStatus(): { states: ReturnType<typeof serviceStates>; jobs: JobsHealth | null; timeline: StatusTimeline }`.
  It polls `/health`, `/health/ai`, `/health/jobs` with `refetchInterval: STATUS_POLL_MS`,
  `retry: false`, keeps the timeline in a `useReducer` fed by `observe`, and is the only place
  that calls the API. `/health/ai` is only counted when `/health` succeeded.

- [ ] **Step 1: Write the failing component tests** (MSW, through `tests/render.tsx`):
  - all three endpoints `200`: three tiles read the "up" label, the timeline shows its empty text.
  - `/health` answers `502`: Backend tile "down", AI and queue tiles "unknown".
  - `/health/ai` answers `503`: AI tile "down", backend "up".
  - `/health/jobs` with `queued == queue_max`: queue tile shows the full label and the numbers
    (workers alive, queued, running, oldest wait).
  - `StatusDot` links to `ROUTES.status` and carries an accessible name for its state.
- [ ] **Step 2:** `npx vitest run tests/status-page.test.tsx`: FAIL.
- [ ] **Step 3:** Implement. Route `/status` sits beside the course routes under `Layout`, outside
  `CourseLayout`. The dot sits next to the app name at the top of `CourseSidebar` (the app has no
  header; the side column's top is its equivalent). Timestamps use `lib/dates.ts` (Israel time)
  with `dir="ltr"`. Colors and spacing from `tokens.css`; no inline styles.
- [ ] **Step 4:** Same command PASS, then `scripts/check_all.sh frontend`.

---

### Task 4: Visible states in a real browser

**Files:**
- Modify: `frontend/e2e/ui-states.spec.ts` (split into `frontend/e2e/status-states.spec.ts` if it would pass 400 lines)

- [ ] **Step 1: Write the tests** (Playwright `page.route` on `**/api/health*`):
  - status page with all green, then `/api/health` fulfilled with `502`: Backend tile turns down
    and the timeline shows the "unreachable" step; route restored with a new `boot_id`: the
    "restarted" step appears and the tile is up again.
  - the backend-down friendly sentence: a course page with every `/api/**` request answering
    `502` shows `errors.unreachable`'s text and a retry button (add only if no e2e test covers it).
  - the AI-down sentence: `/api/health/ai` and an AI request answering `503` show the
    `service_unavailable` text (add only if not covered).
- [ ] **Step 2:** `scripts/check_all.sh e2e`: PASS.

---

### Task 5: Drill runner

**Files:**
- Create: `scripts/drills/__init__.py`, `scripts/drills/__main__.py`, `scripts/drills/compose.py`,
  `scripts/drills/probe.py`, `scripts/drills/catalog.py`, `scripts/drills/report.py`
- Create: `scripts/tests/test_drills_report.py`, `scripts/tests/test_drills_runner.py`

**Interfaces:**
- `compose.py`: `class Compose` wrapping `docker compose -p kitzur-drills` with methods
  `up(env: Mapping[str, str]) -> None`, `stop(service) -> None`, `start(service) -> None`,
  `crash(service) -> None` (the method Task 0 chose), `down() -> None`, `restart_count(service) -> int`.
  Service names and the project name are module constants.
- `probe.py`: `get(path: str, base: str) -> Probe` and `post_json(...) -> Probe` where
  `Probe = (status: int | None, seconds: float, body: JsonObject | None)`; `wait_for(predicate, timeout_s) -> bool`.
- `catalog.py`: `@dataclass Drill(name: DrillName, prediction: str, run: Callable[[Ctx], Outcome])`
  and `DRILLS: tuple[Drill, ...]` in this order: `ai-down`, `backend-down`, `backend-crash`,
  `queue-full`, `slow-ai`, `backup-restore`. `DrillName` is a `StrEnum`. `Outcome = (passed: bool, observed: str, seconds: float)`.
  `/health/jobs` assertions (spec drill 7) live inside `backend-crash`, `queue-full` and `slow-ai`.
- `report.py`: `row(drill, outcome, color: bool) -> str` and `summary(results) -> str`
  (`"Drills: 6 passed, 0 failed"`). Color only when stdout is a TTY.
- `__main__.py`: `python3 -m scripts.drills [--only NAME] [--hold SECONDS] [--keep]`.
  `--hold` keeps each fault in place for N seconds before restoring (demo mode for the video);
  `--keep` leaves the stack up at the end so the status page stays open. Exit code `1` on any failure.

Drill expectations (values from the spec):
- `ai-down`: stop `ai-service`; `POST /jobs/general-answer` or `/health/ai` gives `503` in under
  `AI_DOWN_MAX_SECONDS` (constant, a few seconds; the course's bar is "not 30 or more"); `/courses` still `200`; start it; `/health/ai` back to `200`.
- `backend-down`: stop `backend`; `:18501/` is `200` and `:18501/api/health` is `502`; start it.
- `backend-crash`: run the backend with a raised `OFFLINE_STREAM_DELAY_MS` on the AI service
  (within `OFFLINE_STREAM_DELAY_MAX_MS`) so a general-answer job is still running; `crash(backend)`;
  `restart_count` grows without any `start`; new `boot_id`; `recovered_on_startup >= 1`; the job
  reaches `done`.
- `queue-full`: `up` with `JOB_QUEUE_MAX=2`, `JOB_WORKERS=1` and slow AI; post jobs until `429`;
  the body's message is the shared queue-full message; `/health/jobs.queued == queue_max`; the
  queue drains back to `0` before the next drill.
- `slow-ai`: with slow AI, a job's event stream (`GET /jobs/{id}`) keeps adding progress events and
  the job finishes within `SLOW_AI_MAX_SECONDS`.
- `backup-restore`: create a course, `scripts/backup_db.sh backup`, `docker compose down -v` then
  `up`, `restore` the file, the course exists again.

- [ ] **Step 1: Write the failing tests** with a `FakeCompose` and fake probes (no Docker, no network):
  - `report.row` shows name, prediction, observed, seconds and PASS/FAIL; no ANSI codes when
    `color=False`; `summary` counts both.
  - Review Focus 4: a drill whose `run` raises still calls the restore step and `down()` (unless
    `--keep`), and the runner exits `1`.
  - `--only backend-crash` runs exactly that drill; an unknown name exits `2` with the list of names.
  - `--hold 3` calls the sleep seam with `3` between break and restore.
- [ ] **Step 2:** `cd backend && uv run pytest ../scripts/tests/test_drills_*.py -q`: FAIL.
- [ ] **Step 3:** Implement. Sleep and clock are injectable seams for the tests.
- [ ] **Step 4:** Same command PASS; `scripts/check_all.sh repo` PASS.

---

### Task 6: Backup and restore script

**Files:**
- Create: `scripts/backup_db.sh`
- Modify: `.gitignore` (`backups/`)

**Interfaces:**
- `scripts/backup_db.sh backup` writes `backups/app-YYYYmmdd-HHMMSS.db` and prints its path.
- `scripts/backup_db.sh restore FILE` asks `Type yes to overwrite the current database:`, then
  stops the backend, replaces `/app/data/app.db` in the volume and removes stale `-wal` and `-shm`
  files, starts the backend and waits for `/health`.
- Honors `COMPOSE_PROJECT_NAME` (so the drill uses the same script) and `ASSUME_YES=1` (drill only).

- [ ] **Step 1:** Implement. `backup` runs Python's `sqlite3` online backup inside the running
  backend container (`docker compose exec -T backend python -c ...`) to a temp file in
  `/app/data`, copies it out with `docker compose cp`, and deletes the temp file.
- [ ] **Step 2: Check by hand** on the drill stack: backup prints a path; `restore` of a missing
  file prints `No such backup: <path>` and exits `1` before stopping anything (Review Focus 5);
  `scripts/drills --only backup-restore` PASS.

---

### Task 7: `check_all.sh drills` section

**Files:**
- Modify: `scripts/check_all.sh` (owner permission prompt)

- [ ] **Step 1:** Add `drills() { step . "failure drills (docker)" python3 -m scripts.drills; }`,
  the `drills)` case, and a header comment line: `scripts/check_all.sh drills   failure drills on
  a throwaway Compose stack (not part of "all")`.
- [ ] **Step 2:** `scripts/check_all.sh drills` ends with `All drills checks passed.`

---

### Task 8: Runbook and project records

**Files:**
- Modify: `README.md`, `docs/decisions.md`, `docs/plan.md`, `docs/lessons.md` (only if a new rule)

- [ ] **Step 1:** README **Failure drills** section: the drill table (what to break, what the user
  sees, how it heals), the commands (`scripts/check_all.sh drills`,
  `python3 -m scripts.drills --only backend-crash --hold 10 --keep` with `/status` open on
  `http://localhost:18501/status`), and a dated copy of the runner's table from a real run.
- [ ] **Step 2:** README **Troubleshooting** section: symptom, cause, fix, only for problems hit
  during this stage (for example the nginx restart finding from Task 0).
- [ ] **Step 3:** README Run section: backup and restore commands for the real volume.
- [ ] **Step 4:** Append decisions: observe-only status page and no chaos endpoints, drills outside
  CI, the backup script, the `/health` fields. Update `docs/plan.md` if what is left changed.
- [ ] **Step 5:** `scripts/check_all.sh repo` PASS (doc refs name real code).

---

### Task 9: Finish

- [ ] **Step 1:** `scripts/check_all.sh` and `scripts/check_all.sh e2e` PASS; quote the last lines.
- [ ] **Step 2:** `scripts/check_all.sh drills` PASS on a clean stack.
- [ ] **Step 3:** Look at `/status` in a real browser at desktop and phone width while running
  `--only backend-crash --hold 10 --keep`: red, timeline fills, green.
- [ ] **Step 4:** `/finish-stage 3.13` (records progress, commits, pushes, opens the PR).
