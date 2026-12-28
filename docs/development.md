# Development

How to run Kitzur Hub without Docker, configure it, test it and check it by hand.
The quick start with Docker Compose is in the [README](../README.md#quick-start).

## Requirements

Docker Desktop. For local development also [uv](https://docs.astral.sh/uv/) (installs Python 3.14 itself) and Node.js 22.

## Run locally (three terminals)

```bash
cd ai-service && uv sync && uv run fastapi dev --port 8001   # AI service (AI_MODEL=test by default)
cd backend && uv sync && uv run fastapi dev    # API on http://localhost:8000, docs at /docs
cd frontend && npm ci && npm run dev           # app on http://localhost:5173 (proxies /api to :8000)
```

The database is created at `backend/data/app.db` and seeded on first start with two courses. **EASS**: its first two real lectures (anonymized), 15 practice questions (12 on the lectures and 3 course-level showcase questions that use every stimulus kind and answer type) and its four deadlines. **אלגוריתמים 1** (`backend/app/seed_data/algorithms1/`): 12 real lectures (anonymized and edited), one synthetic past exam (2026, semester B, moed A), its confirmed exam template and one finished mock exam with its result. The exam text is written for the demo. No lecture is analyzed yet: with `AI_MODEL=test` an Analyze click replays the ready answers in `ai-service/app/recordings/`. Without Docker they arrive at once; start the AI service with `OFFLINE_STREAM_DELAY_MS=36` to see the loader at a live pace. The seed runs only on a database the app has just created, so deleted demo courses stay deleted.

A database from before the full semester keeps the old demo with three short Algorithms lectures, and those lectures have no ready answers offline. To get the new demo, start from an empty database. **This deletes everything in the app, including courses, uploads and answers you added, and cannot be undone:** `docker compose down -v` with Docker (then `docker compose up --build --wait`), or stop the backend and delete the `backend/data/` folder without it.

After cloning, enable the commit message guard once: `git config core.hooksPath scripts/hooks`.

## Backend container alone

```bash
docker build -f backend/Dockerfile -t kitzur-hub-backend .   # from the repo root
docker run -d --name backend -p 127.0.0.1:8000:8000 -v backend-data:/app/data kitzur-hub-backend
```

## Docker Compose notes

- **Data** lives in the `backend-data` volume. `docker compose down` keeps it; `docker compose down -v` deletes it, and the seed runs again on the next start.
- **Ports** can be changed with `FRONTEND_PORT` and `BACKEND_PORT`, in `.env` or in front of the command: `BACKEND_PORT=18000 FRONTEND_PORT=18501 docker compose up --build --wait`.
- **How the browser reaches the API:** nginx in the frontend container serves the app and forwards `/api/*` to the backend, so the browser only ever talks to one origin (no CORS). It looks the backend's address up again every 2 seconds, so a recreated backend is found without restarting the frontend.
- **Security headers:** nginx also sends a Content-Security-Policy that allows scripts only from the app itself. The Vite dev server does not, so check a new external script, image, font or request in Docker.
- **Backups:** see [runbook.md](runbook.md#backup-and-restore).

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./data/app.db` (Docker: `sqlite:////app/data/app.db`) | SQLAlchemy URL of the database |
| `BACKEND_PORT` | `8000` | Host port of the API in Compose |
| `FRONTEND_PORT` | `8501` | Host port of the app in Compose |
| `BACKEND_URL` | `http://localhost:8000` | Where the Vite dev server proxies `/api` (local development only) |
| `AI_SERVICE_URL` | `http://localhost:8001` (Compose: `http://ai-service:8001`) | Where the backend reaches the AI service |
| `AI_MODEL` | `test` | Model of the AI service. `test` = offline demo answers (no key, no network); a real run uses e.g. `openrouter:meta/muse-ember-1.1` |
| `EXAM_AI_MODEL` | empty | Optional separate model for writing and solving mock exams; empty reuses `AI_MODEL`, and `AI_MODEL=test` ignores it |
| `OPENROUTER_API_KEY` | empty | Only for a real OpenRouter model; keep it in the git-ignored `.env` |
| `EMBEDDING_MODEL` | `baai/bge-m3` | OpenRouter embedding model for search; not called offline |
| `RERANK_ENABLED` | `true` | Reorder search results with the reranker when a real model is set |
| `RERANK_MODEL` | `typesafe/jev-1.14` | OpenRouter reranker model |
| `OFFLINE_STREAM_DELAY_MS` | `0` (Compose: `36`) | Delay per chunk (0 to 5000 ms) of the offline answers; `36` shows the analysis loader for about 12 seconds |
| `JOB_WORKERS` | `2` | Number of background job worker threads in the backend |
| `JOB_QUEUE_MAX` | `20` | Maximum queued jobs before `POST` returns `429` |
| `JOB_LEASE_SECONDS` | `90` | Seconds before an idle running job's lease expires |
| `JOB_MAX_ATTEMPTS` | `3` | Maximum attempts for retry-safe jobs before failing with `max_attempts` |
| `JOB_POLL_SECONDS` | `1.0` | Worker idle poll interval in seconds |
| `JOB_RECOVER_ON_STARTUP` | `true` | Immediately recover prior-boot running jobs on backend startup |
| `JOB_RATE_LIMIT_WINDOW_SECONDS` | `3600` | Sliding window duration in seconds for global AI throttling |
| `JOB_AI_CALLS_PER_WINDOW` | `60` | Maximum AI jobs allowed across all routes per window (`429` `resource_exhausted`) |
| `JOB_SUMMARIES_PER_WINDOW` | `20` | Maximum lecture summary jobs allowed per window (`429` `resource_exhausted`) |
| `ALLOW_AI_MODE_SWITCH` | `true` | Allow runtime AI mode toggling via `PUT /ai/mode` (`false` returns `403` on public deployments) |

The hosted setup also needs `SITE_HOST` and `PROXY_SECRET`: see [deploy/azure/README.md](../deploy/azure/README.md). All settings are listed in [`.env.example`](../.env.example). With the default `AI_MODEL=test` no secret is needed. The AI service has no published port: only the backend calls it.

## Tests

All CI checks in one command (quiet on pass; `VERBOSE=1` for full output):

```bash
scripts/check_all.sh            # backend, ai-service, contracts, frontend, repo checks and offline evals
scripts/check_all.sh e2e        # Playwright end-to-end run
scripts/check_all.sh drills     # failure drills on a throwaway stack (see runbook.md)
scripts/worktree_setup.sh       # fast worktree bootstrap (hooks, cloned node_modules, offline uv sync)
scripts/sync_api.sh             # export openapi.json, regenerate frontend API types/constants, stage all 3
scripts/visual_check.sh         # offline desktop/phone screenshots + overflow/console JSON report (--analyze, --capture, --clip)
scripts/impact.sh <name>        # every file that mentions a contract field or limit, grouped by area
```

## Backend
```bash
cd backend
uv run pytest                                 # each test uses its own temporary database
uv run ruff check . && uv run ruff format --check .
python3 ../scripts/check_no_em_dash.py        # repo style rule
```

## AI service
```bash
cd ai-service
uv run pytest                                 # fake models only; a real model request raises
uv run ruff check . && uv run ruff format --check .
```

## Frontend
```bash
cd frontend
npm ci
npm test                    # component tests: Vitest + Testing Library, backend mocked with MSW
npm run lint && npm run typecheck
```

## End to end (real browser, real backend)
```bash
cd frontend
npx playwright install chromium   # once
npm run e2e                       # starts a fresh backend (own SQLite file) and the dev server
```
`npm run e2e` replays the operational principle: create a course, drop `samples/lecture-03.transcript.md`, reload, open it and search it. It also adds, completes and deletes a task, and answers a graded practice question. To test a running stack instead (for example Docker Compose), set `E2E_BASE_URL=http://localhost:8501`.

## Continuous integration
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on every pull request and on pushes to `main`. Each job runs one section of `scripts/check_all.sh`, the same script used locally:
**backend**, **ai-service** and **contracts** (pytest, Ruff), **frontend** (Biome, typecheck, Vitest, build), **repo** (style and standards checks, offline evals), **e2e** (Playwright) and **docker** (Compose config and image builds).
It also fails when `frontend/openapi.json` or `src/api/schema.d.ts` is out of date with the backend code. CI uses no secrets and no real model (`AI_MODEL` stays `test`).


Every guard in the code was removed once to prove a test catches it: see [guards.md](guards.md).

## Manual checks

API (from the repo root, stack running):
```bash
curl -s -F file=@samples/lecture-03.transcript.md localhost:8000/courses/1/lectures/import   # 201
curl -s -o /dev/null -w "%{http_code}\n" -F file=@samples/lecture-03.transcript.md localhost:8000/courses/1/lectures/import  # 409
curl -s -o /dev/null -w "%{http_code}\n" localhost:8000/courses/999                          # 404
curl -s -o /dev/null -w "%{http_code}\n" --json '{"name": ""}' localhost:8000/courses       # 422
```

Browser (http://localhost:8501), with what the user sees:

| Check | Expected |
| --- | --- |
| Create a course with an empty name | "שדה חובה." under each required field, no request sent |
| Lectures page "הוספת הרצאה": drop `samples/lecture-03.transcript.md`, reload | The lecture is still listed on the lectures page |
| Drop the same file again | "הפריט כבר קיים." with a link to the existing lecture |
| Lectures page "הוספת הרצאה": drop `samples/eass-syllabus.md` | "לא הצלחנו לקרוא את התוכן. בדקו שזה הקובץ הנכון ובפורמט הנכון." (it is not a transcript) |
| `docker compose stop backend`, then reload | "אין חיבור לשרת. בדקו את החיבור לאינטרנט ונסו שוב." with a "נסו שוב" button, no stack trace |
| `docker compose start backend`, then press retry | The page loads again with all data |
| Practice, "תרגול שאלות קיימות", answer type "בחירה", "התחלת תרגול": answer a question | The correct option gets a bright outline and "נכון" for screen readers, a wrong pick turns red, the explanation appears |
| Practice, "תרגול שאלות קיימות", answer type "הכל", "התחלת תרגול": reach a showcase question (graph, table, formula, string) | The graph is drawn with its weights, the table and the KaTeX formula render, no model solution is visible before "בדיקה" |
| Type an edge list with extra text, such as `(A,B) X-Y`, and press "בדיקה" | "לא הצלחנו לקרוא את הצלעות..." under that part only; typing again clears it |
| Press "בדיקה" on a question with a rubric part, tick items, press "שמירת הסימון" | The model solution and rubric appear only after "בדיקה"; the score updates after saving and the ticks lock |
| Open `/courses/1/practice?lectureId=1`, then press "סיום עכשיו" and reload | A session on that lecture starts; after the reload the practice page shows, not another session |

## Repository layout

```text
contracts/      shared Pydantic contracts, limits, enums and speaker labels used by backend and ai-service
backend/        FastAPI app (app/), tests/, scripts/ (anonymizer, OpenAPI export), Dockerfile, uv.lock
frontend/       React app (src/), tests/ (Vitest), e2e/ (Playwright), Dockerfile, nginx.conf
ai-service/     Pydantic AI agents behind a streaming NDJSON contract (app/), tests/, Dockerfile
evals/          offline-replay and live AI evaluation suites, datasets, recordings and tests
compose.yaml    backend + frontend + ai-service with health checks and the data volume
samples/        transcripts and a syllabus for upload demos
scripts/        progress.py (stage tracker), check_all.sh, worktree_setup.sh, sync_api.sh, visual_check.sh, visual_check.mjs, impact.sh, run_evals.sh, style/standards checks, hooks/
orca.yaml       Orca worktree setup hook running scripts/worktree_setup.sh
docs/           plan.md (what is left), decisions.md (decision log), progress.json (stage status), progress.html (its dashboard)
.claude/        Claude Code settings and commands (/stage, /finish-stage, /review)
deploy/azure/   hosting on an Azure VM behind Cloudflare Pages (Caddy, setup and backup scripts)
AGENTS.md       rules and workflow for AI coding agents working in this repo
```
