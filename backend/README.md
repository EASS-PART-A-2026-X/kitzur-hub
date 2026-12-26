# Backend

FastAPI + SQLModel + SQLite. This is the only service allowed to touch the database. It handles all CRUD routes, transcript and PDF parsing, practice grading, and the background job queue that calls `ai-service`.

## Where things live

- `app/main.py`: app factory (`create_app`), lifespan startup/shutdown, `/health`, `/health/ai`, `/health/jobs`.
- `app/state.py`: the services each app owns (engine, queue settings, clock, workers) and the typed dependencies routes use to get them.
- `app/errors.py`: one exception handler each for a full queue (429), an active course question (409), a down AI service (503), an answer that does not fit its part (422 with `part_id` and a `GradingErrorCode`) and a question that points outside its course (422).
- `app/db.py`: SQLite engine setup (WAL mode, `busy_timeout=5000`, `foreign_keys=ON`, `synchronous=NORMAL`).
- `app/models/`: tables and request/response schemas, one module per resource (`Base` -> table / `Create` / `Update` / `Public`).
- `app/routers/`: HTTP endpoints (courses, lectures, tasks, materials, questions, attempts, jobs, ask, exam templates, mock exams, mock exam attempts, lecture analysis, calendar and AI mode).
- `app/mock_exams/`: deterministic solver-backed stimulus drawing, key verification, mock exam grading, and Save to Practice (see `app/mock_exams/README.md`).
- Practice (question model v2): `app/question_build.py` checks a new question against its course (lecture, shared stimuli, grounding) for the API and the seed, and copies shared stimuli into dependents before a delete. `app/grading.py` grades an attempt per part and applies `choose_k`; `app/final_answers.py` reads typed final answers (numbers, sequences, edge lists, exact strings). Attempts come in two steps: `POST /questions/{id}/attempts` grades choice and final parts and reveals every key and rubric, then `PATCH /attempts/{id}/rubric` saves the student's rubric ticks and regrades. The part shapes live in `contracts/kitzur_contracts/questions.py`.
- `app/search/`: Search v2 hybrid lecture retrieval (`segment_fts` + `lecturechunk` embeddings, bilingual expansion, RRF fusion, optional reranker; see `app/search/README.md`).
- `app/importers/` and `app/materials.py`: transcript parsers (`.md`, `.json`, `.vtt`, `.txt`, and YouTube links through `importers/youtube.py`) and material extraction (`.pdf`, `.txt`, `.md`). Slow PDF parsing runs in a thread pool so it never blocks the event loop.
- `app/ai_client.py`: talks to `ai-service` over NDJSON and maps outages/timeouts/5xx to 503 and broken output to 502.
- `app/queue/`, `app/pipelines/` (including `app/pipelines/mock_exam/README.md`), `app/worker.py`: the durable job queue (details below).
- `app/solvers/`: pure solvers that compute answer keys for computational exam parts (details below).
- `app/seed.py` and `app/seed_data/algorithms1/README.md`: startup seed (EASS and the Algorithms 1 demo course; `app/seed_exam.py` adds its finished mock exam), only on a database startup has just created.

## Ask the lecture (search + `ask_lecture` pipeline)

`POST /courses/{id}/ask` queues an `ask_lecture` job. The pipeline answers only from what the lecturer said, or says the lectures did not cover it.

- **Search (`app/search/`):** hybrid Search v2 (see `app/search/README.md`). `segment_fts` (SQLite FTS5 trigram) and `lecturechunk` (overlapping ~750-char chunks with optional `float32` embeddings) stay in sync on import, delete, and startup backfill. Queries run FTS5 + short-token scan with Hebrew/English bilingual term expansion; when live AI is enabled, dense `bge-m3` chunk similarity (lazily backfilled) fuses via RRF and an optional Jev reranker reorders and gates noise (`< 0.15`). Offline or unreachable AI degrades cleanly to lexical search.
- **Small prompts:** at most 5 segments and 4,500 characters. Segments over 900 characters are cut to a window around the match.
- **Pipeline (`app/pipelines/ask_lecture.py`):** no hits skips the grounded call and asks `/answer/general`. Otherwise the segments go to `/answer/lecture` as `S1`..`S5`.
- **Citation validator (`validate_lecture_result`):** the backend's final check. A ref that was never sent fails the job (`invalid_citation`). A citation whose quote is not in the excerpt is dropped, and the job fails (`invalid_citation`) when none is left. An unsupported answer is always saved with no citations. AI-side validation failures are bad output, so the job is not retried.

## Solvers (`app/solvers/`)

Pure functions, no database or network. Each takes a strict Pydantic input, raises `SolverInputError` (texts in `app/messages.py`) on bad or oversized input, and returns a frozen result whose `*_key()` methods build answer keys in the stage 3.5 `final` shapes (`types.py`, pinned by `tests/test_solvers_keys.py`).

- **Solvers:** `knapsack.py` (0/1 value, table, chosen set), `kmp.py` (prefix function), `mst.py` (Prim order from a start vertex, the "edge in every MST" threshold), `huffman.py` (codes with a tie rule), `traversal.py` and `dfs.py` (BFS and DFS in the caller's neighbour order, DFS times and edge classes).
- **Ties are deterministic and reported:** knapsack skips an item when taking it gives the same value; Prim takes the lightest crossing edge, then the smallest outside vertex, then the earliest joined tree vertex (as in CLRS); Huffman pops by weight, then `LEXICOGRAPHIC` (smallest symbol) or `OLDEST_FIRST`. Each of these results has `tie_broken`, true when another answer was equally valid, so stage 3.8 can drop the variant or print the rule.
- **Exact numbers:** Huffman and Prim sum in `fractions.Fraction` of the decimals given, so `0.1 + 0.2` ties with `0.3` and totals read `0.3`. Average code length is graded within `AVERAGE_BITS_TOLERANCE` (0.01). The threshold condition prints fixed point (`X < 0.0000001`).
- **Empty answers have no key:** an empty chosen set, a one-vertex tree, or a bridge's conditions return `None` instead of a key 3.5 would refuse.
- **Size limits (`limits.py`):** up to 50 knapsack items, capacity 5,000 and 50,000 table cells; 50 nodes and 200 edges per graph; patterns up to 200 characters; 50 Huffman symbols. They keep an AI-written variant from hanging a worker.

## How the job queue works

AI calls can take 1-3 minutes, so we cannot hold an HTTP request open or spawn unlimited FastAPI `BackgroundTasks` (too many requests would melt the server, and a restart would leave jobs stuck). We also did not want to add Redis or Celery for a small SQLite app.

Instead, the `job` table in SQLite **is** the queue. Three parts split the work cleanly:

1. **`app/queue/` (the only writer of job state):**
   Handles enqueueing, claiming, renewing leases, completing, retrying, sweeping stuck jobs, and queue stats. Nothing else mutates `Job.status` or lease columns.
2. **`app/pipelines/` (the recipes, listed in `catalog.py`):**
   Maps each `JobKind` to a function, whether it is safe to retry (`retry_safe`), and its timeout. Each recipe gets a `Context` with `ctx.engine` (for reading course/lecture data) and `ctx.event(...)` (to record real progress steps). When finished, it returns a `PipelineResult`, which the worker saves with `Job.DONE`.
3. **`app/worker.py` (the workers):**
   A fixed pool of daemon threads (`JOB_WORKERS=2` by default) started in the FastAPI lifespan. At most 2 jobs run at once; everything else waits in line.

### Step-by-step lifecycle

1. **Enqueue (`POST` -> `202`):**
   We ping `ai-service` first (`503` if down, no job created). Then `enqueue()` starts a SQLite `BEGIN IMMEDIATE` write transaction, checks if `queued >= JOB_QUEUE_MAX` (returns `429` with `Retry-After: 5` if full), inserts the `queued` job plus its first `queued` event, and wakes a sleeping worker.
2. **Claim:**
   A worker grabs the oldest `queued` job whose `available_at <= now` using one atomic `UPDATE ... RETURNING`. Two workers can never grab the same job. Claiming bumps `attempt`, writes the worker's name, and sets a 90s `lease_until` deadline.
3. **Progress + lease renewal:**
   Every real pipeline step (`ai_request_sent`, `chars_received`, etc.) calls `ctx.event(...)`, which checks the per-job timeout, writes a `JobEvent` row, and extends `lease_until` by another 90s. `GET /jobs/{id}/events` streams these rows over SSE and supports `Last-Event-ID` reconnects.
4. **Fencing (stopping zombie workers):**
   Before writing an event, finishing, or failing, `queue/transitions.py` runs `UPDATE job ... WHERE id=:id AND status='running' AND worker=:worker AND attempt=:attempt` first. If `rowcount == 0`, another worker already took over, so it raises `LeaseLost` and the stale worker backs off without corrupting the job.
5. **Finish (`complete`):**
   Marks the job `done` and appends the final event in one transaction.
6. **Errors and retries (`retry_or_fail`):**
   - Temporary error (like `ai_unavailable`) on a `retry_safe` pipeline with attempts left (max 3): goes back to `queued` with `available_at = now + 2**attempt` seconds (`2s`, then `4s`). The SSE stream stays open across retries and streams the next attempt.
   - Non-retryable error (bad output, timeout), unexpected crash, or out of attempts: marked `failed`. The worker logs the crash and keeps running for the next job.
7. **Hangs and restarts (`sweep_expired` + startup recovery):**
   - If a worker hangs for more than `JOB_LEASE_SECONDS`, the next sweep marks `lease_expired` and requeues it (or fails it if not `retry_safe`).
   - Each backend boot gives its workers a fresh random `boot_id` prefix. On startup, if `JOB_RECOVER_ON_STARTUP=true` (default for single-node SQLite), any `running` job from a previous boot is requeued immediately with `delay_seconds=0` instead of waiting 90s for its lease to expire.

### Why a few specific choices were made

- **WAL + `busy_timeout=5000`:** API requests, 2 workers, sweeps, and SSE readers hit SQLite at the same time. WAL lets readers run alongside a writer, and `busy_timeout` avoids instant `database is locked` errors.
- **`429` instead of `503` when full:** The frontend treats `503` as "service is down". Using `429` + `Retry-After: 5` lets the UI tell the user the queue is busy without falsely saying the server crashed.
- **`UTCDateTime` column type:** Rejects naive datetimes on write, stores clean UTC in SQLite so SQL comparisons match, and serializes `Z` in JSON so Israel-time formatting in the frontend never shifts by 2 hours.
- **Scale-out path:** If this ever outgrows one container, swap SQLite for Postgres (`SELECT ... FOR UPDATE SKIP LOCKED` and DB `NOW()`), set `JOB_RECOVER_ON_STARTUP=false`, and run `WorkerPool` in a separate worker container.

## Local commands

```bash
uv sync
uv run fastapi dev                                   # API on :8000
uv run pytest                                        # each test gets its own temp SQLite file
uv run ruff check . && uv run ruff format --check .
uv run python -m scripts.export_openapi              # run after any API change
```
