# AI Service

Small internal FastAPI service that runs Pydantic AI agents. It never touches SQLite and has no published port in Docker Compose: only `backend` calls it.

## Where things live

- `app/main.py`: HTTP endpoints (`/health`, `POST /answer/general`, `POST /answer/lecture`, `POST /templates/extract`, `POST /exams/generate-question`, `POST /exams/solve-parts`, the lecture analysis calls `POST /lecture/radar`, `/lecture/summary`, `/lecture/summary/overview`, `/lecture/tasks` and `/lecture/cards`, and `GET`/`PUT /mode`, plus `POST /embeddings` and `POST /rerank` from `app/retrieval.py`).
- `app/retrieval.py`: Search v2 OpenRouter proxy for `POST /embeddings` (`EMBEDDING_MODEL`, default `baai/bge-m3`) and batched `POST /rerank` (`RERANK_MODEL`, default `typesafe/jev-1.14`, on by default via `RERANK_ENABLED=true`). Returns `enabled=False` with zero network calls when `AI_MODEL=test` (or `RERANK_ENABLED=false` for rerank).
- `app/streams.py` and `app/run_events.py`: run an agent and turn it into NDJSON stream events (one shared retry loop for every structured agent).
- `app/agents/`: Pydantic AI agent definitions (`general.py`, `lecture.py`, `template.py`, `exam_generate.py`, `exam_solve.py`, and `lecture_radar.py`, `lecture_summary.py`, `lecture_overview.py`, `lecture_tasks.py`, `lecture_cards.py` for lecture analysis and practice cards).
- `app/mode.py`: the runtime AI mode (offline or live), switched with `PUT /mode`.
- `app/settings.py`: `AI_MODEL` and optional `EXAM_AI_MODEL` (blank by default so live runs reuse `AI_MODEL`, e.g. `meta/muse-ember-1.1`; ignored when `AI_MODEL=test`), retrieval model/flag settings, and per-agent model settings; `app/offline.py` and `app/offline_exam_drafts.py`: keyless offline `FunctionModel`s.
- `contracts/kitzur_contracts/`: shared request models and stream event contracts (`ai_stream.py`, `template_stream.py`, `exam_stream.py`, `search.py`).

## How it works

1. `backend` prepares the prompt inputs (retrieved transcript segments, past exam text, template question, or a student question) and sends them here.
2. This service runs the matching Pydantic AI agent and streams back one JSON object per line (`application/x-ndjson`):
   - `started` with the model name
   - zero or more `progress` events with `chars` received so far (real counts, never fake percentages)
   - structured endpoints (every one except `/answer/general`): a `validator_retry` event (`retry`, `reason`) when output validation rejects a draft and asks the model to retry
   - one final `result` or `error` event. On structured endpoints, `error` carries `code`: `"validation"` when output retries are exhausted (retrying the job would just pay for the same bad answer), `"provider"` for anything else
3. `backend/app/ai_client.py` validates every line and writes the corresponding `JobEvent` rows.

## Why we built it this way

- **Separate service, zero DB access:** Keeps prompts, model config, and LLM SDKs isolated from database logic, and matches the course architecture (only the backend touches SQLite).
- **NDJSON stream with a final `error` event:** Once FastAPI starts streaming, the HTTP status is already `200`. A mid-run model failure cannot turn into a `500`, so we emit a typed `error` event and let `backend` mark the job failed or retry it.
- **`AI_MODEL=test` by default (`defer_model_check=True`):** Tests and graders run the whole stack offline, on fixed demo answers, with no API key and no network calls. Real runs set `AI_MODEL=openrouter:...` (bare `vendor/model` OpenRouter slugs are also prefixed automatically) and `OPENROUTER_API_KEY` in `.env`; without the key the service starts offline.
- **Offline lecture answers use a `FunctionModel`:** `TestModel` fills every string with `"a"`, which never passes the citation check. With `AI_MODEL=test`, `lecture_agent` instead cites the first excerpt it gets (`S1`) with a real quote, so the demo shows working timestamp links. The seeded demo lectures are better than that: `app/recorded.py` replays the ready analysis answers in `app/recordings/` (one file per request, named by its hash; practice cards are one pool per lecture), and any other lecture falls back to the generated demo output. Put `[offline-unsupported]` in the question to see the "not in the lectures" path.
- **Grounding checked here and again in `backend`:** The output validator rejects unknown `segment_ref`s and allows one retry (`retries=1`). `backend` re-checks every citation before saving, so this layer catches most bad answers early but is not the last line of defense.
- **Hard output caps + low reasoning effort:** `max_tokens` is 2000 for lecture answers and 1000 for general answers, and OpenRouter requests cap `openrouter_reasoning` at `effort: "low"`. Reasoning models (such as `meta/muse-ember-1.1` and `z-ai/glm-5.3-flash`) require reasoning and count reasoning tokens inside `max_tokens`, so tighter limits caused `OutputTokenLimitExceeded` and mid-word Hebrew truncation.
- **`run_stream_events()`, not `run_stream()`, for lectures:** `run_stream()` cannot retry once the validator rejects streamed output. `run_stream_events()` streams the same deltas and runs the retry.

## Local commands

```bash
uv sync
uv run fastapi dev --port 8001
uv run pytest                                        # offline only; real model calls are blocked
uv run ruff check . && uv run ruff format --check .
```
