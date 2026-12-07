"""The AI service client and GET /health/ai, with the AI service faked by MockTransport."""

import json
from collections.abc import Callable

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai_client import (
    TIMEOUT,
    AIClient,
    AIServiceBadOutput,
    AIServiceUnavailable,
    Progress,
    Result,
    Started,
    get_ai_client,
)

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


def refused(request: httpx.Request) -> httpx.Response:
    """Behave like a stopped AI service."""
    raise httpx.ConnectError("connection refused", request=request)


def silent(request: httpx.Request) -> httpx.Response:
    """Behave like an AI service that accepts the connection but never answers."""
    raise httpx.ReadTimeout("no answer", request=request)


FAILED_RUN = ndjson({"type": "started", "model": "m"}, {"type": "error", "detail": "x"})
GOOD = ndjson(
    {"type": "started", "model": "test"},
    {"type": "progress", "chars": 4},
    {"type": "progress", "chars": 9},
    {"type": "result", "answer": "תשובה כללית"},
)


def test_stream_yields_validated_events_in_order() -> None:
    """The client sends the question and yields every event up to the result."""
    sent: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        """Record the request and stream a good answer."""
        sent.append(json.loads(request.content))
        return httpx.Response(200, content=GOOD)

    stream = list(fake(handler).stream_general_answer("מה זה?"))

    assert sent == [{"question": "מה זה?"}]
    assert stream == [
        Started(type="started", model="test"),
        Progress(type="progress", chars=4),
        Progress(type="progress", chars=9),
        Result(type="result", answer="תשובה כללית"),
    ]


@pytest.mark.parametrize(
    "handler",
    [
        pytest.param(refused, id="refused"),
        pytest.param(lambda r: httpx.Response(500), id="crash-500"),
        pytest.param(silent, id="read-timeout"),
        pytest.param(lambda r: httpx.Response(200, content=FAILED_RUN), id="error-event"),
    ],
)
def test_unavailable(handler: Handler) -> None:
    """Outages and failed runs raise AIServiceUnavailable (a 503 for the user)."""
    with pytest.raises(AIServiceUnavailable):
        list(fake(handler).stream_general_answer("q"))


@pytest.mark.parametrize(
    "body",
    [
        pytest.param(b"not json\n", id="broken-line"),
        pytest.param(ndjson({"type": "progress", "chars": -1}), id="invalid-event"),
        pytest.param(ndjson({"type": "started", "model": "m"}), id="no-result"),
    ],
)
def test_bad_output(body: bytes) -> None:
    """A stream that breaks the contract raises AIServiceBadOutput (a 502)."""
    with pytest.raises(AIServiceBadOutput):
        list(fake(lambda r: httpx.Response(200, content=body)).stream_general_answer("q"))


def test_4xx_is_bad_output_not_unavailable() -> None:
    """A rejected request means the two services disagree about the contract."""
    with pytest.raises(AIServiceBadOutput):
        list(fake(lambda r: httpx.Response(422)).stream_general_answer("q"))


def test_timeouts_are_explicit() -> None:
    """Every phase has a limit; the httpx default (5 s) is too short for a model."""
    client = AIClient()
    assert client._http.timeout == TIMEOUT
    client.close()


def use_ai(client: TestClient, handler: Handler) -> None:
    """Make the app's AI client talk to ``handler``.

    Args:
        client: App test client.
        handler: Fake AI service.
    """
    app = client.app
    assert isinstance(app, FastAPI)
    app.dependency_overrides[get_ai_client] = lambda: fake(handler)


def test_health_ai_ok(client: TestClient) -> None:
    """A healthy AI service reports ok."""
    use_ai(client, lambda r: httpx.Response(200, json={"status": "ok"}))
    assert client.get("/health/ai").json() == {"status": "ok"}


def test_health_ai_down_is_503_and_crud_still_works(client: TestClient) -> None:
    """A stopped AI service is a 503, and the rest of the API keeps answering."""
    use_ai(client, refused)

    response = client.get("/health/ai")

    assert response.status_code == 503
    assert response.json() == {"detail": "AI service unavailable"}
    assert client.get("/health").status_code == 200
    assert client.get("/courses").status_code == 200
