# AI Service

Small internal FastAPI service that runs Pydantic AI agents. It never touches SQLite and has no published port in Docker Compose: only `backend` calls it.

## Where things live

- `app/main.py`: HTTP endpoints (`/health`, `POST /answer/general`) and NDJSON streaming.
- `app/agents.py`: Pydantic AI agent definitions and `AI_MODEL` selection.
- `app/schemas.py`: request models and the stream event contract (`Started`, `Progress`, `Result`, `Failed`).

## How it works

1. `backend` prepares the prompt inputs (retrieved transcript segments, past exam text, or a student question) and sends them here.
2. This service runs the matching Pydantic AI agent and streams back one JSON object per line (`application/x-ndjson`):
   - `started` with the model name
   - zero or more `progress` events with `chars` received so far (real counts, never fake percentages)
   - one final `result` or `error` event
3. `backend/app/ai_client.py` validates every line and writes the corresponding `JobEvent` rows.

## Why we built it this way

- **Separate service, zero DB access:** Keeps prompts, model config, and LLM SDKs isolated from database logic, and matches the course architecture (only the backend touches SQLite).
- **NDJSON stream with a final `error` event:** Once FastAPI starts streaming, the HTTP status is already `200`. A mid-run model failure cannot turn into a `500`, so we emit a typed `error` event and let `backend` mark the job failed or retry it.
- **`AI_MODEL=test` by default (`defer_model_check=True`):** Tests and graders run the whole stack offline using Pydantic AI's `TestModel` with no API key and no network calls. Real runs set `AI_MODEL=openrouter:...` and `OPENROUTER_API_KEY` in `.env`.

## Local commands

```bash
uv sync
uv run fastapi dev --port 8001
uv run pytest                                        # offline only; real model calls are blocked
uv run ruff check . && uv run ruff format --check .
```
