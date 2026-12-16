# Kitzur Hub

A study hub for one university course: import lecture transcripts, track deadlines, and (from EX3) get Hebrew summaries, practice questions and an exam-readiness report.

EASS course project, HIT, semester A 2026-27. Repository: `EASS-PART-A-2026-X/kitzur-hub`.

<!-- progress:start -->
[![progress](https://img.shields.io/badge/progress-98%25%20%2839%2F40%29-2f9e44)](docs/progress.html) EX1 6/6 · EX2 10/10 · EX3 23/24 · next: 3.14 Release: clean checkout, rc tag, AI-use note, English video, v1.0.0
<!-- progress:end -->

> **Status: EX3 in progress.** Three services run in Compose; the AI features arrive stage by stage.

## Product sketch

**Purpose.** A student's course knowledge is scattered across hours of Zoom recordings, a syllabus PDF and old exams, so it is hard to know what is left to do and what the exam actually weighs.

**Operational principle.** After I import a course's lecture transcripts and past exams, I can ask questions and get cited Hebrew answers that jump straight to the lecturer's exact timestamp ("your lecturer, searchable"), extract the course's exam template, generate and take a timed mock exam in the lecturer's style with solver-checked keys, and track what to study next, with everything still there tomorrow.

**User stories.**

1. As a student, I can ask a question over my lecture transcripts and get a cited Hebrew answer (with timestamp links into the transcript), or a clearly labelled general answer when the lectures did not cover it.
2. As a student, I can upload past exams to build a course exam template and take a timed mock exam in the lecturer's style with deterministic grading and rubric self-checks.
3. As a student, I can drop a lecture transcript to get a Hebrew summary, practice questions and "this will be on the exam" hints linked to timestamps, and track deadlines and readiness.

**Data (EX1).**

| Record  | Fields (type, limit)                                                                                                                                                               |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Course  | name (str, 1-80), code (str, 1-20), semester (str, 1-20), exam_date (date, optional)                                                                                               |
| Lecture | title (str, 1-200), held_on (date, optional), source_format (md/json/vtt/txt), segments (list of {start_sec, end_sec, speaker, text 1-5000}), duration_sec, sha256                 |
| Task    | title (str, 1-200), kind (hw/exam/project/quiz/other), due_at (local datetime, optional), weight_pct (0-100, optional), status (todo/doing/done), origin (manual/syllabus/lecture) |

**AI service (EX3).** Turns messy Hebrew course text into validated, structured study data: cited lecture answers (plus labelled general fallbacks), exam templates, pattern-variant mock exams, and lecture summaries with exam-hint radar items.

**Data flow.**

```text
browser -> frontend (React, :8501) -> backend (FastAPI, :8000) -> SQLite (backend only)
                                              \-> ai-service (Pydantic AI, :8001, called only by the backend)
```

## Run

Requirements: Docker Desktop. For local development also [uv](https://docs.astral.sh/uv/) (installs Python 3.14 itself) and Node.js 22.

### With Docker Compose (recommended)

```bash
docker compose up --build --wait     # all three services healthy
open http://localhost:8501           # the app; the API is also on http://localhost:8000
```

- **Data** lives in the `backend-data` volume. `docker compose down` keeps it; `docker compose down -v` deletes it, and the seed runs again on the next start.
- **Ports** can be changed with `FRONTEND_PORT` and `BACKEND_PORT` (see `.env.example`).
- **Backup and restore:** `scripts/backup_db.sh backup` writes a consistent copy of the live database to `backups/` (SQLite's online backup, so nothing in the WAL is lost) and prints its path; `scripts/backup_db.sh restore backups/<file>.db` checks that the file is a SQLite database, asks for `yes`, saves the current database to `backups/` first, stops the backend, puts the copy back (always starting the backend again, even when the copy fails) and waits until `/health` answers. Backups are never committed (`*.db` is ignored).
- **How the browser reaches the API:** nginx in the frontend container serves the app and forwards `/api/*` to the backend, so the browser only ever talks to one origin (no CORS).

### Locally (three terminals)

```bash
cd ai-service && uv sync && uv run fastapi dev --port 8001   # AI service (AI_MODEL=test by default)
cd backend && uv sync && uv run fastapi dev    # API on http://localhost:8000, docs at /docs
cd frontend && npm ci && npm run dev           # app on http://localhost:5173 (proxies /api to :8000)
```

The database is created at `backend/data/app.db` and seeded on first start with the EASS course itself: its first two real lectures (anonymized), 15 practice questions (12 on the lectures and 3 course-level showcase questions that use every stimulus kind and answer type) and its four deadlines. It also gets a fully synthetic "אלגוריתמים 1 (דמו)" course (`backend/app/seed_data/algorithms1/`): three short Hebrew lectures (dynamic programming and knapsack, graphs and MST, Huffman and KMP), one synthetic past exam (2026, semester B, moed A) and its confirmed exam template, so the template page works without uploading anything. No real exam text is used.

### Backend container alone

```bash
cd backend
docker build -t kitzur-hub-backend .
docker run -d --name backend -p 127.0.0.1:8000:8000 -v backend-data:/app/data kitzur-hub-backend
```

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./data/app.db` (Docker: `sqlite:////app/data/app.db`) | SQLAlchemy URL of the database |
| `BACKEND_PORT` | `8000` | Host port of the API in Compose |
| `FRONTEND_PORT` | `8501` | Host port of the app in Compose |
| `BACKEND_URL` | `http://localhost:8000` | Where the Vite dev server proxies `/api` (local development only) |
| `AI_SERVICE_URL` | `http://localhost:8001` (Compose: `http://ai-service:8001`) | Where the backend reaches the AI service |
| `AI_MODEL` | `test` | Model of the AI service. `test` = TestModel (no key, no network); a real run uses e.g. `openrouter:meta/muse-ember-1.1` |
| `OPENROUTER_API_KEY` | empty | Only for a real OpenRouter model; keep it in the git-ignored `.env` |
| `JOB_WORKERS` | `2` | Number of background job worker threads in the backend |
| `JOB_QUEUE_MAX` | `20` | Maximum queued jobs before `POST` returns `429` |
| `JOB_LEASE_SECONDS` | `60` | Seconds before an idle running job's lease expires |
| `JOB_MAX_ATTEMPTS` | `3` | Maximum attempts for retry-safe jobs before failing with `max_attempts` |
| `JOB_POLL_SECONDS` | `1.0` | Worker idle poll interval in seconds |
| `JOB_RECOVER_ON_STARTUP` | `true` | Immediately recover prior-boot running jobs on backend startup |

All settings are listed in [`.env.example`](.env.example). With the default `AI_MODEL=test` no secret is needed. The AI service has no published port: only the backend calls it.

## Test

### Backend
```bash
cd backend
uv run pytest                                 # each test uses its own temporary database
uv run ruff check . && uv run ruff format --check .
python3 ../scripts/check_no_em_dash.py        # repo style rule
```

### AI service
```bash
cd ai-service
uv run pytest                                 # fake models only; a real model request raises
uv run ruff check . && uv run ruff format --check .
```

### Frontend
```bash
cd frontend
npm ci
npm test                    # component tests: Vitest + Testing Library, backend mocked with MSW
npm run lint && npm run typecheck
```

### End to end (real browser, real backend)
```bash
cd frontend
npx playwright install chromium   # once
npm run e2e                       # starts a fresh backend (own SQLite file) and the dev server
```
`npm run e2e` replays the operational principle: create a course, drop `samples/lecture-03.transcript.md`, reload, open it and search it. It also adds, completes and deletes a task, and answers a graded practice question. To test a running stack instead (for example Docker Compose), set `E2E_BASE_URL=http://localhost:8501`.

### Continuous integration
[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and on pushes to `main`, with four parallel jobs:
**backend** and **ai-service** (locked `uv sync`, pytest, ruff), **frontend** (`npm ci`, Biome, typecheck, Vitest, build) and **style** (no em dashes).
It also fails when `frontend/openapi.json` or `src/api/schema.d.ts` is out of date with the backend code. CI uses no secrets and no real model (`AI_MODEL` stays `test`).
The Playwright end-to-end run and the Docker build are not in CI yet.

### Break it on purpose
Each guard below was removed once to confirm that a test fails without it.

| Guard | Test that fails |
|---|---|
| A write with no reply is "maybe saved", not "server down" (`api/errors.ts`) | `errors.test.tsx`, `tasks-tab.test.tsx` |
| Lists refresh after a write, even a failed one (`hooks/useTasks.ts`) | `tasks-tab.test.tsx` |
| Server validation errors appear on the form field (`hooks/useServerErrors.ts`) | `frame.test.tsx` |
| 404 and 422 are never retried (`app/queryClient.ts`) | `errors.test.tsx` |
| Deadlines use the Israeli calendar day (`lib/dates.ts`) | `dates.test.ts` |
| Mixed Hebrew/English text renders right to left (`lib/text.ts`) | `text.test.ts` |
| The server, not the client, grades answers (`routers/attempts.py`, `app/grading.py`) | `test_questions.py` |
| Practice never sends a key, explanation, model solution or rubric before submitting (`PartPublic` built from `PartFields` in `kitzur_contracts/questions.py`; moving `model_solution` back into `PartFields` was tried) | `test_questions.py` (`test_practice_never_shows_keys_or_solutions`), `contracts/tests/test_questions.py` (`test_public_part_strips_every_key`, `test_public_model_has_no_key_fields`) |
| Text outside the pairs of an edge list is an error, not ignored (`final_answers.py` `parse_edges`) | `test_grading.py` (`test_edge_list_rejects_text_outside_pairs`) |
| Typed numbers follow a strict decimal pattern, and direction marks are stripped (`final_answers.py` `match_number`, `match_final`) | `test_grading.py` (`test_number_rejects_what_is_not_a_finite_number`, `test_bidi_marks_are_ignored_in_every_format`) |
| Answers to unknown parts, of the wrong type or with unknown rubric items are a 422 with a code (`app/grading.py`, `app/grading_errors.py`) | `test_questions.py` (`test_server_rejects_answers_that_do_not_fit`, `test_rubric_ticks_are_checked`) |
| A grading 422 is shown on the part it names (`PartCard.tsx`, `api/errors.ts` `gradingProblemOf`) | `practice.test.tsx`, `question-card.test.tsx` |
| Only the best k parts count under `choose_k` (`app/grading.py`) | `test_grading.py` (`test_choose_k_caps_and_breaks_ties_by_order`), `test_questions.py` (`test_choose_k_counts_best_parts`) |
| Deleting a question copies its shared stimuli into the questions that use them (`question_build.py` `detach_dependents`) | `test_questions.py` (`test_shared_stimuli_resolve_in_practice`) |
| A part's grounding lecture must be in the question's course (`question_build.py` `build_question`) | `test_questions.py` (`test_lecture_must_belong_to_course`) |
| Hebrew in a formula renders without KaTeX warnings (`StimulusMath.tsx`, `strict` set to ignore) | `stimulus-math.test.tsx` |
| Mirrored PDF brackets are fixed (`materials.py`) | `test_materials.py` |
| A 4xx from the AI service is a contract break (502), not an outage (503) (`ai_client.py`) | `test_ai_client.py` |
| An AI stream without a result is rejected (`ai_client.py`) | `test_ai_client.py` |
| A route changed without re-exporting the schema (`scripts/export_openapi.py`) | CI step "OpenAPI schema matches the code" |
| Every pipeline step records its event (`pipelines.py`: dropping `chars_received`) | `test_pipelines.py`, `test_jobs.py` (exact sequence) |
| Lease fencing checks both `attempt` and `worker` (`queue/lease.py`) | `test_queue_transitions.py` (stale-worker same-name and other-name tests) |
| An unhandled pipeline crash fails the job without killing the worker (`worker.py`) | `test_worker.py` (`test_crash_fails_the_job_and_the_loop_survives`) |
| Startup recovers jobs left running by a prior boot (`main.py` lifespan) | `test_jobs.py` (`test_restart_recovers_unfinished_jobs`) |
| A failed model run ends the stream with an `error` event (`ai-service/app/main.py`) | `test_general_answer.py` |
| Hallucinated citation refs are rejected by the backend (`pipelines.py`) | `test_ask_lecture.py` (`test_hallucinated_citation_fails_the_job`) |
| SSE progress resets on a new attempt, 429 maps to `rate_limited`, deep link expands paging (`useAskLecture.ts`, `errors.ts`, `LectureView.tsx`) | `ask-lecture.test.tsx`, `errors.test.tsx`, `lectures.test.tsx` |
| An invented citation quote is dropped, and an answer left with none fails (`pipelines/citations.py`); the AI service retries it first (`ai-service/app/agents/lecture.py`) | `test_ask_lecture.py` (`test_answer_whose_only_quote_is_invented_is_rejected`), `test_lecture_answer.py` (`test_invented_quote_triggers_one_validator_retry`) |
| One active question per course, enforced by the server (`queue.py` `one_per_course`) | `test_ask_lecture.py` (`test_second_question_while_one_is_active_is_409`) |
| An empty general answer fails the job (`pipelines.py`) | `test_ask_lecture.py` (`test_empty_general_answer_fails_the_job`) |
| Only spent output retries are `validation`; other model faults are `provider` (`ai-service/app/main.py`) | `test_lecture_answer.py` (`test_filtered_or_garbled_response_is_a_provider_error`) |
| Short Hebrew words match whole words only, and the window centres on the rarest words (`search.py`) | `test_search.py` |
| SSE reopen waits double after each failure (`useAskLecture.ts`); a 409 shows "still in progress" (`AskPage.tsx`) | `ask-lecture.test.tsx` |
| Compose and the settings classes use the same environment names, and `EXAM_AI_MODEL` stays offline whenever `AI_MODEL=test` (`app/settings.py` in both services; removing the offline guard was tried) | `test_settings.py` (backend and AI service, including `test_resolved_exam_model_respects_offline_and_override`) |
| The search refactor keeps the same hits in the same order (`app/search/`) | `test_search_ranking.py` (digest of each golden query) |
| Prompt texts are unchanged byte for byte (`ai-service/app/prompts.py`) | `test_prompts.py` |
| A `Select` value that is not a known enum value is ignored (`lib/guards.ts`) | `guards.test.ts` |
| Ruff gates in app code: `PLR2004` magic numbers, `PLR0913` too many arguments, `C901` complexity over 10, `S101` assert, `ERA` commented-out code (tests exempt from `PLR2004`, `S101`, `C901`) | `ruff check` (a `y > 3` comparison in `app/messages.py` was flagged) |
| The three Python projects keep the same Ruff rules and version, and the repo scripts extend the backend's (`scripts/ruff.toml`) | `scripts/tests/test_tool_config.py` (dropping `ERA` from `contracts`, or a different locked Ruff, fails it) |
| Biome `noMagicNumbers` in app code (off in `config/constants.ts`, the generated `api/generated.ts`, `tests/` and `e2e/`) | `npm run lint` (`n * 42` in `lib/format.ts` was flagged; a number that names a `const` is allowed by design) |
| Biome file length: 300 lines, 200 for `.tsx` in `src/` | `npm run lint` (`PageTitle.tsx` padded past 200 lines was flagged) |
| File length limits in every service, tests included; only the generated files in `src/api` are skipped (`scripts/check_file_length.py`) | CI repo job (a 301-line file in `backend/app` exits 1); `test_generated_name_elsewhere_is_checked` |
| One entry point: CI runs only `scripts/check_all.sh`, every tool comes from a lock file | `test_tool_config.py` (`test_ci_runs_only_check_all`, `test_ci_has_no_unpinned_tools`) |
| Bare string comparisons, `case` labels and HTTP method strings in `src/` (Biome plugins in `biome-plugins/`) | `npm run lint` (`s === "done"` and `"POST"` in a new `lib` file were flagged) |
| No inline `style`/`styles` props and no raw `px` outside `tokens.css` (Biome `noInlineStyles` and plugins) | `npm run lint` (`style={{ color: "red" }}` and `margin: 3px` were flagged) |
| No physical CSS directions, no bare `z-index` outside `tokens.css`, and no unused frontend exports or Hebrew locale keys (`biome-plugins/no-physical-css.grit`, `biome-plugins/no-raw-z-index.grit`, `tests/hygiene.test.ts`) | `npm run lint` and `hygiene.test.ts` (all four violations were tried and flagged) |
| No unsafe `as` casts or `!` in `src/` (Biome `noUnsafeTypeAssertion`, `noNonNullAssertion`; tests exempt) | `npm run lint` (`v as string` was flagged) |
| Huffman sums frequencies exactly, so `0.1 + 0.2` ties with `0.3` (`app/solvers/huffman.py`) | `test_solvers_huffman.py` (`test_decimal_frequencies_tie_as_on_paper`) |
| Solvers report when a tie rule chose the answer (`tie_broken` in `knapsack.py`, `mst.py`, `huffman.py`) | `test_solvers_knapsack_kmp.py` (brute-force count of optimal sets), `test_solvers_mst.py` (`test_prim_follows_tie_rule_step_by_step`), `test_solvers_huffman.py` (`test_unique_weights_are_not_a_tie`) |
| Solver size limits, such as the knapsack capacity cap (`app/solvers/limits.py`) | `test_solvers_knapsack_kmp.py` (`test_knapsack_rejects_bad_input`) |
| Solvers export the 3.5 contract keys (`app/solvers/types.py` imports `kitzur_contracts.final_keys`) | `test_solvers_keys.py` (`test_solver_keys_are_contract_final_keys`) |
| Solver results agree with brute force: knapsack subsets, KMP by definition, MST enumeration, Huffman optimality, BFS shortest paths, DFS parenthesis theorem | `test_solvers_*.py` (the tests named "Break-it check") |
| Ruff bans `typing.Any` (`TID251`) and counts bare strings as magic values (`PLR2004`), in all four configs | `ruff check` (`X: Any` and `s == "done"` were flagged) |
| Every exception text comes from a messages module, also through a variable or helper; no `dict[str, object]` on a boundary (`scripts/check_python_standards.py`) | `test_check_python_standards.py`; `raise ValueError("bad")` in `backend/app` exits 1 |
| Every `float` field on a `BaseModel` schema or `Annotated` alias rejects NaN and Inf (`scripts/check_python_standards.py` `unbounded_floats`; dropping `allow_inf_nan=False` from `_Answer` was tried) | `test_check_python_standards.py` (`test_unbounded_float_on_basemodel_fails`, `test_bounded_float_forms_pass`) |
| Every suppression names its rule and a reason, within a budget of 10 (`scripts/check_suppressions.py`) | `test_check_suppressions.py`; a `biome-ignore` with a one-word reason exits 1 |
| A name in backticks in the docs exists in the code (`scripts/check_doc_refs.py`) | `test_check_doc_refs.py`; a missing name added to `docs/plan.md` exits 1 |
| A task status keeps its colour while its change is saving (real CSS) | `e2e/ui-states.spec.ts` (fails when the `[data-disabled]` colour rule is removed) |
| An extracted template is saved only by `on_commit`, under the lease fence (`pipelines/extract_template.py`; saving it directly was tried) | `test_extract_template_pipeline.py` (`test_lost_lease_saves_no_template`, `test_full_run_saves_an_unconfirmed_template`) |
| Past exams go to the AI newest first by year and term, weighted 1.0, 0.5, 0.25, the newest cut at 60,000 characters and older ones at 12,000 (`order_past_exams`, `pipelines/extract_template.py`) | `test_extract_template_pipeline.py` (`test_exams_go_newest_first_with_weights_and_caps`), `test_exam_templates.py` (`test_order_past_exams_newest_first`) |
| Re-extracting resets a confirmed template to unconfirmed (`pipelines/extract_template.py`) | `test_extract_template_pipeline.py` (`test_re_extract_overwrites_a_confirmed_template`) |
| A second active extraction is a 409 that names template extraction, not a question (`app/errors.py` `JOB_ACTIVE_BY_KIND`) | `test_exam_templates.py` (`test_extract_guards`) |
| A template the contract rejects is retried once and reported as `validator_retry` (`ai-service/app/streams.py` `template_extract_events`) | `test_template_agent.py` (`test_broken_template_triggers_one_validator_retry`, `test_exhausted_retries_end_with_a_validation_error`) |
| A generated question that repeats a past exam (over 45% of its five-word phrases, `NO_COPY_OVERLAP_MAX`) is sent back with feedback (`pipelines/mock_exam/checks.py` `check_no_copy`; the stem, part prompts, options and text stimuli are read, and a draft under `MIN_NO_COPY_NGRAMS` phrases is never a copy) | `test_mock_exam_pipeline.py` (`test_copied_past_exam_wording_is_rejected`), `test_exam_checks.py` (`test_no_copy_uses_five_word_containment`, `test_no_copy_reads_options_and_text_stimuli`, `test_no_copy_ignores_drafts_too_short_to_judge`) |
| A mock exam and an in-progress attempt show no key, explanation, model solution or rubric (`models/mock_exam_schemas.py` `question_public`; returning the stored parts was tried) | `test_mock_exam_routes.py` (`test_public_exam_hides_every_key`, `test_attempt_in_progress_shows_no_results`) |
| A mock exam is saved only when at least half the template's questions (rounded up) pass, with its total and cap recomputed from the survivors (`pipelines/mock_exam/assembly.py` `assemble`) | `test_mock_exam_pipeline.py` (`test_fewer_than_half_fails_the_job_and_saves_nothing`, `test_failed_parent_skips_its_dependent_and_saves_a_partial_exam`) |
| A mock exam is saved only by `on_commit`, under the lease fence (`pipelines/mock_exam/assembly.py` `save_exam`) | `test_mock_exam_pipeline.py` (`test_lost_lease_saves_no_exam`) |
| An AI key agrees with a solver's only within the trusted key's tolerance, absolute and never the AI's own (`app/mock_exams/keys.py` `keys_agree`; using the proposed tolerance was tried) | `test_exam_keys.py` (`test_keys_agree`), `test_exam_keys_untrusted.py` (every tolerance, order, case, direction and whitespace rule the AI could claim on a wrong answer) |
| A question whose grounded parts were all dropped by the second solve is not saved (`pipelines/mock_exam/question.py`; removing the post-drop count was tried) | `test_mock_exam_pipeline.py` (`test_dropping_the_only_grounded_part_drops_the_question`) |
| A failed independent solve never becomes the generator's retry feedback (`pipelines/mock_exam/question.py` `_double_solve`) | `test_mock_exam_pipeline_retries.py` (`test_failed_independent_solve_never_reaches_the_generator`) |
| A mock exam score is capped at the exam's cap on submit and after rubric ticks (`app/mock_exams/grading.py` `apply_results`; removing `min(earned, cap)` was tried) | `test_mock_exam_routes.py` (`test_submit_grades_caps_and_reveals`, `test_rubric_ticks_regrade_after_submit`) |
| Mock exam drafts restore from `localStorage` across reloads and clear on submit (`components/exams/ExamRunner.tsx`, `lib/examDraft.ts`; skipping `readExamDraft` on init was tried) | `mock-exam-runner.test.tsx`, `e2e/mock-exams.spec.ts` |
| Mock exam titles and topics set explicit text direction via `dirOf` (`components/exams/ExamRunner.tsx`, `components/exams/ExamQuestionView.tsx`; removing `dirOf` was tried) | `mock-exam-runner.test.tsx` |
| Bilingual query expansion links Hebrew and English course terms (`app/search/bilingual.py` `expand`; disabling expansion was tried) | `test_search_v2.py` (`test_bilingual_hebrew_and_english_cross_retrieval`, `test_bilingual_window_centers_long_english_segment`) |
| Hybrid retrieval fuses dense chunk embeddings into lexical search via RRF (`app/search/hybrid.py` `refine`; disabling the dense leg was tried) | `test_search_v2.py` (`test_dense_paraphrase_and_rrf_fusion`, `test_lazy_embedding_backfill_persists_and_reuses_vectors`) |
| Reranker outage falls back cleanly to RRF order without failing search (`app/search/hybrid.py` `_rerank`; letting `AIServiceUnavailable` propagate was tried) | `test_search_v2.py` (`test_fault_tolerance_offline_and_ai_outages`, `test_reranker_reorders_candidates_and_gates_noise`) |
| Streamed AI progress events are throttled by character and time thresholds and count reasoning deltas so long thinking chains never hit read timeouts (`ai-service/app/run_events.py` `ProgressThrottle`, `received_chars`; emitting every delta and dropping `ThinkingPart` were tried) | `test_progress_throttle.py` (`test_throttle_emits_first_chunk_then_by_char_threshold_and_flush`, `test_long_offline_template_stream_bounds_progress_events`, `test_received_chars_counts_thinking_parts_and_deltas`) |
| Mock exam generation uses prompted JSON output, counts every schema and validator retry once, and maps `OutputTokenLimitExceeded` to `validation` so one oversized question drops cleanly instead of aborting the exam (`ai-service/app/agents/exam_generate.py`, `ai-service/app/run_events.py`) | `test_exam_generate_prompted.py` (`test_non_json_output_is_one_retry`, `test_validator_retry_is_counted_once`, `test_output_token_limit_is_validation_failure`) |
| Offline evals fail on below-threshold metrics, errored or stale recordings, extra leaves, ungrounded questions, and mismatched lecture citations (`evals/runner.py`, `evals/scoring_exam.py`, `evals/transport.py`; removing each guard was tried) | `evals/tests/` (`test_runner.py`, `test_scoring_exam.py`, `test_transport.py`) and `scripts/run_evals.sh` in `scripts/check_all.sh` |
| Hebrew eval scoring rejects Arabic, CJK and Cyrillic script leaks even when Hebrew letter share is over 40% (`evals/scoring.py` `has_foreign_script`; bypassing it in `is_hebrew_text` was tried) | `evals/tests/test_scoring.py` (`test_hebrew_text`, `test_has_foreign_script_flags_arabic_cjk_and_cyrillic_only`) |
| Lecture analysis verifies every radar, summary and practice-card quote and segment index against the transcript, preserves manual, mock-exam and attempted cards on re-run, blocks duplicate active runs per lecture with 409, and passes radar excerpt boosts and `radar_hints` into mock exams (`pipelines/lecture_analysis/`, `radar_weights.py`, `queue/enqueue.py`; removing each guard was tried) | `test_lecture_analysis_pipeline.py`, `test_lecture_analysis_routes.py`, `test_mock_exam_radar.py`, `evals/tests/test_scoring_radar.py` |
| No StrEnum, and no constant with the same name and value, is defined in two services: one side imports it (Code standard 3; the ai-service copy of `LIST_SEPARATOR` was tried) | `scripts/tests/test_single_source.py` |
| Claude Code hooks: wrong check commands are blocked, a gate or standard edit asks the owner, the edited file is linted, and a turn cannot end on failing fast checks (`.claude/hooks/`) | `test_guard_tool_use.py`; the pre-commit hook exits 1 on a failing fast check |

## Failure drills

The system is broken on purpose from outside, on a throwaway Compose project (`kitzur-drills`, ports 18000 and 18501, its own volume, `AI_MODEL=test`), so your real data is never touched. Nothing in the app can break itself: the status page only watches.

```bash
scripts/check_all.sh drills                                     # every drill, then the stack is removed
python3 scripts/run_drills.py --only backend-crash --hold 10 --keep   # one drill, fault held 10 s, stack left up
open http://localhost:18501/status                              # watch it go red and come back
```

| Drill | What breaks it | What the user sees | How it heals |
|---|---|---|---|
| `ai-down` | `docker compose stop ai-service` | AI actions answer "שירות ה-AI לא זמין כרגע" within a few seconds (`503`); courses, tasks and practice keep working | `start` it; `/health/ai` is `200` again |
| `backend-down` | `docker compose stop backend` | nginx still serves the app; every page shows "השרת לא זמין כרגע" with a retry button (`502` behind the proxy) | `start` it; retry loads the data |
| `backend-crash` | the server process exits mid-job (`sh -c 'kill -TERM 1'` inside the container) | the status page shows "השרת לא עונה", "השרת הופעל מחדש", "עבודה אחת שוחזרה", "הכל תקין" | Docker's `restart: unless-stopped` restarts it by itself; startup recovery requeues the running lecture analysis and it finishes |
| `queue-full` | a queue of 2 with 1 busy worker | a new AI request gets "התור מלא כרגע" (`429`); `/health/jobs` shows the queue at its limit | the worker drains the queue |
| `slow-ai` | the whole drill run uses a slow AI stream (`OFFLINE_STREAM_DELAY_MS`); this drill watches one long job | a lecture analysis keeps reporting progress; other requests stay fast | the job finishes |
| `backup-restore` | the database volume is deleted (`down -v`) | the data made before the backup is gone | `scripts/backup_db.sh restore` brings it back |

Why `kill -TERM 1` and not `docker compose kill`: Docker treats `kill` and `stop` as manual stops and never restarts them, and the container's PID 1 ignores `SIGKILL` sent from inside. Only a process that exits on its own shows real self-healing.

Last run (16 Dec 2026, Docker 29.10.1):

```text
PASS  ai-down             1.9s  question 503 in 0.1s, courses 200, AI back
      expected: AI requests get 503 within seconds, other pages keep working, the AI comes back
PASS  backend-down        4.8s  app 200, api 502, backend back
      expected: nginx still serves the app, the API answers 502, the backend comes back
PASS  backend-crash     125.4s  Docker restarted it: True, new boot: True, jobs recovered: 1, job finished: True
      expected: Docker restarts the crashed backend, startup recovery requeues the job, it finishes
PASS  queue-full        135.4s  429: True (Job queue is full, try again soon), queue at limit: True, drained: True
      expected: a full queue answers 429, /health/jobs shows it at the limit, then it drains
PASS  slow-ai           161.3s  events 8 -> 12, health in 0.00s, job finished: True
      expected: with a slow AI a job keeps reporting progress, the API stays fast, the job finishes
PASS  backup-restore     20.3s  course created 201, gone after volume loss: True, back after restore: True
      expected: after losing the volume, restoring the backup brings back data made before it
Drills: 6 passed, 0 failed
```

The status page (`/status`, linked at the bottom of the course side column) polls `/health`, `/health/ai` and `/health/jobs` every 2 seconds. `/health` carries a per-boot id, so a restart shorter than one poll still shows up; `/health/jobs` reports the jobs recovered on startup and the queue limit.

## API

| Method             | Path                                               | Success       | Errors                  |
| ------------------ | -------------------------------------------------- | ------------- | ----------------------- |
| GET                | `/health`                                          | 200           |                         |
| GET                | `/health/ai` (is the AI service up?)               | 200           | 503                     |
| GET                | `/health/jobs` (worker count and queue depth)      | 200           |                         |
| GET                | `/jobs` (`?course_id=&kind=&status=`)              | 200           | 422                     |
| POST               | `/jobs/general-answer`                             | 202           | 422, 429, 503           |
| POST               | `/courses/{id}/ask`                                | 202           | 404, 409, 422, 429, 503 |
| GET                | `/jobs/{id}`                                       | 200           | 404                     |
| GET                | `/jobs/{id}/events` (Server-Sent Events)           | 200           | 404                     |
| GET, POST          | `/courses`                                         | 200, 201      | 422                     |
| GET, PATCH, DELETE | `/courses/{id}`                                    | 200, 200, 204 | 404, 422                |
| GET                | `/courses/{id}/lectures`                           | 200           | 404                     |
| POST               | `/courses/{id}/lectures/import` (multipart `file`) | 201           | 404, 409, 413, 415, 422 |
| GET, PATCH, DELETE | `/lectures/{id}`                                   | 200, 200, 204 | 404, 422                |
| POST               | `/lectures/{id}/analyze`                           | 202           | 404, 409, 422, 429, 503 |
| GET                | `/lectures/{id}/analysis`                          | 200           | 404                     |
| GET                | `/courses/{id}/radar`                              | 200           | 404                     |
| GET, POST          | `/courses/{id}/tasks` (`?status=`)                 | 200, 201      | 404, 422                |
| GET, PATCH, DELETE | `/tasks/{id}`                                      | 200, 200, 204 | 404, 422                |
| GET, PUT, DELETE   | `/courses/{id}/exam-template`                      | 200, 200, 204 | 404, 422                |
| POST               | `/courses/{id}/exam-template/confirm`              | 200           | 404                     |
| POST               | `/courses/{id}/exam-template/extract`              | 202           | 404, 409, 422, 429, 503 |
| POST               | `/courses/{id}/mock-exams/generate`                | 202           | 404, 409, 422, 429, 503 |
| GET                | `/courses/{id}/mock-exams`                         | 200           | 404                     |
| GET, DELETE        | `/mock-exams/{id}`                                 | 200, 204      | 404                     |
| GET, POST          | `/mock-exams/{id}/attempts`                        | 200, 201      | 404                     |
| GET                | `/mock-exam-attempts/{id}`                         | 200           | 404                     |
| POST               | `/mock-exam-attempts/{id}/submit`                  | 200           | 404, 409, 422           |
| PATCH              | `/mock-exam-attempts/{id}/rubric`                  | 200           | 404, 409, 422           |
| POST               | `/mock-exams/{id}/questions/{qid}/parts/{part}/save-to-practice` | 201 | 404, 422          |

Lists accept `limit` (1-100, default 50) and `offset`. Request bodies reject unknown fields. PATCH changes only the fields sent; `null` clears optional fields and is rejected for required ones.

### AI service contract

The AI service (`:8001`, internal) streams every agent run as NDJSON, one event per line:
`started` (model name), `progress` (`chars` of output received so far, a measured count), then exactly one
`result` or `error`. `POST /answer/general` takes `{"question": "..."}` (1-500 characters) and returns a short
general answer, which the backend will label as not from the lectures. The backend's client (`app/ai_client.py`)
validates every event and maps failures: unreachable, timed out, 5xx or an `error` event become 503; a 4xx or a
line that breaks the contract becomes 502.

### Jobs and the queue

Slow AI work runs from a durable SQLite queue (`Job` + append-only `JobEvent`, WAL mode with `busy_timeout=5000`), worked by a bounded pool of daemon threads (`app/queue/`, `app/worker.py`, `app/pipelines/`). `POST` returns `202` with the queued job (or `503` at once when the AI service is down, or `429` with `Retry-After: 5` when the queue reaches `JOB_QUEUE_MAX`). Workers claim jobs atomically, renew their lease on every event, and fence every queue write by `(worker, attempt)` so a slow or stale worker can never overwrite a reclaimed job.

Transient failures on retry-safe pipelines schedule a retry with exponential backoff (`2 ** attempt` seconds, up to `JOB_MAX_ATTEMPTS`). Expired leases are swept back to `queued` (or `failed` for non-retry-safe kinds). On startup, prior-boot `running` jobs are recovered immediately when `JOB_RECOVER_ON_STARTUP=true` instead of waiting for the lease timeout. `GET /jobs` lists jobs newest first (filterable by `course_id` and `status`), and `GET /health/jobs` reports `workers_alive`, `queued`, `running`, and `oldest_queued_seconds`.

Each real step appends one stored event with a measured fact, never a timer or an estimate: `queued` (`position`), `attempt_started` (`attempt`), pipeline events (`ai_request_sent`, `chars_received`, `answer_saved`), `retry_scheduled`, `lease_expired`, or `failed` (`reason`). `GET /jobs/{id}/events` replays stored events, stays open across retries until the job ends (`done` or `failed`), sends a typed `heartbeat` after 15 s of silence, and supports `Last-Event-ID` resume. Try it: `curl -N localhost:8000/jobs/1/events`.

If upgrading a local SQLite database created before the queue columns were added, reset it once (`docker compose down -v`, or delete `backend/data/app.db`) because `create_all` does not alter existing tables.

### Transcript import

| Extension | Source                                                                       |
| --------- | ---------------------------------------------------------------------------- |
| `.md`     | Kitzur extension, "Download transcript" (`**[HH:MM:SS] name:** text` blocks) |
| `.json`   | Raw Zoom recording-info response (`result.transcriptList`)                   |
| `.vtt`    | WebVTT captions, `Speaker: text` cues                                        |
| `.txt`    | Plain text, one segment per paragraph                                        |

- **Privacy:** only whitelisted fields are read, and speakers are stored as `מרצה` (the speaker with the most text), `סטודנט/ית` or `לא ידוע`, never by name.
- **Real transcripts in this repo** (`backend/app/seed_data/`) went through `backend/scripts/anonymize_transcript.py`: speakers become roles, and every participant name in the text, e-mail address and phone number is replaced by a placeholder. Raw files stay in the gitignored `private/` folder.
- **Duplicates:** the same transcript uploaded twice to one course returns 409 with the existing `lecture_id`.
- **Limits:** files are capped at 5 MB and 300,000 characters.

### Practice questions

- **Shape (question model v2):** a question has a prompt, optional `topic`, stimuli (text, table, graph, string or LaTeX formula, drawn by the frontend from data) and up to 12 parts. A part may hold one level of sub-parts; only leaf parts are answered. A question may belong to a lecture or to the whole course, and may reuse an earlier question's stimuli with `shared_stimulus_from_id` (same course only).
- **Answer types:** `choice` (2 to 6 distinct options and `correct_index`), `final` (the student solves on paper and types the result in one of four formats: `number` with a tolerance, `sequence`, `edge_list` or `exact_string`) and `rubric` (a model solution with rubric items worth the part's points). Nothing is graded by AI.
- **Final formats:** sequences and edge lists may be separated by commas, semicolons or spaces and wrapped in brackets; edges are written `A-B`, `A -> B` or `(A,B)`. Edge node names are case-insensitive, sequences are case-insensitive unless the key says otherwise. Text the server cannot read returns 422 with the part and a code (for example `edge_invalid`), shown under that part.
- **Points:** `choose_k` makes only the best k top-level parts count (the exam's "choose 2 of 3"); a question's points are the sum of its parts, or of the k largest. An attempt is correct when every counted part is right; a rubric part is right at half its points.
- **Practice sessions** (`GET /courses/{id}/practice`) serve the least practiced questions first, with random order among ties, and never include keys, explanations, model solutions or rubrics.
- **Attempts, in two steps:** `POST /questions/{id}/attempts` with `{"answers": [...]}` grades the choice and final parts and returns every key, plus each rubric part's model solution and rubric. Then `PATCH /attempts/{id}/rubric` with `{"rubric": [{"answer_type": "rubric", "part_id": "...", "ticked": [...]}]}` saves the ticked items and regrades the attempt. A question of rubric parts only is submitted with `{"answers": []}`.
- **Seed:** the demo course ships with 15 hand-written questions. From EX3 the AI service generates them.

### Course materials

Syllabus and past exams (`kind`: `syllabus` or `past_exam`) are stored as extracted text; the file itself is not kept.

| Extension | Handling |
|---|---|
| `.pdf` | Text layer via pypdf. Scanned (image-only) or password-protected PDFs return 422 |
| `.txt`, `.md` | UTF-8 text |

- **Hebrew PDFs:** right-to-left PDFs often extract with mirrored parentheses (`)טקסט(`); complete mirrored pairs are swapped back. Pages that come out one word per line are joined into paragraphs, and other pages keep their line breaks.
- **Duplicates:** the same text uploaded twice to one course returns 409 with the existing `material_id`.
- **Past exam date:** a past exam may carry `exam_year` (2000 to 2100) and `exam_term` (for example `sem_b_moed_a`); a syllabus with either returns 422, and switching a past exam to a syllabus clears them. Past exams order newest first by these, not by upload time. PDFs also report `image_count`, the number of embedded images, whose content is not read.
- **Exam template:** one per course (`GET /courses/{id}/exam-template` returns `{"template": null | {...}, "past_exam_count": n}`). `PUT` with `{"spec": {...}, "confirm": false}` saves it unconfirmed unless `confirm` is true, and `POST .../confirm` confirms it. `POST .../extract` queues one `extract_template` job per course (422 without a past exam, 409 while one is active); the job sends the newest past exams to the AI and saves the extracted template unconfirmed.
- **Mock exams:** `POST /courses/{id}/mock-exams/generate` (optional body `{"title": "..."}`) queues one `generate_mock_exam` job per course; it needs a confirmed template (422 otherwise). The job writes the template's questions one at a time, checks each (structure, verbatim lecture quotes, no copying from past exams, backend solvers, and an independent second solve of choice and final parts), retries a failing question twice with the reason as feedback, and saves the exam when at least half the questions pass, with `warnings` naming every change. `GET /mock-exams/{id}` shows no key; an attempt starts on the server, `submit` grades every question and caps the total, and `PATCH .../rubric` ticks one question's rubric items afterwards.
- **Checking a real file:** `uv run python -m scripts.extract_material <file>` prints what would be stored.

### Manual checks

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
| Side column "הוספת הרצאה": drop `samples/lecture-03.transcript.md`, reload | The lecture is still listed in the side column |
| Drop the same file again | "הפריט כבר קיים." with a link to the existing lecture |
| Side column "הוספת הרצאה": drop `samples/eass-syllabus.md` | "לא הצלחנו לעבד את התוכן..." (it is not a transcript) |
| `docker compose stop backend`, then reload | "השרת לא זמין כרגע. בדקו שהוא רץ ונסו שוב." with a retry button, no stack trace |
| `docker compose start backend`, then press retry | The page loads again with all data |
| Practice: answer a multiple choice question | The correct option gets a bright outline and "נכון" for screen readers, a wrong pick turns red, the explanation appears |
| Practice, type "הכל": open a showcase question (graph, table, formula, string) | The graph is drawn with its weights, the table and the KaTeX formula render, no model solution is visible before "בדיקה" |
| Type an edge list with extra text, such as `(A,B) X-Y`, and press "בדיקה" | "לא הצלחנו לקרוא את הצלעות..." under that part only; typing again clears it |
| Press "בדיקה" on a question with a rubric part, tick items, press "שמירת הסימון" | The model solution and rubric appear only after "בדיקה"; the score updates after saving and the ticks lock |
| Lecture page "תרגל הרצאה זו", then "סיום מוקדם" and reload | A session on that lecture starts; after reload the setup shows, not another session |

## AI evaluation (`evals/`)

The evaluation suite runs the real backend pipelines (`ask_lecture`, `extract_template`, `generate_mock_exam`, `analyze_lecture`) on fresh migrated SQLite databases over the committed synthetic and anonymized datasets (`algorithms-1` and `eass`, 23 cases total). Offline mode replays committed live recordings with no API key and no network calls, and runs in CI through `scripts/check_all.sh`.

```bash
scripts/run_evals.sh                                       # offline replay (CI runs this)
scripts/run_evals.sh --mode live --model meta/muse-ember-1.1  # score a live AI service
```

### Recorded results (2026-12-16)

Retrieval used `baai/bge-m3` embeddings and `typesafe/jev-1.14` reranking. All four suites (`ask`, `template`, `mock_exam` and `radar`) were recorded live on a single model, `meta/muse-ember-1.1`, chosen after the 7-model OpenRouter benchmark in [docs/benchmarks/2026-12-16-openrouter-model-eval.md](docs/benchmarks/2026-12-16-openrouter-model-eval.md) (replacing the earlier `z-ai/glm-5.3-flash` + `deepseek/deepseek-v4.1-flash-1214` split: faster across every suite, lower cost and zero foreign-script leaks). Offline replay reproduces every score below in about 1 s.

| Suite | Model | Cases | Metric | Score | Threshold | Result | Live elapsed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ask` | `meta/muse-ember-1.1` | 16 | `support_accuracy` | 1.00 | 0.80 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 10 | `citation_validity` | 1.00 | 0.90 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 6 | `refusal_cleanliness` | 1.00 | 1.00 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 10 | `retrieval_hit_rate` | 1.00 | 0.80 | pass | 69.6 s |
| `ask` | `meta/muse-ember-1.1` | 16 | `hebrew_rate` | 1.00 | 0.90 | pass | 69.6 s |
| `template` | `meta/muse-ember-1.1` | 2 | `question_count_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `points_and_cap_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `choose_k_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `shared_stimulus_match` | 1.00 | 1.00 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `answer_type_accuracy` | 1.00 | 0.90 | pass | 9.9 s |
| `template` | `meta/muse-ember-1.1` | 2 | `solver_kind_recall` | 1.00 | 0.80 | pass | 9.9 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `completion_rate` | 1.00 | 0.75 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `structure_match` | 1.00 | 1.00 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `solver_verified_rate` | 1.00 | 0.80 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `grounding_rate` | 1.00 | 0.90 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `no_copy_pass_rate` | 1.00 | 1.00 | pass | 55.5 s |
| `mock_exam` | `meta/muse-ember-1.1` | 1 | `hebrew_rate` | 1.00 | 0.90 | pass | 55.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `hint_recall` | 1.00 | 0.80 | pass | 58.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `hint_precision` | 0.95 | 0.80 | pass | 58.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `quote_validity` | 1.00 | 1.00 | pass | 58.5 s |
| `radar` | `meta/muse-ember-1.1` | 4 | `hebrew_rate` | 1.00 | 0.90 | pass | 58.5 s |

## Repository layout

```text
contracts/      shared Pydantic contracts, limits, enums and speaker labels used by backend and ai-service
backend/        FastAPI app (app/), tests/, scripts/ (anonymizer, OpenAPI export), Dockerfile, uv.lock
frontend/       React app (src/), tests/ (Vitest), e2e/ (Playwright), Dockerfile, nginx.conf
ai-service/     Pydantic AI agents behind a streaming NDJSON contract (app/), tests/, Dockerfile
evals/          offline-replay and live AI evaluation suites, datasets, recordings and tests
compose.yaml    backend + frontend + ai-service with health checks and the data volume
samples/        transcripts and a syllabus for upload demos
scripts/        progress.py (stage tracker), check_all.sh, run_evals.sh, style/standards checks, hooks/
docs/           plan.md (what is left), decisions.md (decision log), progress.json (stage status), progress.html (its dashboard)
.claude/        Claude Code settings and commands (/stage, /finish-stage, /review)
AGENTS.md       rules, workflow and lessons learned for AI coding agents working in this repo
```

After cloning, enable the commit message guard once: `git config core.hooksPath scripts/hooks`.

## Troubleshooting

Problems hit while building the failure drills, with their fix.

| Symptom | Cause | Fix |
|---|---|---|
| A crashed container stays `exited` | `docker compose kill` and `stop` are manual stops; Docker's restart policy ignores them | Make the process exit from inside: `docker compose exec backend sh -c 'kill -TERM 1'` |
| `docker compose exec backend kill -TERM 1` exits with `127` | The slim backend image has no `kill` program | Use the shell's built-in: `sh -c 'kill -TERM 1'` |
| `npm run gen:api` exits with `127` | `node_modules` is missing (for example in a fresh worktree) | `cd frontend && npm ci` |
| `openapi.json matches the code` fails right after regenerating | The check diffs against Git's index, and the new files are not staged | `git add frontend/openapi.json frontend/src/api/schema.d.ts frontend/src/api/generated.ts` |
| An e2e test that fakes `502` shows a blank page | A route pattern like `**/api/**` also matches Vite's own `/src/api/*.ts` modules | Match the request path: `(url) => url.pathname.startsWith("/api/")` |
| A restored database is read-only for the backend | A file copied with `docker cp` keeps the host's owner, not the container's `appuser` | `scripts/backup_db.sh restore` writes it through a one-off backend container instead |

## AI use

- **Tools:** Claude (Anthropic) Code, used as a pair programmer. Cursor (XSI) as an IDE a various of models usage.
- **Help received:** it planned the stages with me and drafted the code and tests for each stage.
- **Checks performed:** I reviewed each stage's code and design decisions. Every stage passed `pytest`, `ruff` and the style check before being marked done, and I ran the Docker verification on my own machine.
- **EX2 checks:** component tests (Vitest), end-to-end browser tests (Playwright), Biome and the type checker on every stage, plus screenshots of each screen and deliberate "break it" runs to confirm the tests catch real bugs.
- **Upstream work:** all maintainer-facing text in my open-source PRs was written by me.

## Open-source evidence

| Student                       | Repository                                                      | License      | Stars (checked)    | PR                                                           | Contribution                                                                                                | Merge evidence                                                  |
| ----------------------------- | --------------------------------------------------------------- | ------------ | ------------------ | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Gitam Shimoni (@GitamShimoni) | [Kludex/starlette](https://github.com/Kludex/starlette)         | BSD-3-Clause | 12.7k (2026-10-26) | [#3713](https://github.com/Kludex/starlette/pull/3713)       | Docs: replaced the removed `route()` decorator hint in the host routing example with `Router(routes=[...])` | Merged into `main` 2026-10-23, commit `fe000fb`                 |
| Gitam Shimoni (@GitamShimoni) | [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai) | MIT          | 19.6k (2026-10-26) | [#11149](https://github.com/pydantic/pydantic-ai/pull/11149) | Docs: replaced the deprecated Cerebras model `llama-3.3-70b` with `gpt-oss-120b`                            | Merged into `main` via merge queue 2026-10-25, commit `ead5e54` |
| Gitam Shimoni (@GitamShimoni) | [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai) | MIT          | 19.6k (2026-10-26) | [#10625](https://github.com/pydantic/pydantic-ai/pull/10625) | Docs: Heroku examples use Heroku's model ID `claude-4-5-sonnet`                                             | Merged into `main` via merge queue, commit `04942a9`            |

`Kludex/starlette` is the official upstream of Starlette (project site starlette.dev).
