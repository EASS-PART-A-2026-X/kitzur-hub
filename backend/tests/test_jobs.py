"""Jobs with real progress: exact event sequences, failures, restart, and the SSE stream."""

import asyncio
import json
from datetime import UTC, datetime

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.db import make_engine
from app.main import create_app
from app.models import Job, JobKind, JobStatus
from app.routers.jobs import event_stream
from tests.fake_ai import FAILED_RUN, GOOD, Handler, ndjson, refused, use_ai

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
    """Start a general-answer job against a fake AI stream.

    TestClient runs background tasks before returning, so the job has finished.

    Args:
        client: App test client.
        stream: What the fake AI service streams.

    Returns:
        The 202 response body.
    """
    use_ai(client, ai_service(stream))
    response = client.post("/jobs/general-answer", json=QUESTION)
    assert response.status_code == 202
    return response.json()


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
        fields = dict(line.split(": ", 1) for line in block.splitlines())
        messages.append((int(fields["id"]), fields["event"], json.loads(fields["data"])["data"]))
    return messages


def test_successful_run_records_the_exact_sequence(client: TestClient) -> None:
    """Every event comes from a real step and carries its measured fact."""
    job = run(client, GOOD)
    assert job["status"] == "queued"

    assert events(client, job["id"]) == [
        (1, "ai_request_sent", {"model": "test"}),
        (2, "chars_received", {"chars": 4}),
        (3, "chars_received", {"chars": 9}),
        (4, "answer_saved", {"chars": len("תשובה כללית")}),
    ]
    done = client.get(f"/jobs/{job['id']}").json()
    assert done["status"] == "done"
    assert done["result"] == {"answer": "תשובה כללית"}
    assert done["finished_at"] is not None


def test_failed_run_ends_with_a_failed_event(client: TestClient) -> None:
    """An error event from the AI service fails the job; no answer is saved."""
    job = run(client, FAILED_RUN)

    assert events(client, job["id"]) == [
        (1, "ai_request_sent", {"model": "m"}),
        (2, "failed", {"reason": "ai_unavailable"}),
    ]
    failed = client.get(f"/jobs/{job['id']}").json()
    assert failed["status"] == "failed"
    assert failed["result"] is None
    assert failed["error"] == "AI service unavailable"


def test_contract_break_fails_as_bad_output(client: TestClient) -> None:
    """A stream without a result is a contract break, not an outage."""
    job = run(client, ndjson({"type": "started", "model": "m"}))

    assert events(client, job["id"])[-1] == (2, "failed", {"reason": "ai_bad_output"})


def test_ai_down_is_503_and_no_job_is_created(client: TestClient) -> None:
    """The health check runs first, so a stopped AI service creates no doomed job."""
    use_ai(client, refused)

    response = client.post("/jobs/general-answer", json=QUESTION)

    assert response.status_code == 503
    assert response.json() == {"detail": "AI service unavailable"}
    assert client.get("/jobs/1").status_code == 404


def test_last_event_id_resumes_after_it(client: TestClient) -> None:
    """A reconnecting client gets only the events it has not seen."""
    job = run(client, GOOD)

    assert [m[0] for m in events(client, job["id"], last_event_id=2)] == [3, 4]


def test_invalid_question_is_422_with_no_ai_call(client: TestClient) -> None:
    """Validation happens before the AI service is contacted."""
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        """Record any call."""
        calls.append(request)
        return httpx.Response(200)

    use_ai(client, handler)
    assert client.post("/jobs/general-answer", json={"question": ""}).status_code == 422
    assert client.post("/jobs/general-answer", json={**QUESTION, "x": 1}).status_code == 422
    assert calls == []


def test_unknown_job_is_404(client: TestClient) -> None:
    """Both the state and the stream of a missing job are 404."""
    assert client.get("/jobs/99").status_code == 404
    assert client.get("/jobs/99/events").status_code == 404


def test_restart_fails_unfinished_jobs(db_url: str) -> None:
    """A job left running by a stopped process is failed on the next start."""
    engine = make_engine(db_url)
    with TestClient(create_app(db_url, seed_demo=False)):
        pass
    with Session(engine) as session:
        session.add(
            Job(
                kind=JobKind.GENERAL_ANSWER,
                status=JobStatus.RUNNING,
                input=QUESTION,
                created_at=datetime.now(UTC),
            )
        )
        session.commit()
    engine.dispose()

    with TestClient(create_app(db_url, seed_demo=False)) as restarted:
        job = restarted.get("/jobs/1").json()
        assert job["status"] == "failed"
        assert job["error"] == "interrupted by a restart"
        assert events(restarted, 1) == [(1, "failed", {"reason": "restart"})]


def test_heartbeat_is_typed_and_carries_no_progress(db_url: str) -> None:
    """While a job runs and nothing happens, the stream sends typed heartbeats only."""
    with TestClient(create_app(db_url, seed_demo=False)) as client:
        assert isinstance(client.app, FastAPI)
        engine = client.app.state.engine
        with Session(engine) as session:
            job = Job(
                kind=JobKind.GENERAL_ANSWER,
                status=JobStatus.RUNNING,
                input=QUESTION,
                created_at=datetime.now(UTC),
            )
            session.add(job)
            session.commit()
            session.refresh(job)
            assert job.id is not None
            job_id = job.id

        async def first_message() -> str:
            """Read one message from the stream of the idle running job."""
            stream = event_stream(engine, job_id, 0, poll=0.001, heartbeat=0.002)
            message = await anext(stream)
            await stream.aclose()
            return message

        assert asyncio.run(first_message()) == "event: heartbeat\ndata: {}\n\n"
