"""Claiming jobs: order, availability and one worker per job."""

import threading
from datetime import timedelta

from sqlalchemy import Engine
from sqlmodel import Session

from app.events import FailureReason
from app.job_payloads import GeneralAnswerInput
from app.models.job import Job, JobKind, JobStatus
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.lease import Lease
from app.queue.settings import QueueSettings
from app.queue.transitions import Failure, retry_or_fail
from tests.conftest import FakeClock
from tests.queue_helpers import job_events


def test_claim_is_fifo_and_respects_available_at(engine: Engine) -> None:
    """Claim takes the oldest available queued job and skips future available_at."""
    clock = FakeClock()
    settings = QueueSettings()

    j1 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1")),
        settings,
        clock,
    )
    j2 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2")),
        settings,
        clock,
    )
    j3 = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3")),
        settings,
        clock,
    )
    assert j1.id is not None and j2.id is not None and j3.id is not None

    # Claim j1 and schedule retry with 2s backoff (available_at = t + 2s).
    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None and lease1.job_id == j1.id
    retry_or_fail(
        engine, lease1, Failure(FailureReason.AI_UNAVAILABLE, "down", True), settings, clock
    )

    clock.advance(1)
    c2 = claim(engine, "w1", settings, clock)
    c3 = claim(engine, "w1", settings, clock)
    assert c2 is not None and c2.job_id == j2.id
    assert c3 is not None and c3.job_id == j3.id
    assert claim(engine, "w1", settings, clock) is None

    clock.advance(1)
    c1_again = claim(engine, "w1", settings, clock)
    assert c1_again is not None and c1_again.job_id == j1.id
    assert c1_again.attempt == 2


def test_claim_records_attempt_started(engine: Engine) -> None:
    """Claim sets running fields, lease_until, and appends attempt_started."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=45)
    job = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="bfs")),
        settings,
        clock,
    )
    assert job.id is not None

    clock.advance(5)
    lease = claim(engine, "boot-w0", settings, clock)
    assert lease is not None
    assert lease == Lease(
        job_id=job.id,
        worker="boot-w0",
        attempt=1,
        kind=JobKind.GENERAL_ANSWER,
        input={"question": "bfs"},
        started_at=clock(),
    )

    with Session(engine) as session:
        loaded = session.get(Job, job.id)
        assert loaded is not None
        assert loaded.status == JobStatus.RUNNING
        assert loaded.worker == "boot-w0"
        assert loaded.attempt == 1
        assert loaded.started_at == clock()
        assert loaded.lease_until == clock() + timedelta(seconds=45)

    assert job_events(engine, job.id) == [
        (1, "queued", {"position": 1}),
        (2, "attempt_started", {"attempt": 1}),
    ]


def test_concurrent_claims_never_share_a_job(engine: Engine) -> None:
    """Four threads claiming 50 queued jobs receive 50 distinct job ids."""
    clock = FakeClock()
    settings = QueueSettings(queue_max=100)
    expected_ids: set[int] = set()
    for idx in range(50):
        job = enqueue(
            engine,
            JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question=str(idx))),
            settings,
            clock,
        )
        assert job.id is not None
        expected_ids.add(job.id)

    barrier = threading.Barrier(4)
    claimed_ids: list[int] = []
    errors: list[Exception] = []
    lock = threading.Lock()

    def worker(name: str) -> None:
        barrier.wait()
        try:
            while True:
                lease = claim(engine, name, settings, clock)
                if lease is None:
                    return
                with lock:
                    claimed_ids.append(lease.job_id)
        except Exception as exc:
            with lock:
                errors.append(exc)

    threads = [threading.Thread(target=worker, args=(f"w{i}",)) for i in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []
    assert len(claimed_ids) == 50
    assert set(claimed_ids) == expected_ids
