# Code review, 2026-12-13

Scope: the whole repo at `ex3/3.4-ask-lecture` (629f0f5), all three services. Trigger: owner review
of PR #21 (magic strings in `ai-service/app/agents.py` lines 120, 125, 202).

Verdict: **not acceptable as is.** The code works and is tested, but it is built from string
literals copied between files and services, oversized modules that mix several jobs, and untyped
dicts where the contract should be a model. Every finding below is a required fix unless marked
"should". The new rules in `AGENTS.md` ("Code standards") make each class of finding a hard rule.

Severity: **P0** breaks the contract or the data model, fix first. **P1** rule violation, fix before
the next stage merges. **P2** cleanup, fix in the same refactor stage.

## 1. Cross-cutting

### 1.1 Magic strings everywhere (P0)
The same string is typed by hand in many places, in up to three services, with nothing to keep the
copies in step.

| String family | Where it is copied | Fix |
|---|---|---|
| Job event types (`queued`, `attempt_started`, `segments_retrieved`, `ai_request_sent`, `chars_received`, `validator_retry`, `retry_scheduled`, `lease_expired`, `answer_saved`, `failed`) | `backend/app/queue.py`, `backend/app/pipelines.py`, `frontend/src/hooks/useAskLecture.ts` (two hand-written lists), `JobProgressCard.tsx` | `class JobEventType(StrEnum)` in the backend; `JobEvent.type: JobEventType`; expose it in OpenAPI so `schema.d.ts` generates the union; frontend imports it. |
| Failure reasons (`timeout`, `ai_unavailable`, `ai_bad_output`, `invalid_citation`, `crash`, `lease_expired`, `max_attempts`) | `pipelines.py`, `queue.py`, `worker.py` | `class FailureReason(StrEnum)`; `JobError.reason: FailureReason`. |
| AI stream codes (`"validation"`, `"provider"`) | `ai-service/app/schemas.py` (`Literal`), `backend/app/ai_client.py` (`code: str`, `== "validation"`) | `class FailureCode(StrEnum)` in the AI contract; backend validates against the same enum, never a bare `str`. |
| Model name sentinel `"test"` and prefix `"openrouter:"` | `agents.py` lines 38, 41, 42, 70, 193, 194 and 59 | `OFFLINE_MODEL = "test"`, `OPENROUTER_PREFIX = "openrouter:"` in one settings module. |
| Reasoning effort `{"effort": "low"}`, stream chunk size `40` | `agents.py` | Named constants with a one-line why. |
| Offline demo answers (Hebrew sentences) | `agents.py` lines 120, 125 (owner comment) | Move every prompt and canned text into `ai-service/app/prompts.py` as named constants. |
| Agent instructions (Hebrew prompts) | Inline inside `Agent(...)` calls | Same `prompts.py`; the agent module only wires them. |
| Excerpt line format `[S1 \| 12:30 \| speaker] text` | Described in the prompt text, built in `main.lecture_prompt`, parsed by `_SEGMENT_LINE` regex | One `format_excerpt_line()` and one parser next to it; the prompt interpolates the format from the same constant. |
| Segment ref format `S{i}` | `backend/app/pipelines.py` | `SEGMENT_REF_PREFIX` constant. |
| HTTP error details (`"AI service unavailable"`, `"Job queue is full, try again soon"`, ...) | `main.py`, `routers/ask.py`, `routers/jobs.py`, `deps.py`, `routers/questions.py` | One `errors.py` with named messages (or error classes with a mapped handler). |
| `Retry-After: "5"` | `routers/ask.py`, `routers/jobs.py` | `QUEUE_RETRY_AFTER_SECONDS` constant, set in one place (see 2.6). |
| Job status / kind literals in the UI (`"queued"`, `"running"`, `"done"`, `"failed"`, `"ask_lecture"`, `"mcq"`, `"flashcard"`, `"todo"`, `"doing"`, `"syllabus"`) | `useAskLecture.ts`, `AskAnswerCard.tsx`, `TaskRow.tsx`, `TaskFormModal.tsx`, `Schedule.tsx`, `nextStep.ts`, `DeskPage.tsx`, `PracticeSetup.tsx`, `QuestionCard.tsx`, `MaterialsPage.tsx`, `AddLectureModal.tsx` | Export typed constant objects from `config/constants.ts` (for example `JOB_STATUS.queued`) typed against the generated schema, and compare only against those. |
| URL query params `seg`, `t`, `lectureId` | Built in `ROUTES` (`constants.ts`), read with `params.get("seg")`, `params.get("t")`, `params.get("lectureId")` in `LecturePage.tsx` and `AskPage.tsx` | `SEARCH_PARAMS = { segment: "seg", time: "t", lecture: "lectureId" }` used by both builder and reader. |
| Speaker display text stored as enum values (`"מרצה"`, `"סטודנט/ית"`, `"לא ידוע"`) | `backend/app/models.py` `Speaker`, copied as Hebrew keys in `LecturePage.tsx` `SPEAKERS` | See 2.2. |

### 1.2 One contract, written twice (P0)
The AI service stream contract (`Started`, `Progress`, `Result`, `ValidatorRetry`, `LectureResult`,
`Failed`, citations) is declared in `ai-service/app/schemas.py` **and** re-declared by hand in
`backend/app/ai_client.py`, with drift already present (`code: Literal[...]` vs `code: str`;
`Citation.quote` max length enforced on one side only). The limits `MAX_CITATIONS`, `QUOTE_MAX`,
`QUOTE_TRIM` and the `_clip` / normalize logic are copied into `backend/app/pipelines.py` with a
"mirrors" comment.

Fix: one source of truth. Either a small shared package (`contracts/`, installed by both services
as a path dependency) or the backend generates its client models from the AI service's OpenAPI.
"Mirrors X" comments are not a sync mechanism; a test that compares both sides is the minimum if
the copy must stay.

### 1.3 Untyped dicts instead of models (P0)
- `Job.input` and `Job.result` are `dict[str, Any]`. The ask result
  (`supported`, `answer`, `citations`, `general_answer`) is built as a dict literal in three places
  in `pipelines.py` and parsed by hand in the frontend. Fix: `AskLectureInput`, `AskLectureResult`,
  `CitationPublic` Pydantic models; validate on write, expose in OpenAPI (a discriminated union by
  `kind`), so the frontend gets generated types.
- `Lecture.segments` is `list[dict[str, Any]]`, read as `seg["text"]`, `seg["start_sec"]` in
  `search.py` (8 places). Fix: store through `Segment` and read back as `list[Segment]` (a
  `TypeDecorator` or a validated property).
- `JobEvent.data` and `ctx.event(**facts)` accept anything. Fix: one small model per event type,
  or at least a typed `TypedDict` per type, so a renamed fact fails type checking.
- `stream_lecture_answer(..., segments: list[dict[str, str]])` should take the request model.

### 1.4 File size and single responsibility (P1)
Limit from now on: **300 lines per source file, 200 per React component file, one exported React
component per file.** Current offenders:

| File | Lines | Split into |
|---|---|---|
| `backend/app/models.py` | 607 | `models/` package: `course.py`, `lecture.py`, `task.py`, `material.py`, `question.py`, `job.py`, `common.py` (STRICT, UTCDateTime, UpdateSchema) |
| `backend/app/queue.py` | 548 | `queue/settings.py`, `queue/transitions.py` (enqueue, claim, complete, retry_or_fail), `queue/recovery.py` (sweep, recover), `queue/stats.py` |
| `backend/app/search.py` | 493 | `search/index.py` (DDL, index sync), `search/tokenize.py` (+ stop words file), `search/rank.py` (FTS, scan, merge, weights), `search/excerpt.py` (window, cut) |
| `backend/app/pipelines.py` | 376 | `pipelines/registry.py` (Context, Pipeline, PIPELINES), `pipelines/general_answer.py`, `pipelines/ask_lecture.py`, `pipelines/citations.py` (validation) |
| `ai-service/app/agents.py` | 312 | `settings.py` (model resolution), `prompts.py`, `offline.py` (FunctionModel), `agents/general.py`, `agents/lecture.py` (+ validator) |
| `backend/app/importers/common.py` | 309 | Split by concern (anonymization vs normalization vs hashing) |
| `frontend/src/pages/LecturePage.tsx` | 282, 4 components | `LecturePage`, `LectureView`, `SegmentRow` each in its own file; `linkedSegment` to `lib/` |
| `frontend/src/hooks/useAskLecture.ts` | 243 | `useAskJobs` + `useAskLecture` stay; SSE (`useJobEvents`, `applyStep`, `toStep`, parsing) moves to `hooks/useJobEvents.ts` + `lib/jobEvents.ts` |
| `frontend/src/pages/DeskPage.tsx` | 236 | `NextStepRow` to `components/`, `describeStep` / `openByDueDate` to `lib/` |
| `backend/tests/test_queue.py` | 929 | Split per behavior (enqueue, claim, fencing, recovery, stats) |
| `backend/tests/test_jobs.py`, `test_ask_lecture.py` | 464, 452 | Split per endpoint / per concern |

Also over two components per file: `components/practice/QuestionCard.tsx`, `pages/HomeRedirect.tsx`,
`pages/CourseLayout.tsx`.

### 1.5 Magic numbers (P1)
- Field limits typed twice (Base and Update) in `models.py`: `80`, `20`, `200`, `300`, `500`,
  `1500`, `5000`, `40`; then copied again into frontend `FIELD_LIMITS`. Fix: one `limits.py`
  per service, constants used by both Base and Update; the frontend reads limits from the
  generated OpenAPI schema or a generated constants file, never a hand copy.
- `search_segments(limit=5, max_total_chars=4500, window_threshold=900)`, `limit * 3`, `1e-4`,
  `>= 2` in `_prune_weak_tail`, `2 * len(ELLIPSIS) + 1`.
- `timeout_seconds=120` per pipeline, `2**attempt` backoff, `PRAGMA busy_timeout=5000`,
  `secrets.token_hex(4)`, `stop(timeout=5.0)`, `ai-service` `time` max length `20`, `speaker` `40`.
- Frontend: `skeletonRows={1..6}`, icon `size={14|16}`, `mih={88}`, 113 raw `px` values in
  `app/*.css` while `tokens.css` has 22 lines. Fix: spacing, size and radius tokens; components
  use tokens or Mantine theme values only.

## 2. Backend

### 2.1 `assert` used for control flow (P1)
`queue.py:270, 326`, `search.py:121, 250, 289`, `pipelines.py:321, 353`. Asserts vanish under
`python -O` and turn a real fault into a `NoneType` error later. Fix: explicit check and a typed
exception, or restructure so the type is not optional (for example `Lease.course_id` required for
course-scoped kinds).

### 2.2 Display text stored as data (P0)
`Speaker` stores Hebrew UI text (`"מרצה"`) in the database and the API; the frontend maps Hebrew
strings back to translation keys. Fix: values `lecturer`, `student`, `unknown`; labels live only in
`i18n/locales/he.ts`. Needs a data migration for existing rows and the FTS index is unaffected.

### 2.3 Inconsistent HTTP status codes and messages (P1)
`deps.py` and `routers/questions.py` use raw `404`, `422`, `201`, `204`; other routers use
`fastapi.status`. Messages mix casing ("lecture 3 is not part of..." vs "Lecture 3 not found...").
Fix: `fastapi.status` constants everywhere; messages from the single errors module.

### 2.4 Raw SQL strings (P2)
`search.py` builds SQL by string concatenation (`sql += " AND lecture_id = :lecture_id"`,
f-string `WHERE {scope}`). Parameters are bound, so it is safe, but it is hard to read and repeated.
Fix: SQLAlchemy `table()` / `column()` for `segment_fts`, or named SQL constants with one
scope builder.

### 2.5 Untyped app state (P1)
`request.app.state.engine`, `.queue_settings`, `.clock`, `.workers` are `Any` at every use.
Fix: typed dependencies (`EngineDep`, `QueueDep`, `WorkersDep`) that read state once.

### 2.6 Copy-pasted endpoint logic (P1)
The AI health check plus 503 mapping is copied in `main.py`, `routers/ask.py`, `routers/jobs.py`;
the `QueueFull` to 429 with `Retry-After` block in two routers. Fix: a `require_ai` dependency and
exception handlers registered once for `QueueFull`, `JobActive`, `AIServiceUnavailable`.

### 2.7 Stop words inline (P2)
A 60-word Hebrew and English list sits in `search.py`, formatted with `# fmt: skip`. Fix: a data
file (`search/stop_words.txt`) loaded once.

### 2.8 Settings scattered (P2)
`os.getenv` in `ai_client.py`, `db.py`, `queue.py`, `ai-service/app/agents.py`. Fix: one
`pydantic-settings` `Settings` class per service, injected.

## 3. AI service

- 3.1 Owner comments on PR #21: lines 120, 125 (canned Hebrew answers) and 202 (`"test"`), see 1.1.
- 3.2 `agents.py` mixes model resolution, provider settings, prompts, an offline fake model and
  the grounding validator (see 1.4).
- 3.3 Error detail strings (`"model run failed"`, `"unusable model response"`,
  `"model output validation failed"`) are literals inside `main.py`. Named constants.
- 3.4 `OUTPUT_RETRIES_EXHAUSTED` matches pydantic-ai's error **message text** with `startswith`.
  Fragile across library upgrades. Fix: check the exception type or attribute if the library
  exposes one; otherwise keep it, pin the version, and add a test that fails when the text changes.
- 3.5 `version="0.1.0"` in both FastAPI apps is a literal; read it from the package metadata.

## 4. Frontend

- 4.1 Event and status literals: see 1.1. `TERMINAL_EVENTS` and `PROGRESS_EVENTS` must come from the
  generated `JobEventType`.
- 4.2 Casts that hide type errors: `value as TaskStatus`, `value as MaterialKind`,
  `value as QuestionType` from `Select.onChange` (`TaskRow.tsx`, `MaterialsPage.tsx`,
  `TasksPage.tsx`, `PracticeSetup.tsx`); `as unknown as { file: string }` for uploads
  (`useLectures.ts`, `useMaterials.ts`). Fix: a type guard per enum (`isTaskStatus(value)`), and
  one typed multipart helper in `api/client.ts`.
- 4.3 Inline `style={{ ... }}` in 12 places (`alignSelf`, `whiteSpace`, `fontWeight`, `flex`,
  `pointerEvents`). Fix: CSS classes or Mantine props.
- 4.4 One file, many components: see 1.4.
- 4.5 Display data in components: the `SPEAKERS` Hebrew map in `LecturePage.tsx` (fixed by 2.2).
- 4.6 Hand-written mirrors of backend values in `constants.ts` (`FIELD_LIMITS`, `TASK_KINDS`,
  `TASK_STATUSES`, `MATERIAL_KINDS`, extension lists). Fix: generate from OpenAPI where the
  schema has them (enums, `maxLength`); keep a hand copy only where the backend does not expose it,
  with a test that fails on drift.

## 5. Tooling that should have caught this (P1)

| Gap | Fix |
|---|---|
| Ruff does not flag magic numbers or complex functions | Add `PLR2004` (magic value comparison), `PLR0913` (too many arguments), `C901` with `max-complexity = 10`, `ERA` (commented-out code), `S101` (assert) for app code (not tests). |
| Biome does not flag magic numbers or long files | Enable `style/noMagicNumbers` and `complexity/noExcessiveLinesPerFile` (max 300; 200 for `*.tsx`) in `biome.json`. Both exist in the installed Biome 2.6. |
| No file-length gate for Python | `scripts/check_file_length.py` in CI (300 lines, tests 400), same pattern as `check_no_em_dash.py`. |
| Contract drift between services | A test in the backend that loads the AI service schema and compares it to the client models, until 1.2 lands. |

## 6. Fix order

1. **Refactor stage R1 (before 3.5 branches):** 1.1 enums (`JobEventType`, `FailureReason`,
   `FailureCode`), 1.3 typed `Job` input/result and segments, 2.2 speaker values, regenerate the
   OpenAPI client. These change the contract, so later stages must build on them.
2. **R2:** 1.4 file splits and 2.6 shared dependencies and handlers. Mechanical, no behavior change;
   the existing tests are the safety net.
3. **R3:** 1.5 numbers and tokens, 4.2 to 4.6 frontend, 2.3 to 2.8, 3.3 to 3.5.
4. **R4:** section 5 lint rules turned on last, at zero violations, so they stay green in CI.

Each step: tests, lint, typecheck, build green; UI checked in a browser at desktop and phone width.
