# Plan

What is left and how each next stage is defined. Status per stage: `python scripts/progress.py`.
Decisions: [decisions.md](decisions.md). Rules and lessons: [../AGENTS.md](../AGENTS.md).

## Now
- **EX1** (backend): done.
- **EX2** (frontend + backend), due Mon 30 Nov 2026, 23:59: built. Owner steps left:
  1. `docker compose up --build --wait` on the Mac (the Docker build could not run in the agent sandbox).
  2. Push the stacked branches and open the PRs (`private/ex2-stages/open_prs.sh`), merge oldest first with merge commits.
  3. Run the README "Manual checks" once on `main`, then submit the repo URL.
- **EX3** (complete product), due Mon 11 Jan 2027, 23:59, with a demo and an individual oral.

## EX3 stages
Pitch: **"Kitzur Hub: your lecturer, searchable."** The lecturer's own words, with timestamps, are the
data nobody else has. Confirmed with the owner on 2026-11-26. Stages on separate folders can run in
parallel sessions. If time runs short, cut from the bottom of "Cut order".

| Stage | Goal | Done when |
|---|---|---|
| 3.0 | Spike (owner, 10 min): does HIT's Zoom player open at a time? | A recording link with `startTime` (ms) opens at that minute, or we record that it does not (then "▶" opens the transcript only) |
| 3.1 | `ai-service/` scaffold: FastAPI, Pydantic AI, `AI_MODEL` (`test` = TestModel, or an OpenRouter GLM slug), streaming NDJSON contract | `/health`; tests pass offline with `ALLOW_MODEL_REQUESTS = False` |
| 3.2 | Jobs with real progress: `Job` + append-only `JobEvent` tables, 202 + `GET /jobs/{id}`, live stream `GET /jobs/{id}/events` (SSE) | Every event comes from a real pipeline step and carries a measured fact; tests assert the exact event sequence; restart marks stuck jobs failed; AI down maps to 503 quickly |
| 3.3 | Lecture pipeline: summary, questions and the "זה יהיה במבחן" radar, every item with a timestamp; live progress in the UI | Radar = regex pre-filter + AI classification; items quote the transcript; "▶ 34:12" opens the transcript at that moment |
| 3.4 | Ask the lecture: backend retrieves segments (SQLite FTS5, trigram tokenizer), AI answers with citations | Every citation exists in the retrieved segments (validator); answers "לא נאמר בהרצאות" when unsupported; citations open the transcript at the time |
| 3.5 | Cmd+K search (Mantine Spotlight) over lectures, tasks and materials | Reuses the 3.4 index; keyboard only works end to end |
| 3.6 | Mock exam in the lecturer's style: learns format from past exams, generates a timed exam from the lectures | Per-topic results with "rewatch 34:10" links; questions saved into Practice |
| 3.7 | Readiness, Daily 10 (spaced repetition) with a streak heatmap, topic map | Deterministic score and schedule (no AI); untaught or unpractised topics shown red |
| 3.8 | Send to Hub from the Kitzur extension (Kitzur repo) + live arrival in the Hub | One click on the Zoom page creates the lecture; per-user token; extension never touches the AI service |
| 3.9 | Evals | Synthetic Hebrew cases: citation accuracy, refusal when unsupported, radar recall, Hebrew output; dated results in the README |
| 3.10 | Compose with 3 services, failure drills, runbook | AI port not published; AI down and backend down drills documented and tested |
| 3.11 | CI and release | `ci.yml` green, `scripts/clean-checkout.sh`, `v1.0.0-rc.1`, rehearsal, `v1.0.0` |

Cut order (last cut first): 3.7 topic map, 3.5, 3.7 heatmap, 3.6 timed mode. Never cut 3.2, 3.4, 3.9 to 3.11.

### Real progress, not a fake bar (stage 3.2 rules)
1. Events are written only where the work happens: a pipeline step starts or ends, the AI service reports a real stream event (request sent, characters received, validator retry), rows are saved.
2. Every event carries a measured fact (`segments: 42`, `chars_received: 3120`, `retry: 1`, `questions_saved: 8`). No timers, no estimated percentages; a percentage only when a real "done of total" exists (chunks 3 of 5).
3. Events are stored (`JobEvent`, append-only, server timestamps) and the live stream replays the same rows, so the UI shows exactly what the database records and a finished job can be audited later.
4. Heartbeats keep the connection open but are typed `heartbeat` and never move the progress display.
5. Tests drive the pipeline with a fake model and assert the exact event sequence and counts; one test removes a step and expects the sequence check to fail.

## Backlog (not required)
Route code splitting (bundle over 500 KB), calendar export, English locale, dark mode, task board drag and drop, listen to summaries (browser speech; dropped from EX3).

## Open questions for the lecturer
Submission channel; React frontend accepted; real anonymized lecture text in the repo; building on Kitzur.
