# Decision log

Append one line per decision: date, decision, short reason. Never edit old lines; supersede them.

| Date | Decision | Why |
|---|---|---|
| 2026-10-26 | Product: Kitzur Hub, a per-course study hub; solo | Real use by the owner; builds on Kitzur |
| 2026-10-26 | Three services: React frontend, FastAPI backend (only one touching SQLite), Pydantic AI service | Course requirement |
| 2026-10-26 | Hebrew content, RTL UI | Real HIT Zoom transcripts are Hebrew |
| 2026-10-26 | Kitzur extension stays standalone; the hub imports downloaded transcript files | Graders have no Zoom access; "Send to Hub" later |
| 2026-10-26 | Practice is multiple choice and flashcards only | Deterministic grading |
| 2026-10-26 | AI extracts facts from syllabus and exams; code computes readiness | Grounded, testable feedback |
| 2026-10-26 | Real model: GLM via OpenRouter, optional; tests use TestModel | Owner's current model; graders need no key |
| 2026-10-26 | Long AI calls run as background jobs (202 + polling) | Summaries take 1 to 3 minutes |
| 2026-10-26 | AI features output HTML documents rendered by templates from stored JSON | Viewable anywhere; the model never writes markup |
| 2026-10-26 | Backend: uv, Python 3.14, SQLModel + SQLite, nested list routes, cascade deletes | Course reference stack |
| 2026-10-26 | Lecture segments stored as JSON; speakers stored as roles only | Read whole; privacy |
| 2026-10-26 | Task deadlines are Israel wall-clock times without a zone | Course deadlines are published that way |
| 2026-10-30 | Seed = the EASS course with its real lectures, anonymized by `backend/scripts/anonymize_transcript.py` | Realistic demo data without personal data |
| 2026-10-30 | Frontend: Mantine, TanStack Query, React Router, i18next with typed keys, Biome, types generated from OpenAPI | Owner request: separation of concerns, constants, hooks, i18n |
| 2026-10-30 | Materials (PDF/TXT/MD) in EX2, AI analysis in EX3 | Surface the Hebrew PDF risk early |
| 2026-10-30 | Docker Compose with 2 services already in EX2 | One command for graders |
| 2026-10-30 | Server grades answers; practice serves least practiced questions first | Server owns the truth; prepares EX3 weighting |
| 2026-11-05 | nginx serves the app and proxies `/api` | Same origin, no CORS |
| 2026-11-05 | Displayed user text uses `dirOf()` instead of `dir="auto"` | Mixed Hebrew/English strings rendered backwards |
| 2026-11-05 | TypeScript pinned to 5.9 | openapi-typescript needs the TypeScript 5 compiler API |
| 2026-11-05 | One stage = one branch = one PR; stacked PRs merged oldest first with merge commits | Easy review |
| 2026-11-23 | The repo is the project memory: `AGENTS.md`, `docs/plan.md`, `docs/decisions.md`, `docs/progress.json`, all public | Works for every tool and parallel session; graders may see it |
| 2026-11-23 | No AI attribution in commits or PRs, enforced by a `commit-msg` hook | Owner rule |
| 2026-11-26 | EX3 centrepiece: "your lecturer, searchable": Ask the lecture (cited answers), exam-hint radar, mock exam in the lecturer's style, Send to Hub, timestamp links | Uses the data only Kitzur has; makes the AI features evaluable |
| 2026-11-26 | Retrieval (FTS5 trigram) runs in the backend; the AI service only receives the selected segments | Only the backend touches the database |
| 2026-11-26 | Live progress comes from stored job events of real pipeline steps, each with a measured fact | No fabricated progress; auditable |
| 2026-11-26 | Also in EX3: Cmd+K search, Daily 10 with streak heatmap, topic map. Dropped: text-to-speech | Owner choice |
| 2026-11-26 | Zoom deep links only if the 3.0 spike proves HIT's player supports a start time | Not verified yet |
| 2026-12-04 | No Zoom deep links in EX3: "▶ 34:12" opens the Hub transcript at that moment | The owner's spike could not open HIT's player at a start time |
| 2026-12-04 | Send to Hub from the Kitzur extension removed from EX3 (backlog) | Graders cannot test it without HIT Zoom access; time goes to the mock exam |
| 2026-12-04 | Unsupported questions answer "לא נאמר בהרצאות" plus a short general AI answer, labelled as not from the lectures and never cited | Still useful to the student, without passing AI knowledge off as the lecturer's |
| 2026-12-04 | Mock exam is the EX3 centrepiece: first mode is pattern variants of the newest exams' questions; fresh questions on topics later | Course exams keep the same structure for years; variants are closest to the real exam and can be checked |
| 2026-12-04 | Question model v2: exam, question, part, sub-part with points, "choose k of n" and a cap; stimuli stored as data (table, graph, string, LaTeX) and drawn by the frontend | Real exams (Algorithms 1) need all of these |
| 2026-12-04 | Three answer types: `choice` and `final` graded by code, `rubric` self-graded against a model solution; no AI grading of free text. Supersedes "multiple choice and flashcards only" for practice | Keeps grading deterministic while covering proofs and math |
| 2026-12-04 | Answer keys for computational parts come from a backend solver library (fixed code); without a solver the AI solves twice and a mismatch drops the part | AI-generated math is often wrong |
| 2026-12-04 | One exam template per course, from the newest exam, older exams weigh less; the owner confirms it | Formats change slowly over years |
| 2026-12-04 | Real exams stay in `private/`; committed evals and demo data use synthetic exams in the same structure; evals run offline by replaying recorded outputs | Rule 7; graders run evals without a key |
| 2026-12-04 | The AI service joins Compose in 3.1 and basic CI comes right after it | Catch integration and regression problems early, not in the last week |
| 2026-12-06 | Graders see the mock exam on a seeded synthetic "Algorithms 1 (demo)" course: synthetic lecture segments and a synthetic past exam in the real structure, next to the EASS course | The EASS course has no past exam; real exams and transcripts stay private |
| 2026-12-06 | AI stream contract: NDJSON events `started`, `progress` (`chars` received), then one `result` or `error`; the backend maps outages and `error` events to 503, contract breaks to 502 | One shape for every agent; measured progress for the 3.3 job events |
| 2026-12-06 | First agent is the general answer (`POST /answer/general`), used by 3.4; `GET /health/ai` probes the AI service without touching the database | A real agent proves the contract; the probe gives drills and the runbook a check |
| 2026-12-06 | Jobs: `Job` + append-only `JobEvent` (per-job `seq` = SSE id); work runs as a FastAPI background task with its own session and AI client; final event and final status commit together | Readers never see a finished job without its last event; `Last-Event-ID` resume for free |
| 2026-12-06 | First job is the general answer (`POST /jobs/general-answer`), a temporary home until 3.4 puts retrieval in front of it; a failing AI health check returns 503 before any job is created | Option A chosen by the owner: real events from day one |
| 2026-12-06 | SSE polls the stored events every 0.25 s and sends a typed `heartbeat` after 15 s of silence; `X-Accel-Buffering: no` keeps nginx from buffering | Simple and auditable; checked live through nginx |
| 2026-12-07 | Stage 3.3b (SQLite durable job queue, bounded workers, leases + fencing, DB-capable `Context` with atomic `on_commit`, `429` backpressure, immediate prior-boot recovery) sits before 3.4 | Four upcoming stages (3.4, 3.7, 3.8, 3.10) run as jobs with DB access; putting the runner in now avoids rewriting them later |
| 2026-12-07 | Jobs run from a durable SQLite queue worked by a bounded daemon thread pool (`app/queue.py`, `app/worker.py`, `app/pipelines.py`) with atomic claim, lease renewal, `(worker, attempt)` fencing, backoff retries, atomic `on_commit`, and immediate prior-boot recovery. Supersedes the 2026-12-06 FastAPI background-task and restart-fails decisions | Prevents stuck jobs, duplicate runs, unbounded concurrency, and orphan domain rows across EX3 pipelines, while keeping a clean scale-out path to Postgres |
| 2026-12-07 | Full job queue returns HTTP 429 with `Retry-After: 5`; `Job`/`JobEvent` timestamps use `UTCDateTime` (naive UTC in SQLite, aware UTC with `Z` in JSON) | Keeps 429 queue backpressure distinct from 503 AI outages in frontend error mapping, and keeps SQLite date comparisons and Israel-time frontend formatting exact |
| 2026-12-08 | Ask the lecture lives in a dedicated 5th course tab (`/courses/:courseId/ask`) with optional single-lecture scope, a shortcut from `LecturePage`, and `POST /courses/{course_id}/ask` (keeping `POST /jobs/general-answer` intact); `GET /jobs` adds an optional `kind` filter | Matches nested-resource routes, gives live SSE progress and recent Q&A history room to breathe, and keeps 3.3b drills working |
| 2026-12-08 | Retrieval uses an FTS5 `trigram` virtual table (`segment_fts`) synced on import, seed, startup backfill, and delete, querying stop-word-filtered `OR` tokens with BM25 plus a scoped `LIKE` fallback for <3-char terms (e.g. `AI`) | Trigram handles Hebrew prefixes naturally, `OR` avoids 0-hit natural questions, explicit cleanup covers SQLite's non-cascading FTS5 tables, and the index is reusable by 3.12 Cmd+K |
| 2026-12-08 | Token-cost controls for Ask the lecture: top 5 segments capped at ~4,500 chars with match-centered windowing for long segments (>900 chars), compact `[S1 | MM:SS]` refs, max 3 citations (<=120 char quotes), `max_tokens` caps (600 lecture / 250 general), max 1 validator retry, and single-call unsupported fallback when segments were retrieved (0-hit fast path still calls `/answer/general`) | Real lecture segments reach 2,500 chars; windowing and single-call fallback cut input/output token spend by ~65-75% without losing grounding or citation validation |
| 2026-12-08 | Citation deep links use `/lectures/:lectureId?seg=<index>` (with `?t=<sec>` fallback), auto-expanding pagination, scrolling into view and highlighting the segment; `AI_MODEL=test` uses a deterministic offline Pydantic AI `FunctionModel` for `/answer/lecture` | Guarantees deep links work even past segment 200 and lets graders without an API key exercise real cited answers and timestamp jumps |
| 2026-12-09 | Live OpenRouter tuning: `ai-service` normalizes bare `vendor/model` `AI_MODEL` slugs to `openrouter:<slug>`, caps OpenRouter reasoning at `effort: "low"`, raises `max_tokens` to 2000 (lecture) / 1000 (general), and `search.py` merges 2-char token matches even when longer words hit FTS5 | Live validation against `z-ai/glm-5.3-flash` showed mandatory reasoning tokens starving 250/600 token caps (`OutputTokenLimitExceeded` and mid-word Hebrew truncation) and 2-char queries like `AI` being dropped alongside longer Hebrew words |
| 2026-12-10 | Redesign "Night Studio" (spec `docs/superpowers/specs/2026-12-10-night-studio-redesign-design.md`): dark only in EX3, one yellow accent, Frank Ruhl Libre for the lecturer's quotes, IBM Plex Sans Hebrew and Mono, Mantine restyled through tokens, an AI-look ban list | Owner rejects the stock Mantine look; the 5-minute demo video comes first |
| 2026-12-10 | The side column is the course (switcher, lectures list, Tasks, Materials, Practice, Mock exam); the Desk is one course's home and the app opens on the last course; course card grid and course tabs removed | Owner choice; one navigation model for the demo story |
| 2026-12-10 | The Desk's next step is a fixed rule: a task due within 3 days or overdue, else the newest unopened lecture, else a mock exam | Deterministic, no AI, never empty on video |
| 2026-12-10 | Stage 3.3c (redesign) runs now in its own worktree; stages 3.4 onward build in the new system | Avoids building screens twice before the video |
| 2026-12-11 | The side column has no "Mock exam" link until stage 3.8 ships the route; until then the Desk's mock-exam step opens Practice | No dead links in the demo; the spec's link arrives with its page |
| 2026-12-11 | Corrects the 2026-12-08 retrieval and cost rows: short tokens use a Python regex scan (not SQL `LIKE`), Hebrew 2-letter words are whole-word and never outrank BM25, windows centre on IDF-weighted query words, and prompt lines are `[S1 \| MM:SS \| speaker]` | Review of PR #19 found filler words outranking topics and docs that no longer matched the code |
| 2026-12-11 | A citation quote that is not in its excerpt is dropped (counted as `quotes_dropped`), not replaced by excerpt text; an answer with no grounded quote fails. The AI service retries invented quotes, trims long quotes and extra citations instead of failing schema validation, and reports only spent output retries as `validation` | A replaced quote made an invented answer look sourced; schema failures burned the one retry silently |
| 2026-12-11 | One active ask per course is enforced by the server (409, checked under the enqueue write lock); the UI shows its "still in progress" note | A second tab or a reload race could pay for two answers |
