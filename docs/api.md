# API and domain reference

The backend API (`:8000`, behind `/api` in the app), the internal AI service contract, the job
queue and the rules of each domain object. Interactive docs: http://localhost:8000/docs.

## Data model

| Record  | Fields (type, limit)                                                                                                                                                               |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Course  | name (str, 1-80), code (str, 1-20), semester (str, 1-20), exam_date (date, optional)                                                                                               |
| Lecture | title (str, 1-200), held_on (date, optional), source_format (md/json/vtt/txt/youtube), segments (list of {start_sec, end_sec, speaker, text 1-5000}), duration_sec, sha256                 |
| Task    | title (str, 1-200), kind (hw/exam/project/quiz/other), due_at (local datetime, optional), weight_pct (0-100, optional), status (todo/doing/done), origin (manual/syllabus/lecture) |

## Endpoints

| Method             | Path                                               | Success       | Errors                  |
| ------------------ | -------------------------------------------------- | ------------- | ----------------------- |
| GET                | `/health`                                          | 200           |                         |
| GET                | `/health/ai` (is the AI service up?)               | 200           | 503                     |
| GET                | `/health/jobs` (worker count and queue depth)      | 200           |                         |
| GET                | `/jobs` (`?course_id=&lecture_id=&kind=&status=`)  | 200           | 422                     |
| POST               | `/jobs/general-answer`                             | 202           | 422, 429, 503           |
| POST               | `/courses/{id}/ask`                                | 202           | 404, 409, 422, 429, 503 |
| GET                | `/jobs/{id}`                                       | 200           | 404                     |
| GET                | `/jobs/{id}/events` (Server-Sent Events)           | 200           | 404                     |
| GET, POST          | `/courses`                                         | 200, 201      | 422                     |
| GET, PATCH, DELETE | `/courses/{id}`                                    | 200, 200, 204 | 404, 422                |
| GET                | `/courses/{id}/lectures`                           | 200           | 404                     |
| POST               | `/courses/{id}/lectures/import` (multipart `file`) | 201           | 404, 409, 413, 415, 422 |
| POST               | `/courses/{id}/lectures/import-link` (`{"url"}`)   | 201           | 404, 409, 422, 502, 503 |
| GET, PATCH, DELETE | `/lectures/{id}`                                   | 200, 200, 204 | 404, 422                |
| POST               | `/lectures/{id}/analyze`                           | 202           | 404, 409, 422, 429, 503 |
| GET                | `/lectures/{id}/analysis`                          | 200           | 404                     |
| POST               | `/lectures/{id}/tasks`                             | 201           | 404, 422                |
| GET                | `/courses/{id}/radar`                              | 200           | 404                     |
| GET, POST          | `/courses/{id}/tasks` (`?status=`)                 | 200, 201      | 404, 422                |
| GET, PATCH, DELETE | `/tasks/{id}`                                      | 200, 200, 204 | 404, 422                |
| GET                | `/calendar` (`?course_id=`)                        | 200           | 404, 422                |
| GET, POST          | `/courses/{id}/materials` (`?kind=`; multipart `file`, `kind`) | 200, 201 | 404, 409, 413, 415, 422, 503 |
| GET, PATCH, DELETE | `/materials/{id}`                                  | 200, 200, 204 | 404, 422                |
| GET, POST          | `/courses/{id}/questions` (`?lecture_id=&answer_type=`) | 200, 201 | 404, 422                |
| GET, DELETE        | `/questions/{id}`                                  | 200, 204      | 404                     |
| GET                | `/courses/{id}/practice` (`?count=&lecture_id=&answer_type=&question_id=`) | 200 | 404, 422 |
| POST               | `/courses/{id}/practice/generate` (`{"count", "lecture_id"}`) | 202 | 404, 409, 422, 429, 503 |
| GET                | `/courses/{id}/practice/summary` (`?lecture_id=`)  | 200           | 404                     |
| GET                | `/courses/{id}/practice/counts`                    | 200           | 404                     |
| POST               | `/questions/{id}/attempts`                         | 201           | 404, 422                |
| PATCH              | `/attempts/{id}/rubric`                            | 200           | 404, 422                |
| GET, PUT, DELETE   | `/courses/{id}/exam-template`                      | 200, 200, 204 | 404, 422                |
| POST               | `/courses/{id}/exam-template/confirm`              | 200           | 404                     |
| POST               | `/courses/{id}/exam-template/extract`              | 202           | 404, 409, 422, 429, 503 |
| POST               | `/courses/{id}/mock-exams/generate`                | 202           | 404, 409, 422, 429, 503 |
| GET                | `/courses/{id}/mock-exams`                         | 200           | 404                     |
| GET, DELETE        | `/mock-exams/{id}`                                 | 200, 204      | 404                     |
| GET, POST          | `/mock-exams/{id}/attempts`                        | 200, 201      | 404                     |
| GET                | `/mock-exam-attempts/{id}`                         | 200           | 404                     |
| POST               | `/mock-exam-attempts/{id}/check`                   | 200           | 404, 409, 422           |
| POST               | `/mock-exam-attempts/{id}/submit`                  | 200           | 404, 409, 422           |
| PATCH              | `/mock-exam-attempts/{id}/rubric`                  | 200           | 404, 409, 422           |
| POST               | `/mock-exams/{id}/questions/{qid}/parts/{part}/save-to-practice` | 201 | 404, 422          |
| GET, PUT           | `/ai/mode` (`{"mode": "offline"}` or `"live"`)     | 200           | 400, 403, 422, 502, 503 |

Paged lists (courses, lectures, tasks, materials, questions, jobs) accept `limit` (1-100, default 50) and `offset`. An id that is not a positive integer is a 422. Request bodies reject unknown fields. PATCH changes only the fields sent; `null` clears optional fields and is rejected for required ones.

## AI service contract

The AI service (`:8001`, internal) streams every agent run as NDJSON, one event per line:
`started` (model name), `progress` (`chars` of output received so far, a measured count), then exactly one
`result` or `error`. `POST /answer/general` takes `{"question": "..."}` (1-500 characters) and returns a short
general answer, which the backend labels as not from the lectures; the other endpoints are listed in
[ai-service/README.md](../ai-service/README.md). The backend's client (`app/ai_client.py`)
validates every event and maps failures: unreachable, timed out, 5xx or an `error` event become 503; a 4xx or a
line that breaks the contract becomes 502.

## Jobs and the queue

Slow AI work runs from a durable SQLite queue (`Job` + append-only `JobEvent`, WAL mode with `busy_timeout=5000`), worked by a bounded pool of daemon threads (`app/queue/`, `app/worker.py`, `app/pipelines/`). `POST` returns `202` with the queued job (or `503` at once when the AI service is down, or `429` with `Retry-After: 5` when the queue reaches `JOB_QUEUE_MAX`). A global sliding-window throttle (`backend/app/queue/throttle.py`), counted from one `job_usage` row per accepted job so that deleting a course gives no quota back, also caps AI calls per hour (`JOB_AI_CALLS_PER_WINDOW`, default `60`) and lecture summaries per hour (`JOB_SUMMARIES_PER_WINDOW`, default `20`) over `JOB_RATE_LIMIT_WINDOW_SECONDS` (default `3600`), answering `429` with `{"detail": {"code": "resource_exhausted", "scope": ..., "limit": ..., "window_seconds": ..., "retry_after_seconds": ..., "message": ...}}`, `Retry-After`, and `X-RateLimit-*` headers. Workers claim jobs atomically, renew their lease on every event, and fence every queue write by `(worker, attempt)` so a slow or stale worker can never overwrite a reclaimed job.

Transient failures on retry-safe pipelines schedule a retry with exponential backoff (`2 ** attempt` seconds, up to `JOB_MAX_ATTEMPTS`). Expired leases are swept back to `queued` (or `failed` for non-retry-safe kinds). On startup, prior-boot `running` jobs are recovered immediately when `JOB_RECOVER_ON_STARTUP=true` instead of waiting for the lease timeout. `GET /jobs` lists jobs newest first (filterable by `course_id` and `status`), and `GET /health/jobs` reports `workers_alive`, `queued`, `running`, and `oldest_queued_seconds`.

Each real step appends one stored event with a measured fact, never a timer or an estimate: `queued` (`position`), `attempt_started` (`attempt`), pipeline events (`ai_request_sent`, `chars_received`, `answer_saved`), `retry_scheduled`, `lease_expired`, or `failed` (`reason`). `GET /jobs/{id}/events` replays stored events, stays open across retries until the job ends (`done` or `failed`), sends a typed `heartbeat` after 15 s of silence, and supports `Last-Event-ID` resume. Try it: `curl -N localhost:8000/jobs/1/events`.

## Transcript import

| Extension | Source                                                                       |
| --------- | ---------------------------------------------------------------------------- |
| `.md`     | Kitzur extension, "Download transcript" (`**[HH:MM:SS] name:** text` blocks) |
| `.json`   | Raw Zoom recording-info response (`result.transcriptList`)                   |
| `.vtt`    | WebVTT captions, `Speaker: text` cues                                        |
| `.txt`    | Plain text, one segment per paragraph                                        |

- **Privacy:** only whitelisted fields are read, and speakers are stored as `lecturer` (the speaker with the most text), `student` or `unknown`, never by name (and shown in Hebrew in the UI).
- **Real transcripts in this repo** (`backend/app/seed_data/`) went through `backend/scripts/anonymize_transcript.py`: speakers become roles, and every participant name in the text, e-mail address and phone number is replaced by a placeholder. The Algorithms 1 lectures were then also edited by hand to remove identifying details. Raw files stay in the gitignored `private/` folder.
- **Duplicates:** the same transcript uploaded twice to one course returns 409 with the existing `lecture_id`.
- **Limits:** files are capped at 5 MB and 300,000 characters.

### From a YouTube link

`POST /courses/{id}/lectures/import-link` with `{"url": "..."}` reads the video's captions with
[`youtube-transcript-api`](https://pypi.org/project/youtube-transcript-api/) (no API key) and
stores them like an imported file (`source_format: "youtube"`).

- **Links:** `youtube.com/watch?v=`, `youtu.be/`, `/shorts/`, `/embed/`, `/live/`, on the `www`,
  `m` and `music` hosts. Anything else is `invalid_link`.
- **Captions:** Hebrew first, then English, then any track; manual captions win over
  auto-generated ones. Caption pieces are joined into blocks of up to 30 seconds. Captions have no
  speaker names, so every segment is `unknown`.
- **Title:** from YouTube's public oEmbed endpoint, otherwise `YouTube <video id>`.
- **Errors:** the detail is `{"message", "reason"}`: `invalid_link`, `video_unavailable` and
  `no_captions` (422), `blocked` (503), `fetch_failed` (502). Re-importing the same video is the
  usual 409.
- **Limits:** only videos with captions. YouTube blocks most cloud and datacenter IPs, so this
  works from a laptop or local Docker, not reliably from a hosted VM. The library is unofficial
  and can break when YouTube changes.

## Practice questions

- **Shape (question model v2):** a question has a prompt, optional `topic`, stimuli (text, table, graph, string or LaTeX formula, drawn by the frontend from data) and up to 12 parts. A part may hold one level of sub-parts; only leaf parts are answered. A question may belong to a lecture or to the whole course, and may reuse an earlier question's stimuli with `shared_stimulus_from_id` (same course only).
- **Answer types:** `choice` (2 to 6 distinct options and `correct_index`), `final` (the student solves on paper and types the result in one of four formats: `number` with a tolerance, `sequence`, `edge_list` or `exact_string`) and `rubric` (a model solution with rubric items worth the part's points). Nothing is graded by AI.
- **Final formats:** sequences and edge lists may be separated by commas, semicolons or spaces and wrapped in brackets; edges are written `A-B`, `A -> B` or `(A,B)`. Edge node names are case-insensitive, sequences are case-insensitive unless the key says otherwise. Text the server cannot read returns 422 with the part and a code (for example `edge_invalid`), shown under that part. For a mock exam the 422 also names the question (`question_id`, null in practice).
- **Points:** `choose_k` makes only the best k top-level parts count (the exam's "choose 2 of 3"); a question's points are the sum of its parts, or of the k largest. An attempt is correct when every counted part is right; a rubric part is right at half its points.
- **Practice sessions** (`GET /courses/{id}/practice`) serve the least practiced questions first, with random order among ties, and never include keys, explanations, model solutions or rubrics.
- **Attempts, in two steps:** `POST /questions/{id}/attempts` with `{"answers": [...]}` grades the choice and final parts and returns every key, plus each rubric part's model solution and rubric. Then `PATCH /attempts/{id}/rubric` with `{"rubric": [{"answer_type": "rubric", "part_id": "...", "ticked": [...]}]}` saves the ticked items and regrades the attempt. A question of rubric parts only is submitted with `{"answers": []}`.
- **Generated cards:** `POST /courses/{id}/practice/generate` queues one job per course that writes `count` (required) multiple-choice cards from one lecture; `lecture_id: null` means the newest lecture with a transcript.
- **Seed:** the EASS demo course ships with 15 hand-written questions.

## Course materials

Syllabus and past exams (`kind`: `syllabus` or `past_exam`) are stored as extracted text; the file itself is not kept.

| Extension | Handling |
|---|---|
| `.pdf` | Text layer via pypdf. Scanned (image-only) or password-protected PDFs return 422 |
| `.txt`, `.md` | UTF-8 text |

- **PDF limits:** a PDF with too many pages, or one that takes too long to read, returns 422. Only two PDFs are read at once; an upload that waits too long for its turn returns 503 (`backend/app/pdf_guard.py`).
- **Hebrew PDFs:** right-to-left PDFs often extract with mirrored parentheses (`)טקסט(`); complete mirrored pairs are swapped back. Pages that come out one word per line are joined into paragraphs, and other pages keep their line breaks.
- **Duplicates:** the same text uploaded twice to one course returns 409 with the existing `material_id`.
- **Past exam date:** a past exam may carry `exam_year` (2000 to 2100) and `exam_term` (for example `sem_b_moed_a`); a syllabus with either returns 422, and switching a past exam to a syllabus clears them. Past exams order newest first by these, not by upload time. PDFs also report `image_count`, the number of embedded images, whose content is not read.
- **Exam template:** one per course (`GET /courses/{id}/exam-template` returns `{"template": null | {...}, "past_exam_count": n}`). `PUT` with `{"spec": {...}, "confirm": false}` saves it unconfirmed unless `confirm` is true, and `POST .../confirm` confirms it. `POST .../extract` queues one `extract_template` job per course (422 without a past exam, 409 while one is active); the job sends the newest past exams to the AI and saves the extracted template unconfirmed.
- **Mock exams:** `POST /courses/{id}/mock-exams/generate` (optional body `{"title": "..."}`) queues one `generate_mock_exam` job per course; it needs a confirmed template (422 otherwise). The job writes the template's questions one at a time, checks each (structure, verbatim lecture quotes, no copying from past exams, backend solvers, and an independent second solve of choice and final parts), retries a failing question twice with the reason as feedback, and saves the exam when at least half the questions pass, with `warnings` naming every change. `GET /mock-exams/{id}` shows no key; an attempt starts on the server (starting again returns the attempt already in progress), `submit` grades every question and caps the total, and `PATCH .../rubric` ticks one question's rubric items afterwards. Saving a part to practice again returns the question it already became.
- **Checking a real file:** `uv run python -m scripts.extract_material <file>` prints what would be stored.
