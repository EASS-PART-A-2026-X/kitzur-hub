# R2 Structure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every file within its size limit and holding one concern, and the copied endpoint logic
replaced by shared dependencies and exception handlers, with no behavior change.

**Architecture:** Large modules become packages split by responsibility. Callers import from the
submodule; `__init__.py` files hold only a docstring. FastAPI app state is read through typed
dependencies, and errors that several routes raise are mapped once by exception handlers.

**Tech Stack:** Python 3.14, FastAPI, SQLModel, React 19, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-13-refactor-r1-r4-design.md` (section "R2: structure",
scope option A agreed with the owner on 2026-12-13).

Branch: `refactor/r2-structure`, created from `refactor/r1-contract`. Its PR targets
`refactor/r1-contract` (plain stacked PR, no `gh stack`), so it shows only R2's changes. A fix
made on R1 during review is merged up into this branch with a merge commit, never rebased.

## Global Constraints
- No behavior change: existing tests pass with import path edits only, except the new tests below.
- Limits: source files 300 lines, React component files 200, test files 400, one exported React
  component per file.
- Scope A: split only what breaks a rule. `useAskLecture.ts`, `QuestionCard.tsx`,
  `HomeRedirect.tsx`, `CourseLayout.tsx`, `events.py`, `job_payloads.py` and `migrate.py` are not
  touched except for import paths.
- No re-exporting `__init__.py` (decision G).
- Each move is a pure move first (one commit), then any tidy-up (separate commit), so the diff can be
  reviewed as a move.
- Magic values, raw status integers and inline prompts found while moving stay as they are: R3 owns
  them. Moving a line does not fix it.
- `AGENTS.md` hard rules and "Code standards" apply. Verification stacks run with `AI_MODEL=test`.

## Review Focus
1. A circular import after splitting `models/`: the app and `scripts/export_openapi` must still
   start. Checked by Task 1 step 4.
2. A route that raised `HTTPException` itself and now relies on a handler must keep its status,
   `detail` and `Retry-After` header byte for byte. Test in Task 6.
3. Alembic `env.py` must still see every table after `models` becomes a package. Covered by
   `test_models_match_migrations` in Task 1.
4. The frontend split must keep the lecture deep link and search behavior. Covered by
   `lectures.test.tsx` and the browser check in Task 7.
5. Test discovery after splitting test files: the total test count must not drop. Checked in Task 8.

---

### Task 0: Line counter helper
**Files:** Create `scripts/check_file_length.py` (the R4 gate, run by hand until R4 wires it into CI).
- Signature: `main(argv: list[str] | None = None) -> int`; limits `SOURCE_MAX = 300`,
  `TEST_MAX = 400`, `COMPONENT_MAX = 200` (`*.tsx` outside tests); a test file is anything under a
  `tests/` or `e2e/` folder or named `*.test.ts(x)`. Skips generated files (`schema.d.ts`,
  `generated.ts`, `openapi.json`), `migrations/versions/`, `node_modules`, `.venv`. Checks `.py`,
  `.ts`, `.tsx`.
- Prints `path: N lines (limit L)` per offender, returns 1 if any.
- Tests in `scripts/tests/test_check_file_length.py`: `test_flags_long_file` (a 301-line `.py` in a
  temp dir returns 1), `test_test_file_limit` (a 350-line `tests/test_x.py` returns 0),
  `test_component_limit` (a 201-line `.tsx` returns 1), `test_skips_generated`.
- [ ] Write tests, see them fail, implement, pass, commit `Add the file length checker`.
- [ ] Record the baseline: `python3 scripts/check_file_length.py` lists exactly the 10 offenders
  measured on R1 (models, queue, search, pipelines, importers/common, LecturePage, DeskPage,
  test_queue, test_jobs, test_ask_lecture).

### Task 1: `backend/app/models/` package
Files (each holds its section of today's `models.py`):
- `common.py`: `STRICT`, `UTCDateTime`, `UpdateSchema`.
- `course.py`: `Course*`.
- `lecture.py`: `SourceFormat`, `Segment`, `SegmentList`, `Lecture*`.
- `task.py`: `TaskKind`, `TaskStatus`, `TaskOrigin`, `Task*`.
- `material.py`: `MaterialKind`, `Material*`.
- `question.py`: `QuestionType`, `MCQ_OPTIONS`, `Question*`, `Attempt*`, `PracticeSummary`.
- `job.py`: `JobKind`, `JobStatus`, `Job`, `JobEvent`, `GeneralAnswerCreate`, `AskLectureCreate`,
  `JobEventPublic`, `JobsHealth`.

Delete `models.py`.
- [ ] Step 1: move; update every import in `app/`, `migrations/env.py` (import every model module
  so metadata is complete), `scripts/`, `tests/`.
- [ ] Step 2: `uv run pytest`, `uv run python -m scripts.export_openapi && git diff --exit-code ../frontend/openapi.json`.
- [ ] Step 3: the length check lists no `models` file.
- [ ] Step 4: the app starts (`uv run fastapi dev` on a free port, `GET /health` 200, then stop it).
  Commit `Split models into a package`.

### Task 2: `backend/app/queue/` package
- `settings.py`: `Clock`, `utcnow`, `QueueSettings`, `FINISHED`.
- `errors.py`: `QueueFull`, `JobActive`, `LeaseLost`.
- `lease.py`: `Lease`, `_lease_fence`.
- `transitions.py`: `enqueue`, `claim`, `event`, `complete`, `retry_or_fail`, `_append_events`,
  `_failure_transition`.
- `recovery.py`: `sweep_expired`, `recover_previous_boots`, `_running_jobs`, `_sweep_candidates`.
- `stats.py`: `stats`.

Private helpers used across submodules lose the underscore (they become the package's internal
API); helpers used in one file keep it.
- [ ] Move, fix imports, pytest passes, length check clean for `queue/`, commit
  `Split the job queue into a package`. If `transitions.py` is still over 300, split it into
  `enqueue.py` (enqueue, claim) and `transitions.py` (event, complete, retry_or_fail) in the same task.

### Task 3: `backend/app/search/` and `backend/app/pipelines/` packages
Search:
- `tokenize.py`: `STOP_WORDS`, `WORD`, `HEBREW_PREFIX`, `tokenize`.
- `index.py`: `ensure_search_index`, `index_lecture`, `delete_lecture_index`, `delete_course_index`.
- `rank.py`: `TRIGRAM_MIN`, `FALLBACK_MIN`, `WEAK_TAIL_RATIO`, `_fts_hits`, `_prune_weak_tail`,
  `_token_pattern`, `_scan_hits`, `_merge_short_hits`, `_token_weights`.
- `excerpt.py`: `WINDOW_BEFORE`, `WINDOW_AFTER`, `MAX_CENTERS`, `ELLIPSIS`, `format_time`, `window`,
  `_best_center`, `_cut`.
- `retrieve.py`: `RetrievedSegment`, `search_segments`.

Pipelines:
- `registry.py`: `JobError`, `PipelineResult`, `Context`, `Pipeline`.
- `general_answer.py`: `general_answer`.
- `citations.py`: `validate_lecture_result`.
- `ask_lecture.py`: `ask_lecture`, `_general_fallback`, `_grounded_answer`.
- `catalog.py`: `PIPELINES`, imports the two runners. Runners import `registry` types only, so
  there is no cycle; the worker imports `PIPELINES` from `catalog`.
- [ ] Move, fix imports, pytest passes, length check clean, one commit per package.

### Task 4: `importers/common.py` and the AI service split
Importers:
- `common.py` keeps the shared types and errors: `TranscriptError`, `UnsupportedFormatError`,
  `RawSegment`, `RawTranscript`, `NormalizedTranscript`, `MAX_TRANSCRIPT_CHARS`.
- `parsing.py`: `clean`, `hms_to_sec`, `parse_loose_date`, the month maps.
- `normalize.py`: `MERGE_GAP_SEC`, `MERGE_MAX_CHARS`, `merge`, `split_text`, `speaker_roles`,
  `normalize`.

AI service (`agents.py` and `main.py` become):
- `settings.py`: `GENERAL_MAX_TOKENS`, `LECTURE_MAX_TOKENS`, `resolve_model_name`,
  `build_model_settings`, `AI_MODEL`.
- `offline.py`: `OFFLINE_UNSUPPORTED_MARKER`, `_SEGMENT_LINE`, `_offline_output`,
  `_first_user_prompt`, `_offline_args`, `_offline_respond`, `_offline_stream`, the `FunctionModel`.
- `agents/general.py`: the general agent.
- `agents/lecture.py`: `LectureAgentDeps`, the lecture agent, `_retry`, `check_grounding`.
- `streams.py`: `NDJSON`, `OUTPUT_RETRIES_EXHAUSTED`, `line`, `general_answer_events`,
  `lecture_prompt`, `received_chars`, `lecture_answer_events`.
- `main.py`: the app and its three routes only.

Agent instructions and canned answers move with their agent unchanged (R3 moves them to
`prompts.py`). `agents.py` is deleted (an `agents/` package replaces it).
- [ ] Move, fix imports, both suites pass, length check clean, one commit per service.

### Task 5: Typed app state dependencies
**Files:** Create `backend/app/state.py`. Modify `main.py`, `db.py`, `routers/jobs.py`, `routers/ask.py`.
- Produces: `AppState` dataclass (`engine: Engine`, `queue_settings: QueueSettings`, `clock: Clock`,
  `workers: WorkerPool`), set once in lifespan as `app.state.services`; `get_app_state(request)`;
  dependencies `EngineDep`, `QueueSettingsDep`, `ClockDep`, `WorkersDep`
  (`Annotated[..., Depends(...)]`). `get_session` takes `EngineDep`. Only `state.py` reads
  `request.app.state`.
- [ ] Test `tests/test_state.py::test_only_state_module_reads_app_state`: scans `app/**/*.py` and
  fails if `app.state` occurs outside `app/state.py` and the lifespan in `main.py`. Watch it fail
  (13 reads today), implement, pass, commit `Read app state through typed dependencies`.

### Task 6: Shared AI check and exception handlers
**Files:** Create `backend/app/errors.py` (handlers registered by `register_error_handlers(app)`).
`backend/app/deps.py` gains `RequireAI`. Modify `main.py`, `routers/ask.py`, `routers/jobs.py`.
- Handlers: `QueueFull` to 429 with `Retry-After`, `JobActive` to 409, `AIServiceUnavailable` to
  503 (a new exception class raised by `RequireAI`). Detail texts and the header value are today's,
  copied byte for byte (R3 moves them to named constants).
- `RequireAI`: a dependency that opens the client from the factory, calls `health()`, closes it,
  and raises `AIServiceUnavailable` on failure; used by `/health/ai`, `POST /jobs/general-answer`
  and `POST /courses/{id}/ask`. The three inline copies go.
- [ ] Characterization tests first (`tests/test_error_mapping.py`): for each route and error, the
  status, the JSON `detail` and (for 429) `Retry-After` equal today's values. They pass before the
  change, then must still pass after it. Implement, pass, commit `Map queue and AI errors once`.

### Task 7: Frontend split (`LecturePage.tsx`, `DeskPage.tsx` only)
- `pages/LecturePage.tsx` keeps `LecturePage` and its loader `LoadedLecture` (private).
  `components/LectureView.tsx`, `components/SegmentRow.tsx`; `lib/deepLink.ts` holds
  `linkedSegment`.
- `pages/DeskPage.tsx` keeps `DeskPage`; `components/NextStepRow.tsx`; `lib/desk.ts` holds
  `openByDueDate` and `describeStep`.
- [ ] Move; `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` pass; length check clean
  for `frontend/src`. Browser check at 1280x800 and 390x844 of the lecture page (search, deep
  link) and the Desk against a dev backend with `AI_MODEL=test`. One commit per page.

### Task 8: Split long test files and verify
- Before: record `uv run pytest --collect-only -q | tail -1` (backend) and the Vitest count.
- `test_queue.py` to `test_queue_enqueue.py`, `test_queue_claim.py`, `test_queue_fencing.py`,
  `test_queue_recovery.py`, `test_queue_stats.py`; shared fixtures and helpers to
  `tests/queue_helpers.py` (or `conftest.py` when they are fixtures).
- `test_jobs.py` and `test_ask_lecture.py` split by endpoint and concern, each under 400.
- [ ] After: both counts equal the recorded ones; `python3 scripts/check_file_length.py` prints
  nothing and returns 0 for the whole repo.
- [ ] All suites green, Compose runs with `AI_MODEL=test`, `/finish-stage R2`. The PR targets
  `refactor/r1-contract`.
