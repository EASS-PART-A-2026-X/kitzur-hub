"""Tests for WorkerPool: run_once, retries, crash isolation, shutdown, and recovery."""

import threading
import time
from collections.abc import Iterator

import httpx
import pytest
from sqlalchemy import Engine
from sqlmodel import Session, SQLModel, col, select

from app.ai_client import AIClient
from app.db import make_engine
from app.job_payloads import GeneralAnswerInput
from app.models.job import Job, JobEvent, JobKind, JobStatus
from app.queue.enqueue import enqueue
from app.queue.settings import QueueSettings, utcnow
from app.worker import WorkerPool
from tests.conftest import FakeClock
from tests.fake_ai import FAILED_RUN, GOOD, fake


@pytest.fixture
def engine(db_url: str) -> Iterator[Engine]:
    """Create a fresh SQLite engine with tables and dispose it afterwards."""
    eng = make_engine(db_url)
    SQLModel.metadata.create_all(eng)
    try:
        yield eng
    finally:
        eng.dispose()


def _stream_ai(stream: bytes) -> AIClient:
    """Create a fake AI client returning ``stream`` on POST."""
    return fake(lambda _req: httpx.Response(200, content=stream))


def _events(engine: Engine, job_id: int) -> list[tuple[int, str, dict]]:
    """Return stored (seq, type, data) tuples for a job."""
    with Session(engine) as session:
        rows = session.exec(
            select(JobEvent).where(JobEvent.job_id == job_id).order_by(col(JobEvent.seq))
        ).all()
        return [(row.seq, row.type, row.data) for row in rows]


def _wait_until(predicate: object, timeout: float = 2.0) -> None:
    """Poll ``predicate`` until it returns truthy or fail after ``timeout`` seconds."""
    assert callable(predicate)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.01)
    raise AssertionError(f"Condition was not met within {timeout}s")


def test_run_once_completes_a_job(engine: Engine) -> None:
    """run_once claims one queued job, runs its pipeline, and returns False when empty."""
    clock = FakeClock()
    settings = QueueSettings()
    pool = WorkerPool(
        engine,
        lambda: _stream_ai(GOOD),
        settings,
        clock=clock,
        boot_id="boot1",
    )

    job = enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="מה זה BFS?"), settings, clock
    )
    assert job.id is not None

    assert pool.run_once("boot1-w1") is True
    assert pool.run_once("boot1-w1") is False

    with Session(engine) as session:
        done = session.get(Job, job.id)
        assert done is not None
        assert done.status == JobStatus.DONE
        assert done.attempt == 1
        assert done.worker is None
        assert done.lease_until is None
        assert done.result == {"answer": "תשובה כללית"}

    assert [ev[1] for ev in _events(engine, job.id)] == [
        "queued",
        "attempt_started",
        "ai_request_sent",
        "chars_received",
        "chars_received",
        "answer_saved",
    ]


def test_retryable_error_requeues_then_succeeds(engine: Engine) -> None:
    """Retryable JobError requeues with 2s backoff and succeeds on the next attempt."""
    clock = FakeClock()
    settings = QueueSettings(max_attempts=3)
    streams = iter([FAILED_RUN, GOOD])
    pool = WorkerPool(
        engine,
        lambda: _stream_ai(next(streams)),
        settings,
        clock=clock,
        boot_id="boot2",
    )

    job = enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="retry?"), settings, clock
    )
    assert job.id is not None

    assert pool.run_once("boot2-w1") is True
    with Session(engine) as session:
        queued = session.get(Job, job.id)
        assert queued is not None
        assert queued.status == JobStatus.QUEUED
        assert queued.attempt == 1

    # Not available yet before the 2s backoff expires.
    assert pool.run_once("boot2-w1") is False

    clock.advance(2)
    assert pool.run_once("boot2-w1") is True

    with Session(engine) as session:
        done = session.get(Job, job.id)
        assert done is not None
        assert done.status == JobStatus.DONE
        assert done.attempt == 2
        assert done.result == {"answer": "תשובה כללית"}

    assert [ev[1] for ev in _events(engine, job.id)] == [
        "queued",
        "attempt_started",
        "ai_request_sent",
        "retry_scheduled",
        "attempt_started",
        "ai_request_sent",
        "chars_received",
        "chars_received",
        "answer_saved",
    ]


def test_crash_fails_the_job_and_the_loop_survives(engine: Engine) -> None:
    """An unhandled exception fails the job as crash without killing the worker loop."""
    settings = QueueSettings(workers=1, poll_seconds=0.01)
    call_count = 0
    lock = threading.Lock()

    def flaky_ai() -> AIClient:
        nonlocal call_count
        with lock:
            call_count += 1
            current = call_count
        if current == 1:
            raise RuntimeError("unexpected boom")
        return _stream_ai(GOOD)

    job1 = enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1"), settings, utcnow
    )
    job2 = enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2"), settings, utcnow
    )
    assert job1.id is not None and job2.id is not None

    pool = WorkerPool(engine, flaky_ai, settings, clock=utcnow, boot_id="crash")
    pool.start()
    try:

        def both_finished() -> bool:
            with Session(engine) as session:
                j1 = session.get(Job, job1.id)
                j2 = session.get(Job, job2.id)
                return (
                    j1 is not None
                    and j2 is not None
                    and j1.status == JobStatus.FAILED
                    and j2.status == JobStatus.DONE
                )

        _wait_until(both_finished, timeout=1.5)
        assert pool.alive() == 1
    finally:
        pool.stop(timeout=2.0)

    with Session(engine) as session:
        failed = session.get(Job, job1.id)
        done = session.get(Job, job2.id)
        assert failed is not None and done is not None
        assert failed.status == JobStatus.FAILED
        assert failed.error == "Unexpected job error"
        assert done.status == JobStatus.DONE
        assert done.result == {"answer": "תשובה כללית"}

    assert _events(engine, job1.id)[-1][1:] == ("failed", {"reason": "crash"})


def test_stop_wakes_idle_workers_immediately(engine: Engine) -> None:
    """stop() sets both _stop and _wake so idle workers exit without waiting poll_seconds."""
    settings = QueueSettings(workers=2, poll_seconds=30.0)
    pool = WorkerPool(engine, lambda: _stream_ai(GOOD), settings, clock=utcnow, boot_id="idle")
    pool.start()
    try:
        _wait_until(lambda: pool.alive() == 2)
        time.sleep(0.02)
        started = time.monotonic()
        pool.stop(timeout=2.0)
        elapsed = time.monotonic() - started
        assert elapsed < 0.5
        assert pool.alive() == 0
    finally:
        pool.stop(timeout=2.0)


def test_stop_leaves_running_job_for_startup_recovery(engine: Engine) -> None:
    """A job left running on forced stop recovers immediately in the next boot's pool."""
    started = threading.Event()
    release = threading.Event()

    def blocking_handler(_request: httpx.Request) -> httpx.Response:
        started.set()
        release.wait(timeout=5.0)
        return httpx.Response(200, content=GOOD)

    settings = QueueSettings(workers=1, poll_seconds=0.01, recover_on_startup=True)
    job = enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="hang"), settings, utcnow
    )
    assert job.id is not None

    pool1 = WorkerPool(
        engine,
        lambda: fake(blocking_handler),
        settings,
        clock=utcnow,
        boot_id="boot1",
    )
    pool2 = WorkerPool(
        engine,
        lambda: _stream_ai(GOOD),
        settings,
        clock=utcnow,
        boot_id="boot2",
    )
    pool1.start()
    try:
        pool1.wake()
        assert started.wait(timeout=2.0)

        pool1.stop(timeout=0.05)
        with Session(engine) as session:
            running = session.get(Job, job.id)
            assert running is not None
            assert running.status == JobStatus.RUNNING
            assert running.worker == "boot1-w1"

        assert pool2.recover_on_startup() == 1
        with Session(engine) as session:
            recovered = session.get(Job, job.id)
            assert recovered is not None
            assert recovered.status == JobStatus.QUEUED
            assert recovered.worker is None

        assert pool2.run_once("boot2-w1") is True
        with Session(engine) as session:
            done = session.get(Job, job.id)
            assert done is not None
            assert done.status == JobStatus.DONE
            assert done.attempt == 2
            assert done.result == {"answer": "תשובה כללית"}

        event_types = [ev[1] for ev in _events(engine, job.id)]
        assert event_types == [
            "queued",
            "attempt_started",
            "lease_expired",
            "retry_scheduled",
            "attempt_started",
            "ai_request_sent",
            "chars_received",
            "chars_received",
            "answer_saved",
        ]
    finally:
        release.set()
        pool1.stop(timeout=2.0)
        pool2.stop(timeout=2.0)


def test_pool_threads_process_jobs_end_to_end(engine: Engine) -> None:
    """Two worker threads process multiple queued jobs concurrently to completion."""
    settings = QueueSettings(workers=2, poll_seconds=0.01)
    job_ids: list[int] = []
    for idx in range(4):
        job = enqueue(
            engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question=f"q{idx}"), settings, utcnow
        )
        assert job.id is not None
        job_ids.append(job.id)

    pool = WorkerPool(engine, lambda: _stream_ai(GOOD), settings, clock=utcnow, boot_id="e2e")
    pool.start()
    try:
        pool.wake()

        def all_done() -> bool:
            with Session(engine) as session:
                jobs = [session.get(Job, jid) for jid in job_ids]
                return all(j is not None and j.status == JobStatus.DONE for j in jobs)

        _wait_until(all_done, timeout=2.0)
        assert pool.alive() == 2
    finally:
        pool.stop(timeout=2.0)

    with Session(engine) as session:
        for jid in job_ids:
            done = session.get(Job, jid)
            assert done is not None
            assert done.status == JobStatus.DONE
            assert done.result == {"answer": "תשובה כללית"}
