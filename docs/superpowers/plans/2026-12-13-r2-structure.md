# R2 Structure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every file within its size limit and holding one concern, and the copied endpoint logic
replaced by shared dependencies and exception handlers, with no behavior change.

**Architecture:** Large modules become packages split by responsibility. Callers import from the
submodule; `__init__.py` files hold only a docstring. FastAPI app state is read through typed
dependencies, and errors that several routes raise are mapped once by exception handlers.

**Tech Stack:** Python 3.14, FastAPI, SQLModel, React 19, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-13-refactor-r1-r4-design.md` (section "R2: structure").
Starts from the merged or stacked R1 branch: `git switch -c refactor/r2-structure refactor/r1-contract`.

## Global Constraints
- No behavior change: existing tests pass with import path edits only, except the new tests below.
- Limits: source files 300 lines, React component files 200, test files 400, one exported React
  component per file.
- No re-exporting `__init__.py` (decision G).
- Each move is a pure move first (one commit), then any tidy-up (separate commit), so the diff can be
  reviewed as a move.
- `AGENTS.md` hard rules and "Code standards" apply.

## Review Focus
1. A circular import after splitting `models/` (relationships reference each other by string): the
   app and `scripts/export_openapi` must still start. Checked by Task 1 step 4.
2. A route that raised `HTTPException` itself and now relies on a handler must keep its status,
   `detail` and `Retry-After` header byte for byte. Test in Task 6.
3. Alembic `env.py` must still see every table after `models` becomes a package. Covered by
   `test_models_match_migrations` (R1 Task 4) in Task 1.
4. The frontend split must keep the lecture deep link and search behavior. Covered by
   `lectures.test.tsx` and the browser check in Task 7.
5. Test discovery after splitting test files: the total test count must not drop. Checked in Task 8.

---

### Task 0: Line counter helper
**Files:** Create `scripts/check_file_length.py` (the R4 gate, run by hand until R4 wires it into CI).
- Signature: `main(argv: list[str] | None = None) -> int`; limits `SOURCE_MAX = 300`,
  `TEST_MAX = 400`, `COMPONENT_MAX = 200` (`*.tsx`), skips generated files (`schema.d.ts`,
  `generated.ts`, `openapi.json`), `migrations/versions/`, and `node_modules`, `.venv`.
- Prints `path: N lines (limit L)` per offender, returns 1 if any.
- Test: `scripts/tests/test_check_file_length.py::test_flags_long_file` (a 301-line `.py` in a
  temp dir returns 1) and `::test_skips_generated`.
- [ ] Write tests, see them fail, implement, pass, commit `Add the file length checker`.

### Task 1: `backend/app/models/` package
Files to create (each holds its section of today's `models.py`): `common.py` (`STRICT`,
`UTCDateTime`, `SegmentList`, `UpdateSchema`), `course.py`, `lecture.py` (`Segment`, `Lecture*`),
`task.py`, `material.py`, `question.py` (`Question*`, `Attempt*`, `PracticeSummary`, `MCQ_OPTIONS`),
`job.py` (`Job`, `JobEvent`, `JobStatus`, `JobKind`, public job models, `JobsHealth`). Delete `models.py`.
- [ ] Step 1: move; update every import in `app/`, `migrations/env.py` (import every module so
  metadata is complete), `scripts/`, `tests/`.
- [ ] Step 2: `uv run pytest`, `uv run python -m scripts.export_openapi && git diff --exit-code ../frontend/openapi.json`.
- [ ] Step 3: `python3 scripts/check_file_length.py backend` lists no `models` file.
- [ ] Step 4: `uv run fastapi dev` starts. Commit `Split models into a package`.

### Task 2: `backend/app/queue/` package
`settings.py` (`QueueSettings`, `Clock`, `utcnow`), `errors.py` (`QueueFull`, `JobActive`,
`LeaseLost`), `lease.py` (`Lease`, `_lease_fence`), `transitions.py` (`enqueue`, `claim`, `event`,
`complete`, `retry_or_fail`, `_append_events`, `_failure_transition`), `recovery.py`
(`sweep_expired`, `recover_previous_boots`, `_running_jobs`, `_sweep_candidates`), `stats.py`.
- [ ] Move, fix imports, pytest passes, length check clean, commit `Split the job queue into a package`.

### Task 3: `backend/app/search/` package and `pipelines/` package
Search: `index.py` (`ensure_search_index`, `index_lecture`, `delete_lecture_index`,
`delete_course_index`), `tokenize.py` (`tokenize`, `WORD`, stop words loading stays inline until R3),
`rank.py` (`_fts_hits`, `_prune_weak_tail`, `_token_pattern`, `_scan_hits`, `_merge_short_hits`,
`_token_weights`), `excerpt.py` (`window`, `_best_center`, `_cut`, `format_time`), `retrieve.py`
(`RetrievedSegment`, `search_segments`).
Pipelines: `registry.py` (`JobError`, `PipelineResult`, `Context`, `Pipeline`, `PIPELINES`),
`general_answer.py`, `ask_lecture.py` (`ask_lecture`, `_general_fallback`, `_grounded_answer`),
`citations.py` (`validate_lecture_result`). `PIPELINES` imports the two runners; runners import
`registry` types only (no cycle).
- [ ] Move, fix imports, pytest passes, length check clean, commit per package.

### Task 4: `importers/common.py` and AI service split
Importers: `anonymize.py` (speaker roles, name scrubbing), `normalize.py` (merging, whitespace,
bracket fixes), `hashing.py` (transcript hash); `common.py` keeps `RawSegment` and shared types only.
AI service: `settings.py` (`resolve_model_name`, `build_model_settings`, `AI_MODEL`, token limits),
`offline.py` (the `FunctionModel` and its helpers), `agents/general.py`, `agents/lecture.py`
(agent, `LectureAgentDeps`, `_retry`, `check_grounding`), `streams.py` (`general_answer_events`,
`lecture_answer_events`, `received_chars`, `lecture_prompt`), `main.py` (app and routes only).
- [ ] Move, fix imports, both suites pass, length check clean, commit per service.

### Task 5: Typed app state dependencies
**Files:** Create `backend/app/state.py`. Modify `main.py`, `db.py`, `routers/jobs.py`, `routers/ask.py`.
- Produces: `AppState` dataclass (`engine: Engine`, `queue_settings: QueueSettings`, `clock: Clock`,
  `workers: WorkerPool`), set once in lifespan as `app.state.services`; dependencies
  `EngineDep`, `QueueSettingsDep`, `ClockDep`, `WorkersDep` (`Annotated[..., Depends(...)]`).
  No route reads `request.app.state` directly; `get_session` uses `EngineDep`.
- [ ] Test `test_health.py::test_routes_do_not_read_app_state`: `grep`-style test over `app/routers`
  source that `"request.app.state"` does not occur. Fail, implement, pass, commit
  `Read app state through typed dependencies`.

### Task 6: Shared AI check and exception handlers
**Files:** Create `backend/app/errors.py` (handlers registered by `register_error_handlers(app)`),
`backend/app/deps.py` gains `RequireAI`. Modify `main.py`, `routers/ask.py`, `routers/jobs.py`.
- Handlers: `QueueFull` to 429 with `Retry-After`, `JobActive` to 409, `AIServiceUnavailable` to 503.
  The detail texts and header value are today's (R3 moves them to named constants).
- `RequireAI`: a dependency that opens the client from the factory, calls `health()`, closes it;
  used by `/health/ai`, `POST /jobs/general-answer`, `POST /courses/{id}/ask`.
- [ ] Tests first, in `test_jobs.py` and `test_ask_lecture.py`: for each of the three errors, the
  status, the JSON `detail` and (for 429) `Retry-After` equal today's values. They pass before the
  change (characterization), then must still pass after it. Implement, pass, commit
  `Map queue and AI errors once`.

### Task 7: Frontend split
- `pages/LecturePage.tsx` to `pages/LecturePage.tsx` (route guard and loader), `components/LectureView.tsx`,
  `components/SegmentRow.tsx`, `lib/deepLink.ts` (`linkedSegment`).
- `hooks/useAskLecture.ts` keeps `useAskJobs`, `useAskLecture`, `isActiveJob`; `hooks/useJobEvents.ts`
  holds `useJobEvents`; `lib/jobEvents.ts` holds `applyStep`, `parseEventData`, `JobProgress`.
- `pages/DeskPage.tsx`: `components/NextStepRow.tsx`; `lib/desk.ts` (`describeStep`, `openByDueDate`).
- `components/practice/QuestionCard.tsx`, `pages/HomeRedirect.tsx`, `pages/CourseLayout.tsx`: one
  exported component per file, the rest to `components/`.
- [ ] Move, `npm test`, `lint`, `typecheck`, `build` pass; length check clean for `frontend/src`;
  browser check at 1280x800 and 390x844 of the lecture page (search, deep link) and the Desk.
  Commit per file group.

### Task 8: Split long test files and verify
- `test_queue.py` to `test_queue_enqueue.py`, `test_queue_claim.py`, `test_queue_fencing.py`,
  `test_queue_recovery.py`, `test_queue_stats.py`; `test_jobs.py` and `test_ask_lecture.py` by
  endpoint and concern; `frontend/tests/frame.test.tsx` and `ask-lecture.test.tsx` if over 400.
- [ ] Record `uv run pytest --collect-only -q | tail -1` and the Vitest count before; after the split
  both counts are equal. Length check clean for the whole repo.
- [ ] All suites green, `/finish-stage R2`.
