"""A fake AI service for backend tests: httpx.MockTransport handlers and canned streams."""

import json
from collections.abc import Callable

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai_client import AIClient, get_ai_factory

Handler = Callable[[httpx.Request], httpx.Response]


def ndjson(*events: dict) -> bytes:
    """Encode events the way the AI service streams them.

    Args:
        events: Event objects.

    Returns:
        One JSON object per line.
    """
    return "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in events).encode()


def fake(handler: Handler) -> AIClient:
    """Return a client whose AI service is ``handler``.

    Args:
        handler: Receives each request and returns the response.

    Returns:
        A client that never touches the network.
    """
    return AIClient(transport=httpx.MockTransport(handler))


def streaming(stream: bytes) -> AIClient:
    """Return a client whose AI service answers every request with ``stream``.

    Args:
        stream: NDJSON body to return.

    Returns:
        A client that never touches the network.
    """
    return fake(lambda _req: httpx.Response(200, content=stream))


def refused(request: httpx.Request) -> httpx.Response:
    """Behave like a stopped AI service."""
    raise httpx.ConnectError("connection refused", request=request)


def silent(request: httpx.Request) -> httpx.Response:
    """Behave like an AI service that accepts the connection but never answers."""
    raise httpx.ReadTimeout("no answer", request=request)


def use_ai(client: TestClient, handler: Handler) -> None:
    """Make every AI client the app opens talk to ``handler``.

    Args:
        client: App test client.
        handler: Fake AI service.
    """
    app = client.app
    assert isinstance(app, FastAPI)
    app.dependency_overrides[get_ai_factory] = lambda: lambda: fake(handler)


FAILED_RUN = ndjson({"type": "started", "model": "m"}, {"type": "error", "detail": "x"})
GOOD = ndjson(
    {"type": "started", "model": "test"},
    {"type": "progress", "chars": 4},
    {"type": "progress", "chars": 9},
    {"type": "result", "answer": "תשובה כללית"},
)
