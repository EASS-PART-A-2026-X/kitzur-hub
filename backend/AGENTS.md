# Backend rules (`backend/`)

Applies when editing `backend/`. Root rules and Code standards in `../AGENTS.md` still apply.

## Architecture, schemas and database
1. One resource, one pattern: `Base` -> table / `Create` / `Update` (PATCH, `NOT_NULL` for required
   columns) / `Public` (always has `id`). Request schemas use `extra="forbid"` and a limit on every field.
2. Only the backend touches the database. Rules the client could bypass (grading, deduplication,
   course membership) are enforced on the server.
3. Slow synchronous work (PDF parsing) runs in the thread pool, never directly in an async endpoint.
4. After any API change: `uv run python -m scripts.export_openapi`, then `npm run gen:api` in `frontend/`.
5. Database sessions: never call `session.commit()` inside a read helper or hold ORM rows across
   network I/O. Snapshot plain tuples before I/O and write via Core `UPDATE` in a dedicated short-lived session.
6. Migrations: test every Alembic migration against the oldest real database shape (EX1-era tables),
   not only the newest.
7. Numeric safety: reject `NaN`/`Inf` on Pydantic float fields (`allow_inf_nan=False`, enforced by
   `scripts/check_python_standards.py`) and check `math.isfinite` after float32 narrowing.
8. Parsers: test heuristics on every real sample in `private/`, not only the one that motivated the rule.

## Tests and commands (from `backend/`)
- pytest, one temporary SQLite file per test. Run targeted tests while iterating
  (`scripts/test.sh backend/tests/test_<name>.py -- -k <case>` from the repo root).
```bash
uv sync                      # install
uv run fastapi dev           # run on :8000
uv run pytest                # full backend suite
uv run ruff check . && uv run ruff format --check .
```
In a Linux VM against a macOS checkout, keep the venv out of the repo
(`export UV_PROJECT_ENVIRONMENT=$HOME/.venvs/kitzur-hub-backend`).
