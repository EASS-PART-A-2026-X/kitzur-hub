"""Jobs with real progress: queue routes, retries, startup recovery, health, and SSE stream."""

import asyncio
import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlmodel import Session

from app.db import make_engine
from app.job_payloads import GeneralAnswerInput
from app.main import create_app
from app.models.job import Job, JobKind, JobStatus
from app.pipelines.catalog import PIPELINES
from app.pipelines.general_answer import general_answer
from app.pipelines.registry import Pipeline
from app.queue.enqueue import claim, enqueue
from app.queue.settings import QueueSettings
from app.routers.jobs import event_stream
from tests.conftest import COURSE, FakeClock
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


def test_successful_run_records_the_exact_sequence(client: TestClient) -> None:
    """Every event comes from a real step and carries its measured fact."""
    job = run(client, GOOD)
    assert job["status"] == "queued"
    assert job["attempt"] == 0
    assert job["course_id"] is None
    assert job["created_at"].endswith("Z")

    assert events(client, job["id"]) == [
        (1, "queued", {"position": 1}),
        (2, "attempt_started", {"attempt": 1}),
        (3, "ai_request_sent", {"model": "test", "mode": "general"}),
        (4, "chars_received", {"chars": 4}),
        (5, "chars_received", {"chars": 9}),
        (6, "answer_saved", {"chars": len("תשובה כללית")}),
    ]
    done = client.get(f"/jobs/{job['id']}").json()
    assert done["status"] == "done"
    assert done["attempt"] == 1
    assert done["result"] == {"answer": "תשובה כללית"}
    assert done["created_at"].endswith("Z")
    assert done["finished_at"].endswith("Z")


def test_failed_run_ends_with_a_failed_event(db_url: str) -> None:
    """Retryable AI failures retry with backoff and fail with max_attempts once exhausted."""
    clock = FakeClock()
    app = create_app(db_url, seed_demo=False, start_workers=False, clock=clock)
    with TestClient(app) as client:
        use_ai(client, ai_service(FAILED_RUN))
        response = client.post("/jobs/general-answer", json=QUESTION)
        assert response.status_code == 202
        job = response.json()

        assert isinstance(client.app, FastAPI)
        assert client.app.state.services.workers.run_once("test-w1") is True
        clock.advance(2)
        assert client.app.state.services.workers.run_once("test-w1") is True
        clock.advance(4)
        assert client.app.state.services.workers.run_once("test-w1") is True

        assert events(client, job["id"]) == [
            (1, "queued", {"position": 1}),
            (2, "attempt_started", {"attempt": 1}),
            (3, "ai_request_sent", {"model": "m", "mode": "general"}),
            (4, "retry_scheduled", {"attempt": 1, "delay_seconds": 2, "reason": "ai_unavailable"}),
            (5, "attempt_started", {"attempt": 2}),
            (6, "ai_request_sent", {"model": "m", "mode": "general"}),
            (7, "retry_scheduled", {"attempt": 2, "delay_seconds": 4, "reason": "ai_unavailable"}),
            (8, "attempt_started", {"attempt": 3}),
            (9, "ai_request_sent", {"model": "m", "mode": "general"}),
            (10, "failed", {"reason": "max_attempts"}),
        ]
        failed = client.get(f"/jobs/{job['id']}").json()
        assert failed["status"] == "failed"
        assert failed["attempt"] == 3
        assert failed["result"] is None
        assert failed["error"] == "AI service unavailable"
        assert failed["finished_at"].endswith("Z")


def test_contract_break_fails_as_bad_output(client: TestClient) -> None:
    """A stream without a result is a contract break, failing immediately without retry."""
    job = run(client, ndjson({"type": "started", "model": "m"}))

    assert events(client, job["id"]) == [
        (1, "queued", {"position": 1}),
        (2, "attempt_started", {"attempt": 1}),
        (3, "ai_request_sent", {"model": "m", "mode": "general"}),
        (4, "failed", {"reason": "ai_bad_output"}),
    ]
    failed = client.get(f"/jobs/{job['id']}").json()
    assert failed["status"] == "failed"
    assert failed["attempt"] == 1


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

    assert [m[0] for m in events(client, job["id"], last_event_id=2)] == [3, 4, 5, 6]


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


def test_restart_recovers_unfinished_jobs(db_url: str, monkeypatch: pytest.MonkeyPatch) -> None:
    """Startup recovery requeues retry-safe prior-boot jobs and fails unsafe ones immediately."""
    clock = FakeClock()
    settings = QueueSettings()

    with TestClient(create_app(db_url, seed_demo=False, start_workers=False, clock=clock)):
        pass

    engine = make_engine(db_url)
    try:
        safe_job = enqueue(
            engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(**QUESTION), settings, clock
        )
        assert safe_job.id is not None
        assert claim(engine, "prior-boot-w1", settings, clock) is not None
    finally:
        engine.dispose()

    with TestClient(
        create_app(db_url, seed_demo=False, start_workers=False, clock=clock)
    ) as restarted:
        recovered = restarted.get(f"/jobs/{safe_job.id}").json()
        assert recovered["status"] == "queued"
        assert recovered["attempt"] == 1

        use_ai(restarted, ai_service(GOOD))
        assert isinstance(restarted.app, FastAPI)
        assert restarted.app.state.services.workers.run_once("restarted-w1") is True
        done = restarted.get(f"/jobs/{safe_job.id}").json()
        assert done["status"] == "done"
        assert done["attempt"] == 2
        assert done["result"] == {"answer": "תשובה כללית"}
        assert events(restarted, safe_job.id) == [
            (1, "queued", {"position": 1}),
            (2, "attempt_started", {"attempt": 1}),
            (3, "lease_expired", {"attempt": 1}),
            (4, "retry_scheduled", {"attempt": 1, "delay_seconds": 0, "reason": "lease_expired"}),
            (5, "attempt_started", {"attempt": 2}),
            (6, "ai_request_sent", {"model": "test", "mode": "general"}),
            (7, "chars_received", {"chars": 4}),
            (8, "chars_received", {"chars": 9}),
            (9, "answer_saved", {"chars": len("תשובה כללית")}),
        ]

    engine = make_engine(db_url)
    try:
        unsafe_job = enqueue(
            engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(**QUESTION), settings, clock
        )
        assert unsafe_job.id is not None
        assert claim(engine, "prior-boot-w2", settings, clock) is not None
    finally:
        engine.dispose()

    monkeypatch.setitem(
        PIPELINES,
        JobKind.GENERAL_ANSWER,
        Pipeline(run=general_answer, retry_safe=False, timeout_seconds=120),
    )
    with TestClient(
        create_app(db_url, seed_demo=False, start_workers=False, clock=clock)
    ) as restarted_unsafe:
        failed = restarted_unsafe.get(f"/jobs/{unsafe_job.id}").json()
        assert failed["status"] == "failed"
        assert failed["error"] == "Job lease expired"
        assert events(restarted_unsafe, unsafe_job.id) == [
            (1, "queued", {"position": 1}),
            (2, "attempt_started", {"attempt": 1}),
            (3, "lease_expired", {"attempt": 1}),
            (4, "failed", {"reason": "lease_expired"}),
        ]


def test_queue_full_is_429_with_retry_after(db_url: str) -> None:
    """Exceeding queue_max returns HTTP 429 with Retry-After header."""
    app = create_app(
        db_url,
        seed_demo=False,
        start_workers=False,
        queue_settings=QueueSettings(queue_max=2),
    )
    with TestClient(app) as client:
        use_ai(client, ai_service(GOOD))
        assert client.post("/jobs/general-answer", json=QUESTION).status_code == 202
        assert client.post("/jobs/general-answer", json=QUESTION).status_code == 202

        rejected = client.post("/jobs/general-answer", json=QUESTION)
        assert rejected.status_code == 429
        assert rejected.json() == {"detail": "Job queue is full, try again soon"}
        assert rejected.headers["retry-after"] == "5"

        assert isinstance(client.app, FastAPI)
        assert client.app.state.services.workers.run_once("test-w1") is True
        assert client.post("/jobs/general-answer", json=QUESTION).status_code == 202


def test_list_jobs_filters_by_course_and_status(client: TestClient) -> None:
    """GET /jobs orders newest first and filters by course_id, status, limit, and offset."""
    c1 = client.post("/courses", json=COURSE).json()["id"]
    c2 = client.post("/courses", json={**COURSE, "code": "EASS-2"}).json()["id"]

    assert isinstance(client.app, FastAPI)
    engine = client.app.state.services.engine
    settings = client.app.state.services.queue_settings
    clock = client.app.state.services.clock

    j1 = enqueue(
        engine,
        JobKind.GENERAL_ANSWER,
        GeneralAnswerInput(question="1"),
        settings,
        clock,
        course_id=c1,
    )
    assert j1.id is not None
    use_ai(client, ai_service(GOOD))
    assert client.app.state.services.workers.run_once("test-w1") is True

    j2 = enqueue(
        engine,
        JobKind.GENERAL_ANSWER,
        GeneralAnswerInput(question="2"),
        settings,
        clock,
        course_id=c2,
    )
    assert j2.id is not None
    use_ai(client, ai_service(ndjson({"type": "started", "model": "m"})))
    assert client.app.state.services.workers.run_once("test-w1") is True

    j3 = enqueue(
        engine,
        JobKind.GENERAL_ANSWER,
        GeneralAnswerInput(question="3"),
        settings,
        clock,
        course_id=c1,
    )
    j4 = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="4"), settings, clock)
    assert j3.id is not None and j4.id is not None

    all_jobs = client.get("/jobs").json()
    assert [item["id"] for item in all_jobs] == [j4.id, j3.id, j2.id, j1.id]
    assert all(item["created_at"].endswith("Z") for item in all_jobs)

    assert [item["id"] for item in client.get(f"/jobs?course_id={c1}").json()] == [j3.id, j1.id]
    assert [item["id"] for item in client.get("/jobs?status=done").json()] == [j1.id]
    assert [item["id"] for item in client.get("/jobs?status=failed").json()] == [j2.id]
    assert [item["id"] for item in client.get(f"/jobs?course_id={c1}&status=queued").json()] == [
        j3.id
    ]
    assert [item["id"] for item in client.get("/jobs?limit=2&offset=1").json()] == [j3.id, j2.id]


def test_health_jobs_reports_typed_stats(db_url: str, tmp_path: Path) -> None:
    """GET /health/jobs reports live workers, queue counts, and oldest queued age."""
    clock = FakeClock()
    app = create_app(db_url, seed_demo=False, start_workers=False, clock=clock)
    with TestClient(app) as client:
        assert client.get("/health/jobs").json() == {
            "workers_alive": 0,
            "queued": 0,
            "running": 0,
            "oldest_queued_seconds": None,
        }

        use_ai(client, ai_service(GOOD))
        assert client.post("/jobs/general-answer", json=QUESTION).status_code == 202
        clock.advance(10)
        assert client.post("/jobs/general-answer", json=QUESTION).status_code == 202
        clock.advance(5)

        assert client.get("/health/jobs").json() == {
            "workers_alive": 0,
            "queued": 2,
            "running": 0,
            "oldest_queued_seconds": 15.0,
        }

        assert isinstance(client.app, FastAPI)
        assert (
            claim(
                client.app.state.services.engine,
                "manual-w1",
                client.app.state.services.queue_settings,
                clock,
            )
            is not None
        )
        assert client.get("/health/jobs").json() == {
            "workers_alive": 0,
            "queued": 1,
            "running": 1,
            "oldest_queued_seconds": 5.0,
        }

    live_db_url = f"sqlite:///{tmp_path / 'live.db'}"
    live_app = create_app(
        live_db_url,
        seed_demo=False,
        start_workers=True,
        queue_settings=QueueSettings(workers=2, poll_seconds=0.05),
    )
    with TestClient(live_app) as live_client:
        health = live_client.get("/health/jobs").json()
        assert health["workers_alive"] == 2


def test_heartbeat_is_typed_and_carries_no_progress(db_url: str) -> None:
    """While a job runs and nothing happens, the stream sends typed heartbeats only."""
    with TestClient(create_app(db_url, seed_demo=False, start_workers=False)) as client:
        assert isinstance(client.app, FastAPI)
        engine = client.app.state.services.engine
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


def test_stream_follows_a_retry_to_the_end(db_url: str) -> None:
    """SSE stream stays open across retry_scheduled and delivers attempt 2 through done."""
    clock = FakeClock()
    streams = iter([FAILED_RUN, GOOD])
    app = create_app(db_url, seed_demo=False, start_workers=False, clock=clock)

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok"})
        return httpx.Response(200, content=next(streams))

    with TestClient(app) as client:
        use_ai(client, handler)
        response = client.post("/jobs/general-answer", json=QUESTION)
        assert response.status_code == 202
        job_id = response.json()["id"]

        assert isinstance(client.app, FastAPI)
        engine = client.app.state.services.engine
        workers = client.app.state.services.workers

        async def collect_live() -> list[tuple[int, str, dict, str]]:
            received: list[tuple[int, str, dict, str]] = []

            async def driver() -> None:
                await asyncio.sleep(0.01)
                assert workers.run_once("test-w1") is True
                await asyncio.sleep(0.02)
                clock.advance(2)
                assert workers.run_once("test-w1") is True

            task = asyncio.create_task(driver())
            try:
                async for block in event_stream(engine, job_id, 0, poll=0.005, heartbeat=10.0):
                    received.append(parse_message(block))
            finally:
                await task
            return received

        received = asyncio.run(collect_live())
        assert all(at.endswith("Z") for _, _, _, at in received)
        assert [(seq, kind, data) for seq, kind, data, _ in received] == [
            (1, "queued", {"position": 1}),
            (2, "attempt_started", {"attempt": 1}),
            (3, "ai_request_sent", {"model": "m", "mode": "general"}),
            (4, "retry_scheduled", {"attempt": 1, "delay_seconds": 2, "reason": "ai_unavailable"}),
            (5, "attempt_started", {"attempt": 2}),
            (6, "ai_request_sent", {"model": "test", "mode": "general"}),
            (7, "chars_received", {"chars": 4}),
            (8, "chars_received", {"chars": 9}),
            (9, "answer_saved", {"chars": len("תשובה כללית")}),
        ]


def test_openapi_documents_event_body(client: TestClient) -> None:
    """The event stream's 200 response points at the typed event body."""
    assert isinstance(client.app, FastAPI)
    spec = client.app.openapi()
    assert "JobEventPublic" in spec["components"]["schemas"]
    content = spec["paths"]["/jobs/{job_id}/events"]["get"]["responses"]["200"]["content"]
    # FastAPI also adds "type": "string" for a non-JSON response class; the $ref is what
    # openapi-typescript uses.
    assert content["text/event-stream"]["schema"]["$ref"] == "#/components/schemas/JobEventPublic"
