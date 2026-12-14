"""Job routes: a run's recorded events, failures, validation and restart recovery."""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db import make_engine
from app.job_payloads import GeneralAnswerInput
from app.main import create_app
from app.models.job import JobKind
from app.pipelines.catalog import PIPELINES
from app.pipelines.general_answer import general_answer
from app.pipelines.registry import Pipeline
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings
from tests.conftest import FakeClock
from tests.fake_ai import FAILED_RUN, GOOD, ndjson, refused, use_ai
from tests.job_helpers import QUESTION, ai_service, events, run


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
            engine,
            JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(**QUESTION)),
            settings,
            clock,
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
            engine,
            JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(**QUESTION)),
            settings,
            clock,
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
