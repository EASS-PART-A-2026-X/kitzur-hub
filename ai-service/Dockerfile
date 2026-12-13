# Kitzur Hub AI service image.
FROM python:3.14-slim

COPY --from=ghcr.io/astral-sh/uv:0.13.4 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PATH="/app/ai-service/.venv/bin:$PATH" \
    PYDANTIC_AI_NO_BANNER=1

# Built from the repo root (see docker-compose.yml) so the shared contracts package is in reach.
COPY contracts /app/contracts
WORKDIR /app/ai-service

# Dependencies first: this layer is cached until pyproject.toml, uv.lock or contracts change.
COPY ai-service/pyproject.toml ai-service/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

COPY ai-service/app ./app

# Non-root user; the service keeps no files, so it needs no volume.
RUN useradd --create-home --uid 10001 appuser
USER appuser

EXPOSE 8001
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=2)"

CMD ["fastapi", "run", "--host", "0.0.0.0", "--port", "8001"]
