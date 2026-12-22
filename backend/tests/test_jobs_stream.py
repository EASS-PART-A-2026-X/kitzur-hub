"""Job listing, queue health and the SSE stream (heartbeat, retries, OpenAPI body)."""

import asyncio
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.pool import QueuePool
from sqlmodel import Session

from app.job_payloads import GeneralAnswerInput
from app.main import create_app
from app.models.job import Job, JobKind, JobStatus
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings
from app.routers import jobs as jobs_router
from app.routers.jobs import event_stream
from tests.conftest import COURSE, FakeClock
from tests.fake_ai import FAILED_RUN, GOOD, ndjson, use_ai
from tests.job_helpers import QUESTION, ai_service, parse_message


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
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1"), course_id=c1),
        settings,
        clock,
    )
    assert j1.id is not None
    use_ai(client, ai_service(GOOD))
    assert client.app.state.services.workers.run_once("test-w1") is True

    j2 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2"), course_id=c2),
        settings,
        clock,
    )
    assert j2.id is not None
    use_ai(client, ai_service(ndjson({"type": "started", "model": "m"})))
    assert client.app.state.services.workers.run_once("test-w1") is True

    j3 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3"), course_id=c1),
        settings,
        clock,
    )
    j4 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="4")),
        settings,
        clock,
    )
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
            "recovered_on_startup": 0,
            "queue_max": QueueSettings().queue_max,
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
            "recovered_on_startup": 0,
            "queue_max": QueueSettings().queue_max,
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
            "recovered_on_startup": 0,
            "queue_max": QueueSettings().queue_max,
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


def test_open_stream_holds_no_database_connection(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """While the response body is being sent, the request has given its connection back."""
    held: list[int] = []

    async def stream(engine: Engine, _job_id: int, _after: int) -> AsyncGenerator[str]:
        """Count the connections in use from inside the open response."""
        assert isinstance(engine.pool, QueuePool)
        held.append(engine.pool.checkedout())
        yield "event: heartbeat\ndata: {}\n\n"

    monkeypatch.setattr(jobs_router, "event_stream", stream)
    use_ai(client, ai_service(GOOD))
    job_id = client.post("/jobs/general-answer", json=QUESTION).json()["id"]

    assert client.get(f"/jobs/{job_id}/events").status_code == 200
    assert held == [0]


def test_openapi_documents_event_body(client: TestClient) -> None:
    """The event stream's 200 response points at the typed event body."""
    assert isinstance(client.app, FastAPI)
    spec = client.app.openapi()
    assert "JobEventPublic" in spec["components"]["schemas"]
    content = spec["paths"]["/jobs/{job_id}/events"]["get"]["responses"]["200"]["content"]
    # FastAPI also adds "type": "string" for a non-JSON response class; the $ref is what
    # openapi-typescript uses.
    assert content["text/event-stream"]["schema"]["$ref"] == "#/components/schemas/JobEventPublic"
