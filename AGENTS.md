# AGENTS.md

Instructions for any AI agent (Claude, Codex, Cursor, Copilot) working in this repo.

## Project
Kitzur Hub: an EASS (HIT) course product, grown over three assignments.

| Service | Stack | Since |
|---|---|---|
| `backend/` | FastAPI, SQLModel, SQLite, pypdf | EX1 |
| `frontend/` | React 19, TypeScript, Mantine (RTL), TanStack Query, i18next, served by nginx | EX2 |
| `ai-service/` | Pydantic AI on OpenRouter | EX3 |

## Project memory (read in this order, only as needed)
| File | Holds | Update when |
|---|---|---|
| `AGENTS.md` (this file) | Hard rules, how to work, lessons learned | A rule or lesson changes |
| `python3 scripts/progress.py` | What is done and what is next (from `docs/progress.json`) | Starting or finishing a stage |
| `docs/plan.md` | Current status, next stages with "done when", backlog, open questions | Scope or stages change |
| `docs/decisions.md` | Append-only decision log | A decision is made |
| `README.md` | How to run and test, API, evidence for graders | Behavior or commands change |

Read the plan row of your stage, not whole files or the whole repo. `docs/guide.html` is the
owner's local course guide (gitignored); it mirrors the tracker but is not needed by agents.

## Hard rules
1. Clean, minimal code. No filler comments, no speculative abstractions, no unused exports or props.
2. No em dashes anywhere (code, comments, docs, commit messages). Use a colon, comma or hyphen.
3. Every function, method, component and module has a short docstring (Google style in Python,
   JSDoc in TypeScript). Ruff rule set `D` enforces it in Python.
4. Complex logic gets a short developer note explaining WHY, not what.
5. Anything not already in `docs/decisions.md` or `docs/plan.md` must be asked to the owner (Gitam) before implementing.
6. Tests never call a paid API or the network.
7. Never commit secrets, real course PDFs or `.db` files. A real transcript is committed only after
   `backend/scripts/anonymize_transcript.py` (speaker roles, names in text, contact details).
   Raw files and the names list stay in `private/` (gitignored).
8. Never claim a check you did not run. If something could not be verified (for example a Docker
   build without registry access), say so in the stage summary.
9. No AI attribution anywhere in Git: no co-author lines, session links or "generated with" footers in
   commits or PRs. The `commit-msg` hook rejects them (enable once per clone:
   `git config core.hooksPath scripts/hooks`).
10. Standards belong to the owner. An agent never relaxes, narrows or reinterprets a rule in this
    file, a lint config, a Biome plugin, a check script or the suppression budget, and never declares
    an exception on its own ("local unions may stay literals", "tests are exempt", "this cast is
    fine"). When a rule looks wrong or costly, stop and ask the owner: the rule, the code it blocks,
    the options. Until he answers, the code follows the rule. Edits to gate files, to these Hard rules
    or the Code standards, and every new suppression go through the owner's permission prompt (the
    PreToolUse hook in `.claude/hooks/guard_tool_use.py` asks).
11. "Done" means `scripts/check_all.sh` passed, run exactly as written (plus `scripts/check_all.sh e2e`
    when `frontend/` changed). A different command (`tsc -p`, one test file, `uvx ...`) is not a
    check. The stage summary quotes the script's last line.

## Code standards (all services, no exceptions)
Set by the owner after the 2026-12-13 review (`docs/reviews/2026-12-13-code-review.md`).
Code that breaks one of these is not done, even when tests pass.

1. **No magic strings.** A string that names a state, kind, event, reason, code, route, query
   param, header, model name, prompt or message is a named constant or an enum member, defined
   once. Python: `StrEnum` or a module constant. TypeScript: the generated schema type, or a
   constant in `config/constants.ts`. Comparing against a bare literal (`== "done"`,
   `status === "queued"`) is a bug.
2. **No magic numbers.** Limits, timeouts, sizes, retries, ratios and thresholds are named
   constants with a one-line why. Only `0`, `1`, `-1` may appear bare. CSS uses tokens from
   `tokens.css` or the Mantine theme, not raw `px`.
3. **One source of truth per contract.** A value or schema shared by two services or by backend
   and frontend is defined once and generated or imported on the other side. A hand copy with a
   "mirrors X" comment is only allowed with a test that fails on drift.
4. **Typed data, not dicts.** JSON columns, job input and result, event data and HTTP payloads are
   Pydantic models (Python) or generated types (TypeScript). No `dict[str, Any]` across a module
   boundary, no `as` casts to silence the compiler (write a type guard).
5. **Store values, not display text.** Enums and database values are stable English identifiers;
   every label lives in `i18n/locales/he.ts`.
6. **Small files, one job each.** Source files at most 300 lines, React component files at most
   200, test files at most 400. One exported React component per file. When a file mixes concerns
   (settings, prompts, models, logic), split it before adding to it.
7. **Prompts and canned texts live in a prompts module**, never inline in agent or endpoint code.
8. **No `assert` in application code.** Raise a typed exception or make the type non-optional.
9. **No copy-paste.** Logic repeated in two places becomes one function, dependency or exception
   handler (for example the AI health check and the `QueueFull` to 429 mapping).
10. **Consistent HTTP layer.** `fastapi.status` constants, never raw status integers; error messages
    come from one errors module.
11. **Settings in one place.** Each service reads its environment through one settings class, not
    `os.getenv` scattered across modules.
12. **No inline styles** in React (`style={{...}}`): use a CSS class or Mantine props.

## Backend rules (`backend/`)
1. One resource, one pattern: `Base` → table / `Create` / `Update` (PATCH, `NOT_NULL` for required
   columns) / `Public` (always has `id`). Request schemas use `extra="forbid"` and a limit on every field.
2. Only the backend touches the database. Rules the client could bypass (grading, deduplication,
   course membership) are enforced on the server.
3. Slow synchronous work (PDF parsing) runs in the thread pool, never directly in an async endpoint.
4. After any API change: `uv run python -m scripts.export_openapi`, then `npm run gen:api` in `frontend/`.

## Frontend rules (`frontend/`)
1. TypeScript strict, no `any`. JSDoc on every function and component.
2. Layers, each with one job:
   - `config/constants.ts`: every magic value and route path. Values that mirror the backend say so.
   - `api/`: the only code that does HTTP (`client.ts`), the error model (`errors.ts`), query keys
     (`keys.ts`), friendly type names (`types.ts`). `schema.d.ts` is generated: never edit it.
   - `hooks/`: all data access and shared logic. Components never call `api` directly.
   - `components/` (and `components/practice/`): reusable UI with no data fetching.
   - `pages/`: one route each, composed from hooks and components.
   - `lib/`: pure helpers (`dates.ts` Israel time, `format.ts`, `text.ts` direction).
   - `app/`: providers, theme, router, query client policy. `i18n/`: setup and locale files.
3. Every data view renders through `<QueryState>` (loading, error with retry, empty with a next step, content).
4. Errors become text only through `useErrorMessage`. Writes never retry automatically, and every
   write refetches its lists when it settles (success or failure).
5. No hard-coded UI text: every string is a key in `i18n/locales/he.ts`. Keys are type-checked.
6. RTL: CSS logical properties only. Displayed user text gets `dir={dirOf(text)}` (`lib/text.ts`),
   not `dir="auto"`, because mixed Hebrew/English strings that start with English render backwards.
   Inputs keep `dir="auto"`.
7. User text is rendered as text. `dangerouslySetInnerHTML` is a lint error.
8. Do not name a variable `describe`: Biome's Playwright rules flag it as a test block.

## Tests
- Backend: pytest, one temporary SQLite file per test.
- Frontend: Vitest + Testing Library, backend mocked with MSW (`tests/msw/server.ts`). Render through
  `tests/render.tsx`, which uses Mantine's test environment (no transitions or portals).
- End to end: Playwright (`frontend/e2e`) against a fresh real backend.
- Every new guard gets a "break it on purpose" check: remove it once and confirm a test fails.
  The README table lists the current ones.

## Git and PRs
- One stage = one branch = one PR, small enough to review in one sitting.
- Branch names: `ex<N>/<stage>-<topic>`, for example `ex3/3.2-summary-agent`.
- When stages are stacked (each branch built on the previous one), merge PRs oldest first with a
  merge commit (`gh pr merge <branch> --merge --delete-branch`), so the next PR keeps a clean diff.
- Parallel sessions: one `git worktree` per stage, and claim the stage in the tracker first.
- Commit and push are done by the owner unless he asks otherwise. Standing request (2026-12-06):
  `/finish-stage` commits, pushes the stage branch and opens its PR.

## Claude Code commands
`/stage <id>` claims and starts a stage, `/finish-stage <id>` verifies, records and summarizes it,
`/review` reviews the branch diff against these rules. Other agents: follow the same steps by hand.

## Commands
Whole stack: `docker compose up --build --wait`, then http://localhost:8501 (API on :8000).

Every check CI runs (from the root): `scripts/check_all.sh` (about 25 s), one section with
`scripts/check_all.sh backend|ai-service|contracts|frontend|repo|e2e`, or `scripts/check_all.sh fast`
(lint, types and repo checks only, about 5 s: the Stop hook and the pre-commit hook run it).
The repo section runs the em dash, file length, Python standards, suppression budget and docs
reference checks, plus Ruff and pytest on `scripts/` and `.claude/hooks/`.

Frontend (from `frontend/`): `npm ci`, `npm run dev` (http://localhost:5173, proxies `/api` to :8000),
`npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run e2e`
(first time: `npx playwright install chromium`).

Backend (from `backend/`):
```bash
uv sync                      # install
uv run fastapi dev           # run on :8000
uv run pytest                # tests
uv run ruff check . && uv run ruff format --check .
```

AI service (from `ai-service/`):
```bash
uv sync                      # install
uv run fastapi dev --port 8001
uv run pytest                # offline tests only
uv run ruff check . && uv run ruff format --check .
```
Running inside a Linux VM against a macOS checkout? Keep the venv out of the repo
(`export UV_PROJECT_ENVIRONMENT=$HOME/.venvs/kitzur-hub-backend`) and keep `node_modules` in a
separate copy: macOS and Linux need different native binaries.

## Before finishing any stage
1. `scripts/check_all.sh` passes (the same commands CI runs). If `frontend/` changed, also
   `scripts/check_all.sh e2e`, and a visible state change adds a test in `e2e/ui-states.spec.ts`.
2. UI changes were looked at in a real browser (desktop and phone width), not only in tests.
3. The stage summary says what was done, how, what to understand, and what was not verified.
4. `python3 scripts/progress.py <id> done --note "..."`; new decisions appended to `docs/decisions.md`;
   `docs/plan.md` updated if what is left changed.

## Lessons learned (keep adding)
Each one cost time once. Turn new ones into a rule here.

| What happened | Rule |
|---|---|
| Real PDFs had mirrored brackets; Kitzur wrote English dates the importer could not read | Test parsers on real files (kept in `private/`) before calling them done |
| A first bracket-fix rule broke the real syllabus | Check a heuristic on every real sample, not only the one that motivated it |
| Screenshots showed a truncated badge, backwards titles and a misleading 422 message that all tests missed | Look at every UI stage in a browser before marking it done |
| Behind nginx a stopped backend returns a 502 page, not a network error | Test failure paths through the production path (the proxy), not only the dev server |
| A README manual check claimed a message the app did not show | Run every documented check before writing it down |
| New major versions (TypeScript 7, MSW 3, Mantine 9) changed APIs | Read the installed `.d.ts` before using an API; pin tools that need an older compiler (TypeScript 5.9 for openapi-typescript) |
| jsdom: Mantine modals animate, `scrollIntoView` is missing, uploaded files lose their names | Use `tests/render.tsx` (Mantine test env), the setup polyfills, and let mocks tell files apart by content |
| The owner's computer went to sleep mid-stage | Commit at the end of every stage and keep work reproducible from a clean clone |
| Commits carried an AI co-author line against the owner's rule | The `commit-msg` hook blocks it; tool defaults are never trusted for this |
| Uncommitted work from another task (merged separately) rode along when switching stage branches | One worktree per task; before staging, check `git status` holds only this stage's files |
| Stacked stage branches missed a PR merged into `main`, and a scripted commit sealed a merge with conflict markers | Merge `main` into the oldest unmerged stage branch, then down the stack; never auto-commit while `git status` shows a conflict |
| PR #19 (3.4) merged into the 3.3c branch after 3.3c was already in `main`, so 3.4 never reached `main` | Before merging a stacked PR, check its base is still open; if not, retarget it to `main` first |
| Owner review (2026-12-13) found magic strings, 600-line modules and a contract copied by hand between services, all with green tests | Follow "Code standards" above; run `/review` against them before every PR |
| The 3.3c redesign and 3.4 both branched from `main` and both rewrote routes and the lecture page; 3.4's citation links would 404 after a naive merge | A stage that changes routes or the app frame merges before other UI stages branch; when one is already open, port it onto the new routes and click every link in a browser |
| Manual Docker verification of R1 sent two questions to the paid model because the local `.env` sets `OPENROUTER_API_KEY` | Run verification stacks with `AI_MODEL=test` unless the owner asks for the real model |
| R1's adoption of pre-Alembic databases passed on a full-schema copy but broke an EX1-era `app.db` that lacked later tables | Test a migration against the oldest real database shape, not only the newest |
| A rename with `sed 's/\bname\b/...'` silently did nothing on macOS (BSD `sed` has no `\b`) | Do word-boundary renames with `perl -pi`, then grep that the old name is gone |
| An agent called a stage done after `tsc -p .` (CI runs `tsc -b`) and ruled that local unions may stay literals | One entry point (`scripts/check_all.sh`), a Stop hook that runs it, and hard rule 10: relaxing a standard is the owner's call |
| R3 moved texts by Ruff's EM rules, which miss a text passed through a helper; review still found 11 | A gate is proven on the old code it should have caught (`scripts/check_python_standards.py` found them all) |
| `max(0.0, float("nan"))` returns `0.0` and float64 `> 3.4e38` overflows float32 to `inf` | Reject `NaN`/`Inf` on Pydantic float fields (`allow_inf_nan=False`, enforced by `scripts/check_python_standards.py`) and check `math.isfinite` after float32 narrowing |
| Calling `session.commit()` inside a read helper or holding ORM rows across network I/O causes `StaleDataError` and N+1 reloads | Snapshot plain tuples before I/O and write via Core `UPDATE` in a dedicated short-lived session |
| Stale nested TanStack Query caches (`attempts(examId)`), unmounted active editors on refetch blips, and RTL BiDi flipping timestamps slipped past unit tests | Every write invalidates all affected list keys, active forms keep rendering loaded `query.data`, and timestamps/icons get explicit `dir="ltr"` |
