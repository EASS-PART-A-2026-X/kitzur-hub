# Lecture Analysis Speed and Kitzur Summaries Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lecture analysis runs its independent AI calls concurrently and writes Kitzur-style
summaries (what, why, how, example, flow, glossary), with 6 to 10 cards and a lanes loader.

**Architecture:** Contracts get new summary models and two summary calls (chunk sections, then
overview and glossary). The backend runs radar, tasks and the chunk calls in threads (at most 4
chunk calls at once), then cards alongside the overview call. The frontend derives each lane from
its own events and renders the summary as one card per topic.

**Tech Stack:** FastAPI, SQLModel, Alembic, Pydantic AI, `concurrent.futures`, React 19, Mantine,
TanStack Query, i18next, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-lecture-analysis-speed-design.md`

## Global Constraints

- Root `AGENTS.md` hard rules and code standards apply: no em dashes, docstrings/JSDoc everywhere,
  no magic strings or numbers, typed models across boundaries, files <= 300 lines (components
  <= 200, tests <= 400), one exported component per file, no inline styles, prompts only in
  `ai-service/app/lecture_prompts.py`, labels only in `he*.ts` locale files.
- Tests never touch the network; `AI_MODEL=test` must produce the full new shape offline.
- Stage id `3.10d`, branch `ex3/3.10d-lecture-analysis-speed`, one PR. Owner commits unless asked.
- Do not touch `CourseSidebar`, routes, theme, `TasksPage`, `AddLectureModal` (sibling sessions).
- Limits: `SUMMARY_SECTIONS_MAX = 30`, `SUMMARY_WHAT_MAX = 800`, `SUMMARY_WHY_MAX = 800`,
  `SUMMARY_HOW_MAX = 12` items of `SUMMARY_HOW_ITEM_MAX = 400`, example fields 600 each,
  `SUMMARY_FLOW_STEPS_MIN = 2`, `SUMMARY_FLOW_STEPS_MAX = 8`, `SUMMARY_FLOW_STEP_MAX = 60`,
  `SUMMARY_FLOW_LABEL_MAX = 120`, `GLOSSARY_TERMS_MAX = 40`, `GLOSSARY_TERM_MAX = 80`,
  `GLOSSARY_DEFINITION_MAX = 400`, `LECTURE_CARDS_MIN = 6`, `LECTURE_CARDS_MAX = 10`,
  `SUMMARY_PARALLEL_CALLS = 4`.
- No fake progress: every number or fill level shown comes from a stored event.

## Review Focus

1. A chunk call fails while others run: the job fails with today's `JobError` mapping and no
   partial analysis is saved. Test in Task 4.
2. A chunk returns a `segment_index` outside its chunk: the section is placed at the chunk's first
   segment, never dropped and never retried. Test in Task 4.
3. A lecture analyzed before this change (old summary deleted by the migration): the Summary tab
   still shows radar, cards and tasks plus a re-analyze note. Test in Task 6 (e2e).
4. Events from parallel threads: sequence numbers stay unique and ordered. Test in Task 4.
5. Very short lecture (one chunk) and no radar candidates: still one chunk call, one overview call,
   cards start without waiting on radar. Test in Task 4.

---

### Task 0: Baseline timing (before any code change)

- [ ] **Step 1:** Claim the stage: `python3 scripts/progress.py 3.10d in_progress --agent claude`
  (add the row to `docs/plan.md` and `docs/progress.json` via `progress.py sync` if needed), and
  create branch `ex3/3.10d-lecture-analysis-speed` from the current worktree branch.
- [ ] **Step 2:** If a key works, run the stack with the main checkout's `.env`
  (`docker compose --env-file /Users/gitam/Documents/Gitam/KitzurHub/.env up --build --wait`,
  never printing the file), analyze one fixed long lecture (EASS lecture 1) and record wall time
  from `attempt_started` to `lecture_analyzed` in the job events. Note model id and time in the
  scratchpad. If no key works, record that and skip Task 8's live timing.

### Task 1: Contracts

**Files:**
- Create: `contracts/kitzur_contracts/lecture_summary.py`
- Modify: `contracts/kitzur_contracts/lecture_analysis.py` (remove summary models),
  `contracts/kitzur_contracts/lecture_stream.py`, `contracts/kitzur_contracts/limits.py`,
  `contracts/kitzur_contracts/enums.py`
- Test: `contracts/tests/test_lecture_summary.py`, update `contracts/tests/test_lecture_analysis.py`

**Interfaces (Produces):**
- `SummaryExample(problem: str = "", solution: str = "", takeaway: str = "")`, validator: at
  least one non-empty.
- `SummaryFlow(label: str = "", steps: list[str])` with 2 to 8 steps.
- `SummarySectionDraft(title, what, why, how: list[str], example: SummaryExample | None = None,
  flow: SummaryFlow | None = None, segment_index: int)`; `SummarySection(SummarySectionDraft)`
  adds `start_sec: float`.
- `GlossaryTerm(term, definition)`.
- `ChunkSectionsDraft(sections: list[SummarySectionDraft])` (1 to `SUMMARY_SECTIONS_MAX`).
- `SummaryOverviewDraft(overview: str, glossary: list[GlossaryTerm] = [])`.
- `LectureSummaryDraft(overview, sections, glossary)`.
- `CardSummarySection(title, what, segment_index)`.
- `lecture_stream`: `LectureSummaryRequest(course_name, lecture_title, segments)` (segments
  required, `chunk_summaries` removed), `LectureSummaryResult(sections: ChunkSectionsDraft)`;
  new `SummaryOverviewRequest(course_name, lecture_title, sections: list[SummarySectionDraft])`,
  `SummaryOverviewResult(overview: SummaryOverviewDraft)`, `SummaryOverviewStreamEvent`;
  `PracticeCardsRequest.summary` replaced by `sections: list[CardSummarySection]`.
- `AnswerMode.LECTURE_SUMMARY_OVERVIEW = "lecture_summary_overview"`.

- [ ] **Step 1:** Write tests: `test_section_requires_what_why_how`,
  `test_example_needs_one_field`, `test_flow_needs_two_steps` (1 step raises, 9 raise),
  `test_summary_has_glossary_default_empty`, `test_summary_request_requires_segments`,
  `test_cards_request_takes_compact_sections`. Run `scripts/check_all.sh contracts`: FAIL.
- [ ] **Step 2:** Implement models and limits (values from Global Constraints, each with a
  one-line why). Update every import of the moved summary models.
- [ ] **Step 3:** `scripts/check_all.sh contracts` passes.

### Task 2: AI service

**Files:**
- Modify: `ai-service/app/lecture_prompts.py`, `ai-service/app/agents/lecture_summary.py`,
  `ai-service/app/lecture_streams.py`, `ai-service/app/main.py`, `ai-service/app/offline_lecture.py`,
  `ai-service/app/settings.py`
- Create: `ai-service/app/agents/lecture_overview.py`
- Test: `ai-service/tests/test_lecture_summary.py`, `ai-service/tests/test_lecture_overview.py`,
  `ai-service/tests/test_lecture_cards.py`

**Interfaces:**
- Consumes: Task 1 models.
- Produces: `POST /lecture/summary` streams `LectureSummaryResult` (chunk sections);
  `POST /lecture/summary/overview` streams `SummaryOverviewResult`; `/lecture/cards` accepts the
  compact sections.

- [ ] **Step 1:** Tests (offline model): `test_summary_returns_kitzur_sections` (every section has
  what, why, how; `segment_index` in the request), `test_summary_has_no_quote_retry` (no
  `ValidatorRetry` event on a run), `test_overview_returns_overview_and_glossary`,
  `test_cards_request_uses_compact_sections`, `test_offline_cards_meet_new_minimum` (>= 6). FAIL.
- [ ] **Step 2:** `SUMMARY_INSTRUCTIONS` rewritten after Kitzur (`kitzur/lib/transcript.js`
  system prompt, `kitzur/lib/strong/prompts.js` map rules): a student who missed the lecture learns
  it from the sections; numbers, formulas and names exact with context; real lecture examples go
  into `example`; transliterated technical terms back to English spelling; ignore filler; the chunk
  may start or end mid-topic; `segment_index` is where the topic starts; Hebrew output, JSON only.
  New `OVERVIEW_INSTRUCTIONS`: overview paragraph over all sections plus glossary of terms the
  sections use. Card prompt reads `{LECTURE_CARDS_MIN}`..`{LECTURE_CARDS_MAX}` (now 6..10).
- [ ] **Step 3:** Summary agent: output `ChunkSectionsDraft`, no output validator, no grounding
  deps. Overview agent mirrors it with `SummaryOverviewDraft`. `LECTURE_OVERVIEW_MAX_TOKENS`
  constant; `LECTURE_CARDS_MAX_TOKENS` raised to fit 10 cards (one-line why each).
- [ ] **Step 4:** Offline builders: `offline_summary(request) -> ChunkSectionsDraft` (one section
  per bucket of segments, what/why/how from the segment texts, example on the first section, flow
  when a bucket has >= 2 segments), `offline_overview(request) -> SummaryOverviewDraft`, offline
  cards produce `LECTURE_CARDS_MIN` cards.
- [ ] **Step 5:** `scripts/check_all.sh ai-service` passes.

### Task 3: Backend storage, migration and seed

**Files:**
- Modify: `backend/app/models/lecture_analysis.py` (add `glossary` JSON column, public model adds
  `glossary`), `backend/app/pipelines/lecture_analysis/save.py`,
  `backend/app/seed_data/algorithms1/alg-lecture-01.analysis.json`
- Create: `backend/migrations/versions/0009_kitzur_summaries.py`
- Test: `backend/tests/test_migrations*.py` (existing migration test file), `backend/tests/test_lecture_analysis_routes.py`

- [ ] **Step 1:** Tests: `test_0009_drops_old_summaries_keeps_radar_and_cards` (seed an old-shape
  row, upgrade, summary gone, radar and cards rows intact, `glossary` column exists),
  `test_analysis_route_returns_glossary`. FAIL.
- [ ] **Step 2:** Migration `0009`: add `glossary` JSON column (server default `[]`), delete all
  `lecture_summary` rows. Downgrade drops the column.
- [ ] **Step 3:** Rewrite the seed summary in the new shape by hand (real content from the seeded
  synthetic lecture, Hebrew, with example and flow on at least one section and a glossary).
- [ ] **Step 4:** `scripts/check_all.sh backend` (expect pipeline tests to still fail until Task 4;
  only this task's tests must pass here).

### Task 4: Backend concurrent pipeline

**Files:**
- Modify: `backend/app/pipelines/registry.py` (`Context` gets a `threading.Lock` field,
  `field(default_factory=Lock, compare=False, repr=False)`, held inside `event`),
  `backend/app/pipelines/lecture_analysis/pipeline.py`, `summary.py`, `cards.py`, `grounding.py`,
  `backend/app/ai_lecture.py`, `backend/app/events_lecture.py`
- Create: `backend/app/pipelines/lecture_analysis/parallel.py`
- Test: `backend/tests/test_lecture_analysis_pipeline.py`, `backend/tests/test_lecture_parallel.py`,
  `backend/tests/lecture_analysis_helpers.py`

**Interfaces:**
- Produces:
  - `run_all[T](calls: Sequence[Callable[[], T]], workers: int) -> list[T]` in `parallel.py`:
    results in input order; on the first exception, cancels calls not started, waits for running
    ones, re-raises that exception.
  - `with_client[T](ctx: Context, call: Callable[[AIClient], T]) -> Callable[[], T]`: opens and
    closes its own `AIClient` per thread.
  - `summarize_sections(ctx, lecture) -> list[SummarySectionDraft]` (chunk calls via `run_all`
    with `SUMMARY_PARALLEL_CALLS`, sections in chunk order, each placed by `place_sections`).
  - `place_sections(chunk: list[TranscriptSegmentInput], sections) -> list[SummarySectionDraft]`
    in `grounding.py`: unknown `segment_index` becomes the chunk's first index.
  - `write_overview(ctx, ai, lecture, sections) -> SummaryOverviewDraft`.
  - `write_cards(ctx, ai, lecture, sections: list[SummarySectionDraft], hits)` sends
    `CardSummarySection`s.
  - `AIClient.stream_summary_overview(body)` on path `/lecture/summary/overview`.
  - Events: `ChunkStarted(index, total)` (`chunk_started`); `RadarScanned.candidate_marks` and
    `RadarClassified.hit_marks`: `list[float]` in [0, 1], each `segment.start_sec / lecture end`,
    capped at `RADAR_CANDIDATES_MAX` / `RADAR_HITS_MAX`.
- Flow in `analyze_lecture`: submit radar and tasks (each `with_client`) to a 2-worker pool;
  run `summarize_sections` in the job thread; wait for radar; then `run_all` of `write_overview`
  and `write_cards`; wait for tasks; build `LectureSummaryDraft(overview, sections, glossary)`;
  the same `AIServiceUnavailable`/`AIServiceBadOutput` to `JobError` mapping wraps all of it.

- [ ] **Step 1:** Tests: `test_run_all_keeps_order`, `test_run_all_reraises_first_error_and_skips_pending`,
  `test_context_event_is_thread_safe` (8 threads x 20 events, sequence numbers unique and
  contiguous), `test_place_sections_clamps_unknown_index`,
  `test_chunk_calls_run_at_most_four_at_once` (fake client counts concurrent calls with a barrier),
  `test_cards_do_not_wait_for_overview` (fake overview call blocks until cards start),
  `test_one_chunk_lecture_without_radar_candidates`, `test_chunk_failure_fails_job_without_saving`,
  `test_events_include_chunk_started_and_marks`. FAIL.
- [ ] **Step 2:** Implement per Interfaces. Developer notes on why the lock exists and why cards
  skip the overview.
- [ ] **Step 3:** `scripts/check_all.sh backend` passes.

### Task 5: Evals replay and recordings

**Files:**
- Modify: `evals/transport.py`, `evals/messages.py`, `evals/README.md`,
  `evals/recordings/radar/*.json` (re-recorded only)
- Test: existing evals transport tests (find with `grep -rl ReplayTransport scripts/tests evals`)

- [ ] **Step 1:** Test `test_replay_matches_by_request_not_order` (two recorded calls on the same
  path with different bodies, sent in reverse order, each gets its own reply) and
  `test_replay_reports_unknown_request`. FAIL.
- [ ] **Step 2:** `ReplayTransport` picks the first unused recorded call with the same method,
  path and request body; recordings store the request body (add it on record if missing).
- [ ] **Step 3:** Re-record: `scripts/run_evals.sh --mode live --model <the .env AI_MODEL> --record`
  for the radar suite only (check `--help` for a suite flag). No key: stop and report; never
  hand-edit recorded replies.
- [ ] **Step 4:** `scripts/check_all.sh` evals part passes offline.

### Task 6: Frontend

**Files:**
- Regenerate: `frontend/src/api/schema.d.ts` (project codegen script, see `frontend/package.json`)
- Modify: `frontend/src/lib/lectureLoader.ts`, `frontend/src/components/lecture/LectureAnalysisLoader.tsx`,
  `LectureAnalysisPanel.tsx`, `LectureSummaryView.tsx`, `frontend/src/i18n/locales/he.lectureAnalysis.ts`,
  `frontend/src/config/constants.ts`, the loader CSS file
- Create (components, one each): `LoaderLane.tsx`, `RadarScope.tsx`, `RadarStrip.tsx`,
  `TasksReadIcon.tsx`, `CardDeck.tsx`, `SummarySectionCard.tsx`, `SummaryExampleBlock.tsx`,
  `SummaryFlowSteps.tsx`, `SummaryGlossary.tsx`, `SummaryFormatNote.tsx`
- Delete if unused afterwards: `LectureLoaderStageView.tsx`
- Test: `frontend/src/lib/lectureLoader.test.ts`, component tests next to existing ones,
  `frontend/e2e/lecture-analysis.spec.ts`, `frontend/e2e/ui-states.spec.ts`

**Interfaces:**
- `deriveLoaderState(progress)` returns per-lane state, each lane independent:
  `radar {status, candidateMarks: number[], hitMarks: number[], hits: number | null}`,
  `summary {status, chunks: {index, status}[], writingOverview: boolean}`,
  `tasks {status, found: number | null}`, `cards {status, waitingOn: LoaderStage[], made: number | null}`.
  A lane is active on its own `ai_request_sent` mode (or `chunk_started`), done on its own done
  event (`radar_classified`, all chunks summarized plus overview `ai_request_sent` seen for summary
  sections, `tasks_extracted`, `lecture_analyzed` for cards). No `chars` anywhere.

- [ ] **Step 1:** Regenerate schema. Write reducer tests: `lanes run concurrently`,
  `chunks complete out of order`, `cards wait lists missing steps`, `no chars field`. Component
  tests: summary card closed shows what and badges, open shows why/how/example/flow; glossary
  renders; old summary (null) with radar shows the format note. FAIL.
- [ ] **Step 2:** Reducer and lanes UI per the approved mockup (`loader-v2`): radar scope with
  conic sweep and blips, strip of grey candidate ticks and gold hit ticks; summary lane reuses
  `LiquidVessel` (running vessels hold a steady mid wave, full when done) labelled with chunk
  start time; tasks page icon with reading line and a found count; card deck dealing and made
  count. All motion off under `prefers-reduced-motion`. Remove `kh-ll-live-chars`, its CSS and
  the `charsCount`/`charsShort` keys.
- [ ] **Step 3:** Summary view per approved option B: overview, then `SummarySectionCard` per
  section (closed: timestamp jump, title, what, badges; open: why with accent rule, numbered how,
  example block, flow chips), then glossary. `LectureAnalysisPanel` shows radar, cards and tasks
  plus `SummaryFormatNote` with the Analyze action when `summary` is null but other analysis exists.
- [ ] **Step 4:** e2e: update `lecture-analysis.spec.ts` for the new summary; add to
  `ui-states.spec.ts` the parallel loader state and the old-summary note. Run
  `scripts/check_all.sh frontend` and `scripts/check_all.sh e2e`: pass.
- [ ] **Step 5:** Browser check at desktop and phone width (`AI_MODEL=test` stack with
  `OFFLINE_STREAM_DELAY_MS` so the loader is visible).

### Task 7: Docs and tracker

- [ ] Append decisions to `docs/decisions.md` (Kitzur summary shape and no quote check; parallel
  pipeline with 4 chunk calls and cards beside the overview; 6 to 10 cards; lanes loader without
  chars and steady running vessels; old summaries deleted with a re-analyze note; replay matches by
  request). Update `docs/plan.md` row 3.10d, README API list (`/lecture/summary/overview`).

### Task 8: Verification

- [ ] `scripts/check_all.sh` and `scripts/check_all.sh e2e` pass; quote the last lines.
- [ ] Live timing on the same lecture and model as Task 0; report before and after.
- [ ] `python3 scripts/progress.py 3.10d done --note "..."`. Do not commit or push unless asked.
