"""Recovery: sweeping expired leases and requeueing jobs from earlier boots."""

import threading
from datetime import timedelta

from sqlalchemy import Engine
from sqlmodel import Session

from app.events import FailureReason
from app.job_payloads import GeneralAnswerInput
from app.models.job import Job, JobKind, JobStatus
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.recovery import recover_previous_boots, sweep_expired
from app.queue.settings import QueueSettings
from app.queue.transitions import Failure, retry_or_fail
from tests.conftest import FakeClock
from tests.queue_helpers import job_events


def test_sweep_requeues_expired_retry_safe_job(engine: Engine) -> None:
    """Expired leases on retry-safe jobs are swept back to queued with backoff."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60, max_attempts=3)
    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q")),
        settings,
        clock,
    )
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None

    # At exact lease_until boundary, the lease has not expired yet.
    clock.advance(60)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 0

    clock.advance(1)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1

    with Session(engine) as session:
        job = session.get(Job, lease.job_id)
        assert job is not None
        assert job.status == JobStatus.QUEUED
        assert job.worker is None
        assert job.lease_until is None
        assert job.started_at is None
        assert job.available_at == clock() + timedelta(seconds=2)

    assert job_events(engine, lease.job_id)[-2:] == [
        (3, "lease_expired", {"attempt": 1}),
        (4, "retry_scheduled", {"attempt": 1, "delay_seconds": 2, "reason": "lease_expired"}),
    ]


def test_sweep_fails_expired_unsafe_job(engine: Engine) -> None:
    """Expired leases on non-retry-safe jobs fail directly with reason lease_expired."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60, max_attempts=3)
    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q")),
        settings,
        clock,
    )
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None

    clock.advance(61)
    assert sweep_expired(engine, settings, clock, lambda _: False) == 1

    with Session(engine) as session:
        job = session.get(Job, lease.job_id)
        assert job is not None
        assert job.status == JobStatus.FAILED
        assert job.worker is None
        assert job.lease_until is None
        assert job.finished_at == clock()
        assert job.error is not None

    assert job_events(engine, lease.job_id)[-2:] == [
        (3, "lease_expired", {"attempt": 1}),
        (4, "failed", {"reason": "lease_expired"}),
    ]


def test_concurrent_sweeps_do_not_double_requeue_or_clobber_reclaimed_job(engine: Engine) -> None:
    """Racing sweepers sweep each expired job once and never clobber a reclaimed lease."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60, max_attempts=3)
    job_ids: list[int] = []
    for idx in range(5):
        job = enqueue(
            engine,
            JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question=str(idx))),
            settings,
            clock,
        )
        assert job.id is not None
        job_ids.append(job.id)
        assert claim(engine, f"w{idx}", settings, clock) is not None

    clock.advance(61)
    barrier = threading.Barrier(4)
    counts: list[int] = []
    errors: list[Exception] = []
    lock = threading.Lock()

    def sweeper() -> None:
        barrier.wait()
        try:
            swept = sweep_expired(engine, settings, clock, lambda _: True)
            with lock:
                counts.append(swept)
        except Exception as exc:
            with lock:
                errors.append(exc)

    threads = [threading.Thread(target=sweeper) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []
    assert sum(counts) == 5
    for jid in job_ids:
        expired_events = [ev for ev in job_events(engine, jid) if ev[1] == "lease_expired"]
        assert len(expired_events) == 1

    # Reclaiming after backoff sets a fresh lease; a sweep must not clobber it.
    clock.advance(2)
    reclaimed = claim(engine, "w-fresh", settings, clock)
    assert reclaimed is not None
    assert sweep_expired(engine, settings, clock, lambda _: True) == 0
    with Session(engine) as session:
        loaded = session.get(Job, reclaimed.job_id)
        assert loaded is not None
        assert loaded.status == JobStatus.RUNNING
        assert loaded.worker == "w-fresh"
        assert loaded.attempt == 2


def test_recover_previous_boots_requeues_immediately_without_waiting_for_lease(
    engine: Engine,
) -> None:
    """Startup recovery sweeps prior-boot RUNNING jobs immediately, leaving current-boot jobs."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60, max_attempts=3)

    prior_job = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="prior")),
        settings,
        clock,
    )
    current_job = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="current")),
        settings,
        clock,
    )
    assert prior_job.id is not None and current_job.id is not None

    prior_lease = claim(engine, "oldboot-w0", settings, clock)
    current_lease = claim(engine, "curboot-w0", settings, clock)
    assert prior_lease is not None and current_lease is not None

    # Neither lease is expired yet, yet prior boot must recover immediately.
    clock.advance(1)
    recovered = recover_previous_boots(engine, "curboot-", settings, clock, lambda _: True)
    assert recovered == 1

    with Session(engine) as session:
        loaded_prior = session.get(Job, prior_job.id)
        loaded_current = session.get(Job, current_job.id)
        assert loaded_prior is not None and loaded_current is not None
        assert loaded_prior.status == JobStatus.QUEUED
        assert loaded_prior.available_at == clock()
        assert loaded_prior.worker is None
        assert loaded_current.status == JobStatus.RUNNING
        assert loaded_current.worker == "curboot-w0"

    assert job_events(engine, prior_job.id)[-2:] == [
        (3, "lease_expired", {"attempt": 1}),
        (4, "retry_scheduled", {"attempt": 1, "delay_seconds": 0, "reason": "lease_expired"}),
    ]
    reclaimed = claim(engine, "curboot-w1", settings, clock)
    assert reclaimed is not None and reclaimed.job_id == prior_job.id

    # Non-retry-safe prior-boot job fails immediately.
    unsafe_job = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="unsafe")),
        settings,
        clock,
    )
    assert unsafe_job.id is not None
    assert claim(engine, "oldboot-w1", settings, clock) is not None
    assert recover_previous_boots(engine, "curboot-", settings, clock, lambda _: False) == 1
    with Session(engine) as session:
        loaded_unsafe = session.get(Job, unsafe_job.id)
        assert loaded_unsafe is not None
        assert loaded_unsafe.status == JobStatus.FAILED
    assert job_events(engine, unsafe_job.id)[-1] == (4, "failed", {"reason": "lease_expired"})


def test_recover_previous_boots_handles_null_worker(engine: Engine) -> None:
    """A RUNNING row with worker=None is recovered on startup."""
    clock = FakeClock()
    settings = QueueSettings()
    with Session(engine) as session:
        job = Job(
            kind=JobKind.GENERAL_ANSWER,
            status=JobStatus.RUNNING,
            input={"question": "orphan"},
            attempt=1,
            worker=None,
            created_at=clock(),
            available_at=clock(),
        )
        session.add(job)
        session.commit()
        session.refresh(job)
        assert job.id is not None
        job_id = job.id

    assert recover_previous_boots(engine, "boot-", settings, clock, lambda _: True) == 1
    with Session(engine) as session:
        loaded = session.get(Job, job_id)
        assert loaded is not None
        assert loaded.status == JobStatus.QUEUED
        assert loaded.available_at == clock()
    assert job_events(engine, job_id) == [
        (1, "lease_expired", {"attempt": 1}),
        (2, "retry_scheduled", {"attempt": 1, "delay_seconds": 0, "reason": "lease_expired"}),
    ]


def test_sweep_expired_handles_null_lease_until(engine: Engine) -> None:
    """A RUNNING row with lease_until=None is swept as expired."""
    clock = FakeClock()
    settings = QueueSettings()
    with Session(engine) as session:
        job = Job(
            kind=JobKind.GENERAL_ANSWER,
            status=JobStatus.RUNNING,
            input={"question": "no lease"},
            attempt=1,
            worker="w1",
            lease_until=None,
            created_at=clock(),
            available_at=clock(),
        )
        session.add(job)
        session.commit()
        session.refresh(job)
        assert job.id is not None
        job_id = job.id

    assert sweep_expired(engine, settings, clock, lambda _: True) == 1
    with Session(engine) as session:
        loaded = session.get(Job, job_id)
        assert loaded is not None
        assert loaded.status == JobStatus.QUEUED
        assert loaded.available_at == clock() + timedelta(seconds=2)


def test_sweep_expired_fails_with_max_attempts_on_last_attempt(engine: Engine) -> None:
    """An expired retry-safe job on its final attempt fails with max_attempts."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=10, max_attempts=2)
    job = enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="last")),
        settings,
        clock,
    )
    assert job.id is not None
    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    retry_or_fail(
        engine, lease1, Failure(FailureReason.AI_UNAVAILABLE, "down", True), settings, clock
    )
    clock.advance(2)
    lease2 = claim(engine, "w1", settings, clock)
    assert lease2 is not None and lease2.attempt == 2

    clock.advance(11)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1
    with Session(engine) as session:
        loaded = session.get(Job, job.id)
        assert loaded is not None
        assert loaded.status == JobStatus.FAILED
        assert loaded.finished_at == clock()
    assert job_events(engine, job.id)[-2:] == [
        (5, "lease_expired", {"attempt": 2}),
        (6, "failed", {"reason": "max_attempts"}),
    ]
