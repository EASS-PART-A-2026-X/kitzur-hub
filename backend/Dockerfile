# Kitzur Hub backend image.
FROM python:3.14-slim

COPY --from=ghcr.io/astral-sh/uv:0.13.4 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PATH="/app/backend/.venv/bin:$PATH" \
    DATABASE_URL=sqlite:////app/data/app.db

# Built from the repo root (see docker-compose.yml) so the shared contracts package is in reach.
COPY contracts /app/contracts
WORKDIR /app/backend

# Dependencies first: this layer is cached until pyproject.toml, uv.lock or contracts change.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY backend/app ./app
COPY backend/alembic.ini ./
COPY backend/migrations ./migrations

# Non-root user. /app/data is created and owned by it before the volume is
# declared, so a new named volume inherits that ownership.
RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /app/data \
    && chown appuser:appuser /app/data
USER appuser
VOLUME /app/data

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"

# Uvicorn directly: "fastapi run" has neither flag.
# --timeout-graceful-shutdown: an open progress stream lasts as long as its job, so SIGTERM cuts it
#   after 2 s and the browser reconnects. With the 5 s the workers get, that is inside the 10 s
#   Docker waits before SIGKILL.
# --limit-concurrency: past 250 open connections or unfinished requests, the next one gets a quick
#   503. Each holds at most four file handles (socket, database, WAL), which fits the common limit
#   of 1024 per process.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "2", "--limit-concurrency", "250"]
