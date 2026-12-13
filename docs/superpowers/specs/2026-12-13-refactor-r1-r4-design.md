# Refactor R1 to R4: design

Status: agreed with the owner on 2026-12-13, before stage 3.5.
Source of the findings: `docs/reviews/2026-12-13-code-review.md` (section numbers below refer to it).
Rules this enforces: `AGENTS.md`, "Code standards".

## Intent
The owner reviewed PR #21 and found magic strings, 300 to 600 line modules, a contract copied by
hand between services and untyped dicts at module boundaries. The code works and is tested, but it
is not the standard the project is graded and maintained by. 3.5 to 3.8 (question model v2, solvers,
templates, mock exam) add the largest data model of EX3 on top of this code, so the base is fixed
first: every review finding, then lint gates that keep it fixed.

## Goals
- Every P0, P1 and P2 finding in the review is fixed, including 2.4 (raw SQL) and 2.7 (stop words).
- The backend to AI service contract and the backend to frontend contract each have one source of
  truth.
- Every source file meets the size limits (300 lines, 200 for a React component file, 400 for a
  test file, one exported component per file).
- Lint and CI fail on the next magic number, oversized file, `assert` or complex function.

## Non-goals
- No new features, no UI changes a user would notice, no new endpoints except where a contract
  move needs one.
- 3.5 work (question model v2) is not started here, even where a file is being touched anyway.
- No Python or Node version upgrades, no swap of frameworks.

## Anti-goals (a failure even if it works)
- Behavior changes hidden inside a refactor. Only the changes listed under R1 change behavior or
  data, and each has a test.
- Lost user data: an existing `app.db` (the owner's local one, the Docker volume) must upgrade in
  place with its lectures, tasks, materials, questions, attempts and Ask history intact.
- A rule turned on with exceptions sprinkled in to make it pass (`# noqa`, `biome-ignore`) instead
  of fixing the code. An exception needs a one-line why and is listed in the stage summary.
- A refactor PR too big to review in one sitting.

## Constraints
- `AGENTS.md` rules all apply (docstrings, no em dashes, no AI attribution, tests offline).
- Python 3.14, FastAPI, SQLModel, SQLite; React 19, TypeScript strict, Mantine, Biome 2.6.
- Tests stay green at every commit; the existing tests are the safety net for R2 and R3.
- New dependencies agreed here: `alembic` (backend), `pydantic-settings` (backend, ai-service).
  No other new dependency without asking.

## Approaches (decided)
| Id | Decision | Chosen | Rejected and why |
|---|---|---|---|
| A | Existing data | Alembic: baseline migration plus one migration per data change | Startup conversion script (throwaway, 3.5 needs migrations anyway); wipe and reseed (loses local data) |
| B | Speaker label in the AI prompt | AI service receives the `SpeakerRole` enum and renders the Hebrew label in its prompts module | Backend sends Hebrew (display text crosses the contract); English to the model (mixed-language prompt, may change answers) |
| C | Backend and AI service contract | Shared `contracts/` package now, installed by both as a path dependency | One copy per side plus a drift test (the same models would be touched twice) |
| D | Old job rows | Migration converts old results and event data to the new shapes | Delete old finished jobs (loses Ask history) |
| E | Event data | One Pydantic model per event type, a union discriminated by `type` | `TypedDict` per type (no runtime validation, no OpenAPI) |
| F | Runtime values in the frontend | `npm run gen:api` also writes `src/api/generated.ts` (enum value lists, field limits) from `openapi.json` | Hand copies plus a drift test |
| G | Imports after splitting files | Callers import from the submodule (`app.models.job`); package `__init__.py` files stay empty | Re-exporting facade (a second place that lists everything) |
| H | Settings | `pydantic-settings`, one `Settings` class per service, provided through a dependency | Keep scattered `os.getenv` |
| I | Lint strictness | Rules apply to app code; tests are exempt from magic numbers, `assert` and complexity rules | Same rules on tests (asserts and literal expectations are the point of a test) |
| J | Delivery | Merge PR #21 first, then 4 stacked branches and PRs, merged oldest first | One big PR |
| K | Tracking | R1 to R4 added to `docs/progress.json` and `docs/plan.md` before 3.5; decisions logged in `docs/decisions.md` | |

## Delivery
1. PR #21 (3.4 onto `main`) is merged first; answer the owner's 3 review comments on it with
   "fixed in R1" once R1 is open.
2. Branches, each from the previous one: `refactor/r1-contract`, `refactor/r2-structure`,
   `refactor/r3-cleanup`, `refactor/r4-guards`. PR titles start with `[MAIN] - `.
3. Tracker ids `R1` to `R4`, placed after 3.4 in `docs/progress.json`.

## R1: contract
Changes data and the wire format. Everything else in R1 is in service of these.

1. **`contracts/` package** at the repo root (`kitzur-contracts`, its own `pyproject.toml`, tests,
   ruff config). Holds what crosses the backend to AI service boundary:
   - enums: `SpeakerRole` (`lecturer`, `student`, `unknown`), `FailureCode` (`provider`,
     `validation`), `AnswerMode` (`lecture`, `general`);
   - limits: `QUESTION_MAX`, `MAX_CITATIONS`, `QUOTE_MAX`, `SEGMENT_REF_MAX`, `SEGMENT_TEXT_MAX`,
     `MAX_SEGMENTS`, and the quote normalization (`QUOTE_TRIM`, normalize, clip) used by both sides;
   - request models and the NDJSON stream event models (today in `ai-service/app/schemas.py`).
   Both services depend on it with `uv` path sources. Compose build contexts move to the repo root
   (`context: .`, `dockerfile: backend/Dockerfile`), with a root `.dockerignore` that keeps each image
   to its own service plus `contracts/`. CI installs and tests `contracts/` as a fourth job.
   `backend/app/ai_client.py` and `pipelines.py` import the models and limits; their copies go.
2. **Backend enums**: `JobEventType`, `FailureReason` (`timeout`, `ai_unavailable`,
   `ai_bad_output`, `invalid_citation`, `crash`, `lease_expired`, `max_attempts`). `JobEvent.type`
   is a `JobEventType` column; `JobError.reason` is a `FailureReason`.
3. **Typed event data (E)**: a model per event type (`Queued`, `AttemptStarted`,
   `SegmentsRetrieved`, `AIRequestSent`, `CharsReceived`, `ValidatorRetried`, `RetryScheduled`,
   `LeaseExpired`, `AnswerSaved`, `Failed`). `queue` and `Context.event` take a model, not
   `type_` plus `**facts`. The SSE wire format keeps `id:` = `seq` and `event:` = the type name;
   the `data:` body is the typed public event and appears in OpenAPI (register it as the documented
   response of `/jobs/{id}/events`).
4. **Typed job input and result**: `GeneralAnswerInput`/`GeneralAnswerResult`,
   `AskLectureInput`/`AskLectureResult` (with `CitationPublic`). `JobPublic` is a union
   discriminated by `kind`, so OpenAPI and `schema.d.ts` carry the exact shapes. Pipelines return
   result models; `PipelineResult.result` is a model, serialized once in `queue.complete`.
5. **Typed segments**: `Lecture.segments` is read and written as `list[Segment]` (a SQLAlchemy
   `TypeDecorator` over JSON that validates on read and dumps on write). No `seg["text"]` anywhere.
6. **Speaker values (B)**: `Speaker` becomes `SpeakerRole` from `contracts`, values in English.
   The AI service renders `[S1 | 12:30 | מרצה]` from the role in its prompts module. The frontend
   maps role to `lectures.speakers.*` keys through the generated type.
7. **Alembic (A, D)**:
   - `backend/migrations/`, `render_as_batch=True` (SQLite).
   - `0001_baseline`: today's schema exactly, including the `segment_fts` virtual table (created with
     `op.execute`).
   - `0002_r1_contract`: rewrites speaker values inside `lecture.segments`, inside old Ask
     results' citations and anywhere else they are stored; converts old job results and event
     data to the new shapes (D); fails loudly on a row it cannot convert instead of skipping it.
   - Startup: a database that has tables but no `alembic_version` (every existing one) is stamped
     at `0001` and then upgraded; a new database is upgraded from zero. `create_all` is removed.
     The FTS backfill in `ensure_search_index` stays as a startup step (it indexes lectures added
     before 3.4) but no longer creates the table.
   - Tests: one test upgrades a copy of a pre-R1 fixture database (committed, synthetic data only)
     and checks every converted value; one test checks `upgrade head` on an empty database matches
     the SQLModel metadata (no drift between models and migrations).
8. **Frontend contract (F)**: `scripts/gen-constants.ts` (run by `npm run gen:api` after
   `openapi-typescript`) writes `src/api/generated.ts`: one `as const` array per enum and one
   limits object per schema with `maxLength` / `maximum`. `config/constants.ts` drops `FIELD_LIMITS`,
   `TASK_KINDS`, `TASK_STATUSES`, `MATERIAL_KINDS` and imports or re-orders the generated values
   (display order stays a frontend decision). `useAskLecture.ts`, `AskAnswerCard.tsx`,
   `JobProgressCard.tsx` and `api/types.ts` (`parseAskResult`, `isCitation`) switch to the
   generated types; the hand guards go.

R1 done when: every item above, the migration tests pass, an old `app.db` copy upgrades in a real
`docker compose up` and the Ask history, a cited answer and a deep link still work in the browser.

## R2: structure
No behavior change. Moves code; the existing tests must pass unchanged except for import paths.

- Scope (owner, 2026-12-13, option A): split only what breaks a rule, measured on the R1 branch.
  Backend `models/`, `queue/`, `search/`, `pipelines/` packages; `importers/common.py` by concern;
  `ai-service/app/` into `settings.py`, `offline.py`, `agents/general.py`, `agents/lecture.py`,
  `streams.py` (it mixes concerns; the prompts module itself is R3); frontend `LecturePage.tsx` and
  `DeskPage.tsx` to one component per file with helpers in `lib/`; backend test files over 400
  lines split by behavior. `useAskLecture.ts`, `QuestionCard.tsx`, `HomeRedirect.tsx` and
  `CourseLayout.tsx` already meet every limit and stay as they are.
- Imports follow G (no re-exporting `__init__`).
- Shared FastAPI pieces (review 2.5, 2.6): typed dependencies `EngineDep`, `QueueSettingsDep`,
  `ClockDep`, `WorkersDep`; `RequireAI` dependency for the health check; exception handlers
  registered once for `QueueFull` (429 with `Retry-After`), `JobActive` (409) and
  `AIServiceUnavailable` (503).

R2 done when: no file over its limit (checked by the script R4 adds, run by hand here), all
tests pass, the app runs in Compose.

## R3: cleanup
Behavior stays the same; text of error messages may be normalized.

- Magic numbers (1.5): named constants with a why, per service. Field limits defined once per
  resource and used by Base and Update. CSS: spacing, size and radius tokens in `tokens.css`; raw
  `px` only inside `tokens.css`. `skeletonRows` and icon sizes become named constants.
- Magic strings left after R1 (1.1): `OFFLINE_MODEL`, `OPENROUTER_PREFIX`, reasoning effort, stream
  chunk size, `SEGMENT_REF_PREFIX`, URL search params (`SEARCH_PARAMS` used by `ROUTES` and by the
  readers), `Retry-After` seconds, status and kind comparisons in the frontend against generated
  constants.
- Prompts and canned texts (3.1): every Hebrew prompt and offline answer in `prompts.py`; the
  excerpt line format defined once and used by the prompt text, the builder and the offline parser.
- Errors (2.3, 3.3): one errors module per service; `fastapi.status` everywhere.
- `assert` (2.1): typed exceptions or non-optional types.
- Settings (H, 2.8): `pydantic-settings` `Settings` per service; no `os.getenv` outside it.
- Raw SQL (2.4): SQLAlchemy `table()` / `column()` for `segment_fts`, one scope builder.
- Stop words (2.7): `search/stop_words.txt`, loaded once.
- `OUTPUT_RETRIES_EXHAUSTED` (3.4): use an exception attribute if pydantic-ai exposes one; otherwise
  keep the text match with a test that fails when the library's message changes.
- App version (3.5) from package metadata.
- Frontend (4.2 to 4.6): type guards instead of `as` casts from `Select`; one typed multipart helper
  in `api/client.ts`; inline styles to CSS classes or Mantine props.

Scope additions (owner, 2026-12-14), found by a dry run of the R4 rules on the R2 branch:
- `PLR0913` (more than 5 arguments): ignored in `app/routers/**`, because FastAPI declares
  dependencies as arguments. Logic code is fixed instead: queue functions take small frozen
  dataclasses (`QueueContext`, `JobRequest`, `Failure`, `SweepPolicy`); `search_segments` loses its
  tuning arguments, which become named constants.
- `C901` (complexity over 10): `search_segments` and the AI service's `lecture_answer_events` are
  split into named helpers.
- Frontend numbers: `api/errors.ts` uses named HTTP status constants; `config/constants.ts` is
  exempt from `noMagicNumbers`, because it is the one file where numbers are defined.
- Deferred from R2: the three duplicate `engine` test fixtures go to `conftest.py`, and the unused
  `PipelineResult.on_commit` (with the `complete` callback that only it fed) is removed.
- R4 runs right after R3 in the same session, as its own stacked PR (owner, 2026-12-14).

R3 done when: a manual run of the R4 rules shows zero violations, all tests pass, every screen
looks the same in a browser at desktop and phone width.

## R4: guards
- Ruff (backend, ai-service, contracts): add `PLR2004`, `PLR0913`, `C901` (`max-complexity = 10`),
  `S101`, `ERA`; per-file ignores for `tests/**` on `PLR2004`, `S101`, `C901`.
- Biome: `style/noMagicNumbers` and `complexity/noExcessiveLinesPerFile` (300; 200 for `*.tsx`) on
  `src/`, overrides off for `tests/` and `e2e/`.
- `scripts/check_file_length.py` (Python: 300, tests 400) in CI next to `check_no_em_dash.py`.
- Break-it check per rule: add one violation, see CI or lint fail, remove it. Listed in the README
  guard table.
- `AGENTS.md`: the commands section lists the new checks.

R4 done when: all gates are on in CI and green, each break-it check recorded.

## Left to the builder
- Exact model and module names beyond those listed, as long as the code standards hold.
- How the SSE event model is registered in OpenAPI.
- The shape of the pre-R1 fixture database (synthetic, small, every stored speaker and event type).
- Order of commits inside a stage.

## Calls made by the designer (not discussed with the owner)
- Tracker ids `R1` to `R4`; branch names `refactor/r<N>-<topic>`.
- Existing databases are stamped at the baseline on first start, then upgraded.
- The FTS backfill stays as a startup step; the table itself moves into the baseline migration.
- Tests exempt from magic number, `assert` and complexity rules; test files get a 400-line limit.
- `contracts/` gets its own CI job.
