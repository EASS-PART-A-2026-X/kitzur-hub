# Plan

What is left and how each next stage is defined. Status per stage: `python scripts/progress.py`.
Decisions: [decisions.md](decisions.md). Rules and lessons: [../AGENTS.md](../AGENTS.md).

## Now
- **EX1** (backend): done.
- **EX2** (frontend + backend): done and submitted.
- **EX3** (complete product), due Mon 11 Jan 2027, 23:59. Required by the course: three application
  services, Pydantic AI, Docker Compose, persistent data initialization, automated and failure tests,
  basic CI, a small AI evaluation dataset with results, a runbook, a live demo, an English-narrated
  video of the running app (about 5 minutes, linked in the README), and an AI-use note in the README.
- **Open-source evidence** (three merged upstream PRs), due with EX3: tracked by the owner outside this repo.

## EX3 stages
Pitch: **"Kitzur Hub: your lecturer, searchable."** The lecturer's own words, with timestamps, are the
data nobody else has. The centrepiece is the **mock exam in the lecturer's style**, built first for
Algorithms 1 and checked on more courses as the owner provides their exams.
Revised with the owner on 2026-12-04. Stages on separate folders can run in parallel sessions.

| Stage | Goal | Done when |
|---|---|---|
| 3.0 | EX3 plan revision (this branch); Zoom `startTime` spike tried and failed | Plan, decisions and tracker updated and approved by the owner |
| 3.1 | `ai-service/` scaffold: FastAPI, Pydantic AI, `AI_MODEL` (`test` = TestModel, or an OpenRouter GLM slug), streaming NDJSON contract; backend client; third service in Compose | `/health`; tests pass offline with `ALLOW_MODEL_REQUESTS = False`; AI port not published; AI down maps to a quick 503 |
| 3.2 | Basic CI: backend, AI service and frontend tests, lint, typecheck, em dash check | `ci.yml` green on the PR; runs with no API key and no network calls from tests |
| 3.3 | Jobs with real progress: `Job` + append-only `JobEvent` tables, 202 + `GET /jobs/{id}`, live stream `GET /jobs/{id}/events` (SSE) | See "Real progress" below; tests assert the exact event sequence; restart marks stuck jobs failed |
| 3.3b | Durable job queue and pipeline runner: bounded worker pool, atomic claim, leases + fencing, retries, immediate prior-boot startup recovery, DB-capable `Context` + an atomic on-commit hook (removed in R3 as unused, restored before 3.7, see decisions), `course_id` + `GET /jobs`, `429` backpressure, `GET /health/jobs`, SQLite WAL | Plan `docs/superpowers/plans/2026-12-07-job-queue.md`: concurrency, fencing, the atomic on-commit hook, crash recovery and live retry SSE tests pass; break-it checks pass |
| 3.3c | Night Studio redesign: tokens, bundled fonts, course side column + routes, the Desk with its next-step rule, every existing screen restyled; spec `docs/superpowers/specs/2026-12-10-night-studio-redesign-design.md` | No ban-list item on any screen; tests, lint, typecheck, build pass; checked in a browser at desktop and phone width |
| 3.4 | Ask the lecture: SQLite FTS5 index (trigram tokenizer) over segments, AI answers with citations; plugs into `PIPELINES` (`ctx.engine` for retrieval) with the first live progress UI (`GET /jobs` reconnect on reload, `429` error handling, per-attempt reset on retry) | Every citation exists in the retrieved segments (validator); unsupported questions answer "לא נאמר בהרצאות" plus a short general AI answer, labelled as not from the lectures and never cited; "▶ 34:12" opens the transcript at that moment |
| R1 | Refactor contract (spec `docs/superpowers/specs/2026-12-13-refactor-r1-r4-design.md`): `contracts/` package, typed job events, inputs and results, English speaker roles, Alembic | Every R1 item in the spec; migration tests pass; an old `app.db` copy upgrades in `docker compose up` and Ask history, a cited answer and a deep link work in the browser |
| R2 | Refactor structure: files within size limits, one concern each; typed app state dependencies; shared AI check and error handlers | No source file over its limit; all tests pass; the app runs in Compose |
| R3 | Refactor cleanup: named constants, settings, errors and prompts modules, CSS tokens, typed frontend, no `assert` | A manual run of the R4 rules shows zero violations; all tests pass; every screen looks the same at desktop and phone width |
| R4 | Refactor guards: Ruff and Biome rules, file length gate in CI, break-it checks | All gates on in CI and green; each break-it check recorded |
| R5 | Refactor gates: one check entry point, Biome plugins, Python standards, suppression and docs checks, UI state e2e, Claude Code and pre-commit hooks | Every review finding has a gate that fails on it; `scripts/check_all.sh` and e2e pass |
| 3.5 | Question model v2 and Practice: question, parts, sub-parts, stimuli, three answer types; "practice this lecture" cards use it | See "Mock exam" rules 1 to 3; existing questions migrated; graphs, tables and math (KaTeX) render in RTL; no AI in this stage |
| 3.6 | Solver library (backend): computes answer keys for computational parts | Pure functions with tests for 0/1 knapsack (value, table, chosen set), KMP prefix function, Prim order from a start vertex, "edge in every MST" threshold, Huffman codes with a tie rule, BFS/DFS trees with a neighbour order |
| 3.7 | Exam templates: past exams in, a course template out; optional exam recency metadata on materials, optional solver kind per template part, new exams section in the course sidebar (hooked into the Desk next-step rule), plus the seeded synthetic "Algorithms 1 (demo)" course (synthetic lecture segments and past exam) for graders | AI proposes the template from the newest exam (older ones weigh less); runs in `PIPELINES` (`ctx.engine`; domain rows save in the job's completing transaction through `on_commit`); the owner reviews and edits it; stored per course |
| 3.8a | Mock exam backend: pattern variants of the lecturer's questions generated one question at a time, solver-verified keys, exam and attempt API (verified on the seeded "Algorithms 1 (demo)" course) | See "Mock exam" rules 4 to 6; generation runs in `PIPELINES` (`ctx.engine`; domain rows save in the job's completing transaction through `on_commit`); one focused AI call per question with a progress event per question; a solver mismatch retries or regenerates only that question |
| 3.8b | Mock exam frontend: timed taking, choose k of n, results per topic and question with rewatch links, save any part to Practice | See "Mock exam" rules 7 and 8; checked in a browser at desktop and phone width on the seeded course |
| 3.8c | Search v2 for Ask the lecture: chunked hybrid retrieval (FTS5 + `baai/bge-m3` embeddings + bilingual term boost + optional Jev reranker/gate behind a flag) | Recalls Hebrew ASR and cross-lingual technical queries on real transcripts; degrades cleanly to FTS5 offline (`AI_MODEL=test`) and to RRF order when the reranker flag is off or unavailable |
| 3.9 | Evals | See "Evals" below; dated results in `evals/README.md`, summarized in the README |
| 3.10a | Lecture pipeline backend, AI service and radar evals: summary, 3 to 5 mixed choice/rubric practice cards, and `"זה יהיה במבחן"` radar with timestamps | Runs in `PIPELINES` (`ctx.engine`; atomic `on_commit` replaces summary, radar hits and unattempted `lecture_pipeline` cards); regex pre-filter (lecturer + student Q&A windows) + AI classify; validated transcript quotes; radar hits boost mock-exam retrieval and pass topic weights to question generation; Alg Lecture 1 pre-seeded; `radar` suite passes offline in `evals/` |
| 3.10b | Lecture pipeline frontend (LecturePage): summary & radar tabs, live SSE progress, re-run confirm dialog, clickable timestamp jumps and practice cards CTA | `?seg=`/`?t=` opens Transcript; analyzed lectures default to Summary & Radar, unanalyzed to Transcript with Analyze CTA; live SSE reconnects per lecture across reloads; Vitest/MSW and Playwright e2e pass; checked in a real browser at desktop and phone width |
| 3.10c | Course-wide Radar on ExamsPage, Practice source badges & rewatch links, and 3.10 polish | Collapsible/compact Radar & topic-weights section visible on ExamsPage before and after template confirmation with topic filter and timestamp jumps; Practice shows card source badges and revealed-part rewatch links; `e2e/ui-states.spec.ts`, desktop/phone browser audit and Docker Compose rebuild verified |
| 3.10d | Lecture analysis speed and Kitzur-format summaries | Radar, tasks and the summary chunks (4 at a time) run in parallel, cards start once radar and sections are in; sections follow Kitzur (what, why, how, example, flow) with an overview and glossary, each chunk keeps an equal share of the 30-section cap; at least 6 cards; lanes loader without a character counter; collapsible topic cards; old summaries dropped by migration 0009 with a "format changed" note; real-model timing recorded |
| 3.13 | Failure drills and runbook | `scripts/check_all.sh drills` passes six drills (AI down, backend down, backend crash with job recovery, queue full `429` with `/health/jobs`, slow AI, backup and restore) on a throwaway stack; `/status` shows each fault and its recovery; `docs/runbook.md` holds the drills, a dated run and Troubleshooting, summarized in the README |
| 3.14 | Release | `scripts/clean-checkout.sh`, `v1.0.0-rc.1`, rehearsal, README AI-use note, one live AI run with the eval recordings re-recorded (paid; 42 of 82 were stale on 2026-12-26), English video linked, `v1.0.0` |

Never cut: 3.1 to 3.10 (including 3.3b, 3.8a, 3.8b and 3.8c), R1 to R5, 3.13, 3.14. 3.10 stays whole: summary, practice cards and the radar.

Rough calendar: 3.1 to 3.3b by 11 Dec, 3.4 to 3.6 and R1 to R5 by 18 Dec (3.5 and 3.6 run in parallel worktrees), 3.7 and 3.8a by 25 Dec (integration clinic 28 Dec), 3.8b, 3.8c, 3.9 and 3.10 by 31 Dec, 3.13 and 3.14 by 8 Jan (video included).

### Real progress, not a fake bar (stage 3.3 rules)
1. Events are written only where the work happens: a pipeline step starts or ends, the AI service reports a real stream event (request sent, characters received, validator retry), rows are saved.
2. Every event carries a measured fact (`segments: 42`, `chars_received: 3120`, `retry: 1`, `questions_saved: 8`). No timers, no estimated percentages; a percentage only when a real "done of total" exists (chunks 3 of 5).
3. Events are stored (`JobEvent`, append-only, server timestamps) and the live stream replays the same rows, so the UI shows exactly what the database records and a finished job can be audited later.
4. Heartbeats keep the connection open but are typed `heartbeat` and never move the progress display.
5. Tests drive the pipeline with a fake model and assert the exact event sequence and counts; one test removes a step and expects the sequence check to fail.

### Mock exam (stages 3.5 to 3.8b)
Reference: the Algorithms 1 exam (2026, מועד א) in `private/exams/`. 2 hours, 4 questions; Q1 and Q2
mandatory, Q3 and Q4 "choose 2 of 3 parts"; 105 points capped at 100. Q1 and Q2 share one scenario
(knapsack in disguise) and climb a ladder: define, recurrence, complexity, trace a table, rebuild the
set, greedy counterexample, special case, proof. Q3 is "prove or disprove" on graph claims; Q4 is
compute and explain (Huffman, MST with a variable edge and Prim order, KMP prefix function, algorithm design).

1. **Structure.** Exam, question, part, sub-part. Each level has points; a question is mandatory or "choose k of n"; the exam has a total and a cap.
2. **Stimuli** belong to a question and may be referenced by a later one (Q2 reuses Q1's scenario). Kinds: text, table, graph (nodes, weighted edges, a variable weight such as X), string, math (LaTeX). Stored as data and drawn by the frontend; the model never writes markup.
3. **Answer types.** `choice` (multiple choice, true or false, prove or disprove verdict, complexity), graded by code. `final`: the user solves on paper and enters the result (integer or decimal with tolerance, a sequence, an ordered edge list, a short exact string), graded by code. `rubric`: proofs, recurrences and algorithm design; after submitting, the user opens the model solution and ticks the rubric points they reached. No AI grading of free text.
4. **Template.** One per course, proposed from the newest exam; older exams only feed topic weights and examples, with less weight the older they are. It records duration, rules, points, choice rules, and per part the pattern, stimulus kind and answer type. The owner confirms it before use.
5. **Pattern variants (first mode).** Per question the backend picks a pattern from the template; the AI writes a variant with a new scenario and new parameters as structured data, grounded in lecture segments (citations validated). A variant must not copy a past question. Generation is per question, not one call for the whole exam: the pipeline makes one focused AI call per question, records a progress event per question, and retries or regenerates only the question that fails a check. The exam is saved once, in the job's completing transaction.
6. **Answer keys.** When a part has a solver (3.6), the backend computes the key from the variant's parameters; a variant whose AI key disagrees is regenerated or dropped. Without a solver, the AI solves twice independently and a mismatch drops the part. Rubric parts get a model solution and 3 to 5 rubric points with points.
7. **Taking it.** Timer, choose k of n as in the real exam, answers per type, self-graded rubric parts, score capped as in the template.
8. **Results.** Per topic and per question; "rewatch 34:10" links to the lecture moments the question is grounded in; any part can be saved to Practice.
9. **Later, not in EX3:** fresh questions on lecture topics (same structure, new question types); solvers for other course domains.

### Evals (stage 3.9)
Real exams and real transcripts stay in `private/`. The committed eval set uses synthetic exams written
in the same structure as each real course exam, plus synthetic lecture segments.
1. **Ask the lecture:** citation accuracy; refusal when unsupported, with the general answer labelled and uncited; Hebrew output (`is_hebrew_text` also rejects Arabic/CJK/Cyrillic script leaks via `has_foreign_script`).
2. **Template extraction:** the extracted structure matches the expected template (questions, points, choice rules, answer types).
3. **Mock exam:** structure matches the template; solver keys agree; every question is grounded; no copying of past questions.
4. **Radar:** recall on planted "זה יהיה במבחן" hints (after 3.10).
5. **One command, no API key:** offline mode replays recorded model outputs and prints the scores; live mode runs the real model when a key is set. Each course the owner adds brings a template, a synthetic exam and its cases.

## Backlog (not in EX3)
Demo analyses for the lecturer, after the owner imports the full semester's EASS lectures: hand-written
ready analyses (summary, study-question cards, extracted tasks) seeded like `alg-lecture-01.analysis.json`,
so offline mode shows the site at its best with no Analyze click. Also add tasks to the Algorithms 1
seed analysis, and fix weak offline output: cards that ask "which sentence was said at <time>" with small
talk as wrong options, garbled task titles taken from the raw transcript, and goodbye recaps counted as tasks.

Runtime Hebrew foreign-script guard (shared Arabic/CJK/Cyrillic detector in `contracts/`, `ai-service` output validator retry on leak, and structured warning log events ready for Datadog / OpenTelemetry alerting), Readiness score, Daily 10 with streak heatmap and topic map (formerly 3.11), Cmd+K search (Mantine Spotlight, formerly 3.12), Zoom deep links (the 3.0 spike could not open HIT's player at a time), Send to Hub from the Kitzur
extension, fresh-question mock exam mode, solvers for more course domains, course-agnostic sandboxed code/CAS verifier for math and science courses, route code splitting
(bundle over 500 KB), calendar export beyond single tasks (a subscribable feed), English locale, task board drag and drop.

## Open questions
- For the lecturer: real anonymized lecture text in the repo. (Resolved: submission channel confirmed, React frontend approved, Kitzur extension integration left out of EX3.)

## Owner inputs
- Algorithms 1: one real exam (2026, מועד א) and 12 real lecture transcripts, kept in
  `private/exams/algorithms-1/` and `private/transcripts/algorithms-1/` for tuning only.
- More courses and exams will follow; each one adds a template, a synthetic exam and eval cases.
