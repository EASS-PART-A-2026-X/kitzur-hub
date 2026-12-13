# AI Service

Small internal FastAPI service that runs Pydantic AI agents. It never touches SQLite and has no published port in Docker Compose: only `backend` calls it.

## Where things live

- `app/main.py`: HTTP endpoints (`/health`, `POST /answer/general`, `POST /answer/lecture`).
- `app/streams.py`: runs an agent and turns it into NDJSON stream events.
- `app/agents/`: Pydantic AI agent definitions (`general.py`, and `lecture.py` with its citation validator).
- `app/settings.py`: `AI_MODEL` selection and per-agent model settings; `app/offline.py`: the keyless offline model.
- `contracts/kitzur_contracts/ai_stream.py` (shared package): request models and the stream event contracts (`Started`, `Progress`, `Result`, `Failed`, plus `ValidatorRetry` and `LectureResult` for lectures).

## How it works

1. `backend` prepares the prompt inputs (retrieved transcript segments, past exam text, or a student question) and sends them here.
2. This service runs the matching Pydantic AI agent and streams back one JSON object per line (`application/x-ndjson`):
   - `started` with the model name
   - zero or more `progress` events with `chars` received so far (real counts, never fake percentages)
   - `/answer/lecture` only: a `validator_retry` event (`retry`, `reason`) when the answer cited a segment we never sent, quoted words that are not in the cited excerpt, or missed a required field, and the model gets its one retry. Over-long quotes and extra citations are trimmed, not retried
   - one final `result` or `error` event. On `/answer/lecture`, `error` carries `code`: `"validation"` when the retry also failed (retrying the job would just pay for the same bad answer), `"provider"` for anything else
3. `backend/app/ai_client.py` validates every line and writes the corresponding `JobEvent` rows.

## Why we built it this way

- **Separate service, zero DB access:** Keeps prompts, model config, and LLM SDKs isolated from database logic, and matches the course architecture (only the backend touches SQLite).
- **NDJSON stream with a final `error` event:** Once FastAPI starts streaming, the HTTP status is already `200`. A mid-run model failure cannot turn into a `500`, so we emit a typed `error` event and let `backend` mark the job failed or retry it.
- **`AI_MODEL=test` by default (`defer_model_check=True`):** Tests and graders run the whole stack offline using Pydantic AI's `TestModel` with no API key and no network calls. Real runs set `AI_MODEL=openrouter:...` (bare `vendor/model` OpenRouter slugs are also prefixed automatically) and `OPENROUTER_API_KEY` in `.env`.
- **Offline lecture answers use a `FunctionModel`:** `TestModel` fills every string with `"a"`, which never passes the citation check. With `AI_MODEL=test`, `lecture_agent` instead cites the first excerpt it gets (`S1`) with a real quote, so the demo shows working timestamp links. Put `[offline-unsupported]` in the question to see the "not in the lectures" path.
- **Grounding checked here and again in `backend`:** The output validator rejects unknown `segment_ref`s and allows one retry (`retries=1`). `backend` re-checks every citation before saving, so this layer catches most bad answers early but is not the last line of defense.
- **Hard output caps + low reasoning effort:** `max_tokens` is 2000 for lecture answers and 1000 for general answers, and OpenRouter requests cap `openrouter_reasoning` at `effort: "low"`. Reasoning models (such as `z-ai/glm-5.3-flash`) require reasoning and count reasoning tokens inside `max_tokens`, so tighter limits caused `OutputTokenLimitExceeded` and mid-word Hebrew truncation.
- **`run_stream_events()`, not `run_stream()`, for lectures:** `run_stream()` cannot retry once the validator rejects streamed output. `run_stream_events()` streams the same deltas and runs the retry.

## Local commands

```bash
uv sync
uv run fastapi dev --port 8001
uv run pytest                                        # offline only; real model calls are blocked
uv run ruff check . && uv run ruff format --check .
```
