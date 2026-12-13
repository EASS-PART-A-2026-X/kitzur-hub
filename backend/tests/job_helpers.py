"""Helpers shared by the job route and stream tests."""

import json

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tests.fake_ai import Handler, use_ai

QUESTION = {"question": "מה זה BFS?"}


def ai_service(stream: bytes) -> Handler:
    """Fake AI service: healthy, and answers every question with ``stream``.

    Args:
        stream: NDJSON body for POST /answer/general.

    Returns:
        A MockTransport handler.
    """

    def handler(request: httpx.Request) -> httpx.Response:
        """Route by path like the real service."""
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok"})
        return httpx.Response(200, content=stream)

    return handler


def run(client: TestClient, stream: bytes) -> dict:
    """Enqueue a general-answer job and execute one worker cycle against ``stream``.

    Args:
        client: App test client (started with ``start_workers=False``).
        stream: What the fake AI service streams.

    Returns:
        The 202 response body.
    """
    use_ai(client, ai_service(stream))
    response = client.post("/jobs/general-answer", json=QUESTION)
    assert response.status_code == 202
    job = response.json()
    assert isinstance(client.app, FastAPI)
    assert client.app.state.services.workers.run_once("test-w1") is True
    return job


def events(client: TestClient, job_id: int, last_event_id: int | None = None) -> list[tuple]:
    """Read a job's event stream and return (id, type, data) per message.

    Args:
        client: App test client.
        job_id: Job id.
        last_event_id: Sent as ``Last-Event-ID`` when given.

    Returns:
        The messages in stream order.
    """
    headers = {} if last_event_id is None else {"Last-Event-ID": str(last_event_id)}
    response = client.get(f"/jobs/{job_id}/events", headers=headers)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    messages = []
    for block in filter(None, response.text.strip().split("\n\n")):
        seq, type_, data, at = parse_message(block)
        assert at.endswith("Z")
        messages.append((seq, type_, data))
    return messages


def parse_message(block: str) -> tuple[int, str, dict, str]:
    """Parse one SSE message into (id, event, data without its type, at).

    The type inside ``data`` must match the SSE ``event:`` name, so it is checked and dropped.
    """
    fields = dict(line.split(": ", 1) for line in block.strip().splitlines())
    payload = json.loads(fields["data"])
    data = payload["data"]
    assert data.pop("type") == fields["event"]
    return int(fields["id"]), fields["event"], data, payload["at"]
