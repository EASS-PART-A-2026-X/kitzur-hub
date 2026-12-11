# Ask the lecture (Stage 3.4)

How "Ask the lecture" works end to end, why we built it this way, and how we keep OpenRouter token spend low without cutting corners on reliability.

## The big picture

The student asks a question inside a course (across all lectures or scoped to one lecture). The app answers **only** from what the lecturer actually said, with clickable timestamp chips (`▶ 34:12`) that jump straight to that moment in the transcript. If the lectures never covered it, the app says `"לא נאמר בהרצאות"` and adds a short general AI answer clearly labelled as outside the lectures and never cited.

Flow across the three services:

```text
Frontend (Ask tab)
  │  POST /api/courses/{id}/ask  -> 202 { job_id }
  │  SSE  /api/jobs/{job_id}/events  (live steps + retry reset + reload reconnect)
  ▼
Backend (FastAPI + SQLite + WorkerPool)
  1. FTS5 trigram search over `segment_fts` (top 5 windowed excerpts, <= 4,500 chars)
  2a. 0 hits  -> POST /answer/general  (skip grounded prompt completely)
  2b. >0 hits -> POST /answer/lecture  (returns supported + citations, OR unsupported + general_answer)
  3. Hard citation validator in backend (every ref must exist in the retrieved set; unsupported -> citations=[])
  4. Commit result + final JobEvent atomically
  ▼
AI service (Pydantic AI)
  - Grounded lecture agent (structured output + 1 validator retry max)
  - General fallback agent
  - Streams real NDJSON events: started -> progress (chars) -> [validator_retry] -> result / error
```

## Key design choices

### 1. Where it lives
- **Dedicated 5th course tab** (`/courses/:courseId/ask`) with an optional lecture filter dropdown, plus a shortcut button on `LecturePage` that opens `/courses/:courseId/ask?lectureId=<id>`.
- **Recent Q&A list + reload reconnect:** On mount, the tab loads `GET /jobs?course_id=<id>&kind=ask_lecture`. If the latest job is `queued` or `running`, it reconnects to SSE automatically. Finished jobs stay visible below so a page refresh never loses an answer.
- **API route:** `POST /courses/{course_id}/ask` (matches the repo's nested resource routes). `POST /jobs/general-answer` stays untouched for existing queue tests and failure drills.

### 2. Retrieval in the backend (SQLite FTS5 `trigram`)
- Only the backend touches SQLite. The AI service never sees the database, only the selected excerpts.
- `segment_fts` is an FTS5 virtual table (`tokenize='trigram'`) storing `(text, course_id, lecture_id, seg_index)`.
- **Why `trigram`?** Hebrew words carry prefixes (`ב`, `ל`, `ה`, `מ`, `ו`, `ש`, `כ`) and plural/verb suffixes. A word tokenizer misses `בדוקר` when you search `דוקר`; `trigram` matches 3-character substrings out of the box.
- **Query building:** Strip punctuation and common Hebrew/English stop words, then run an `OR` query ranked by BM25 (strict `AND` on a natural question returns 0 hits far too often).
- **Short-term fallback (< 3 chars):** Trigram cannot index 2-character tokens like `AI` or `PR`. Those tokens are matched by a Python regex scan over the scoped segments: Latin tokens as whole words (`AI` never hits "again"), Hebrew 2-letter tokens as whole words with at most one prefix letter. Latin short-token hits rank ahead of BM25 hits (they are almost always the topic); Hebrew ones only fill in when nothing else matched. Common 2-letter Hebrew words (`שם`, `עד`, `כך`...) are stop words. Long segments are windowed around the position that covers the most informative query words, weighted by IDF, so filler like "המרצה אמר" cannot push the topic out of the excerpt.
- **Index sync:** Updated on lecture import and seed, backfilled on startup for any unindexed lectures, and explicitly deleted on `delete_lecture` and `delete_course` (SQLite `ON DELETE CASCADE` does not cascade into FTS5 virtual tables). Stage 3.12 (Cmd+K search) will reuse this same table.

### 3. Citation grounding and validation (two layers)
- Backend assigns each retrieved segment a short opaque ID (`S1`, `S2`, ..., `S5`). Small models cite short IDs much more accurately than raw lecture IDs or floating-point timestamps.
- **Layer 1 (AI service):** Pydantic AI output validator checks that every `segment_ref` is in the provided list and that `supported=True` has at least one citation. If the model slips, it gets at most **1 retry** (`retries=1`) and emits a real `validator_retry` stream event.
- **Layer 2 (Backend, source of truth):** Before saving the job result, the backend independently verifies every `segment_ref` against the retrieved segment map, checks that each `quote` appears in the retrieved excerpt (a citation whose quote does not is dropped and counted as `quotes_dropped` on `answer_saved`; with none left the job fails with `invalid_citation`, so fabricated words are never attributed to the lecturer). The AI service checks quotes too and spends its one retry on an invented quote, resolves each citation to `{ lecture_id, lecture_title, seg_index, start_sec, end_sec, speaker, quote }`, and enforces `citations = []` and `answer = None` whenever `supported` is false. This is the guard covered by our break-it test.

### 4. Deep links into the transcript (`▶ 34:12`)
- Citation chips navigate to `/lectures/:lectureId?seg=<seg_index>` (with `?t=<start_sec>` supported as a fallback for Stage 3.8 mock exams).
- `LecturePage` automatically expands pagination if `seg_index >= 200`, scrolls the target segment to the center of the viewport, and highlights it so the student lands on the exact block.

### 5. Live progress UI and error mapping
- Driven strictly by stored `JobEvent` rows over SSE (`queued` -> `attempt_started` -> `segments_retrieved` -> `ai_request_sent` -> `chars_received` -> optional `validator_retry` -> `answer_saved` / `failed`). No fake progress bar or guessed percentages.
- When a job retries and emits a new `attempt_started` with a higher `attempt`, the UI resets the current attempt's step log cleanly.
- Error mapping distinguishes:
  - `429` -> `"rate_limited"` (queue full, retry in a few seconds).
  - `503` with FastAPI JSON `detail` -> `"service_unavailable"` (AI service down).
  - nginx `502`/`503`/`504` without `detail` -> `"unreachable"` / `"unknown_outcome"` (backend down).

### 6. Offline / no-API-key demo (`AI_MODEL=test`)
- Pydantic AI's default `TestModel` outputs dummy strings (`"a"`) that fail real citation validation.
- When `AI_MODEL=test`, `/answer/lecture` runs on a deterministic offline Pydantic AI `FunctionModel`: it still exercises the real `Agent`, streaming, and validators, cites `"S1"` with a Hebrew demo excerpt when segments exist, and returns `supported=False` when none exist. Graders running `docker compose up` with no OpenRouter key get a working end-to-end demo including clickable `"▶ MM:SS"` links.

## How we cut LLM token spend (and keep it clean)

Real Hebrew lecture transcripts are noisy and verbose (Hebrew also tokenizes roughly 2x denser than English). Without guardrails, a single naive RAG question can easily burn 10,000+ tokens. Here is every cost guard built into 3.4:

| Leak | Guard we chose | Why it works |
|---|---|---|
| **Long raw segments (2,000-2,500 chars each)** | Top **5** segments max, **<= 4,500 chars** total, and **match-centered windowing** (~400 chars before + ~500 chars after the matched terms) for any segment > 900 chars | Cuts input tokens by ~65-75% while keeping the exact matching sentences and exact `seg_index`/`start_sec` |
| **Padding with weak hits** | Drop low-relevance tail matches when strong hits exist | Avoids paying input tokens for unrelated banter just to hit `K=5` |
| **0 retrieval hits wasting a grounded call** | If retrieval returns 0 segments, skip `/answer/lecture` and call `/answer/general` directly | ~80 input tokens instead of ~2,000 |
| **2nd LLM call when retrieved segments do not answer the question** | `/answer/lecture` returns `supported: false` + short `general_answer` in **one call**; backend still strips citations and sets `answer=None` | Eliminates a full second round-trip, second system prompt, and extra latency |
| **Verbose prompt framing** | Compact `[S1 \| MM:SS \| speaker] <excerpt>` lines instead of repeated JSON objects | Saves ~30-40% of prompt boilerplate tokens |
| **Rambling output (output tokens cost 3-5x input)** | Max **3 citations**, quotes <= **120 chars**, concise 3-5 sentence answers, `openrouter_reasoning={"effort": "low"}`, and `max_tokens` caps (`2000` lecture / `1000` general) | Reasoning models (e.g. `z-ai/glm-5.3-flash`) bill reasoning inside `max_tokens`; low effort + headroom prevents `OutputTokenLimitExceeded` and mid-word Hebrew truncation while keeping runs fast |
| **Retry loops** | `retries=1` hard cap on validator retries; exhausted validation emits `error` with `code="validation"` which the backend maps to a non-retryable `ai_bad_output` | Never spirals into 3-5 paid retries or 3x queue reruns on a bad generation |
| **Accidental double-clicks** | Disable submit while a course ask job is `queued` or `running` | Prevents duplicate concurrent LLM jobs from impatient clicks |

## What we intentionally did NOT add (YAGNI)
- **No vector DB or embedding pipeline:** FTS5 `trigram` lives inside the existing SQLite file, adds zero containers, zero embedding API cost, and handles Hebrew prefixes well on course-sized corpora (10-15 lectures).
- **No backend exact-string answer cache:** In a single-user study hub, showing recent Q&A history from `GET /jobs` already prevents re-asking recent questions without adding cache invalidation bugs or stale answers.
