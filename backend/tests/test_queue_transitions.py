"""Transitions after claim: lease renewal and fencing, completion, retries and failure."""

from datetime import timedelta

import pytest
from kitzur_contracts.enums import AnswerMode
from sqlalchemy import Engine
from sqlmodel import Session, select

from app.events import AIRequestSent, AnswerSaved, CharsReceived, FailureReason
from app.job_payloads import GeneralAnswerInput, GeneralAnswerResult
from app.models.course import Course
from app.models.job import Job, JobKind, JobStatus
from app.queue.enqueue import claim, enqueue
from app.queue.errors import LeaseLost
from app.queue.lease import Lease
from app.queue.recovery import sweep_expired
from app.queue.settings import QueueSettings
from app.queue.transitions import complete, event, retry_or_fail
from tests.conftest import FakeClock
from tests.queue_helpers import job_events


def test_event_renews_the_lease(engine: Engine) -> None:
    """Recording a progress event extends lease_until from the current clock."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)

    lease = claim(engine, "w1", settings, clock)
    assert lease is not None
    initial_lease = clock() + timedelta(seconds=60)

    clock.advance(30)
    event(engine, lease, AIRequestSent(model="m", mode=AnswerMode.GENERAL), settings, clock)

    with Session(engine) as session:
        loaded = session.get(Job, lease.job_id)
        assert loaded is not None
        assert loaded.lease_until == initial_lease + timedelta(seconds=30)

    assert job_events(engine, lease.job_id)[-1] == (
        3,
        "ai_request_sent",
        {"model": "m", "mode": "general"},
    )


def test_stale_worker_same_name_gets_lease_lost(engine: Engine) -> None:
    """If the same worker name reclaims attempt 2, the attempt-1 lease is fenced out."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)

    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    clock.advance(61)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1
    clock.advance(2)

    lease2 = claim(engine, "w1", settings, clock)
    assert lease2 is not None
    assert lease2.worker == "w1"
    assert lease2.attempt == 2
    before_events = job_events(engine, lease1.job_id)

    with pytest.raises(LeaseLost):
        event(engine, lease1, CharsReceived(chars=10), settings, clock)
    with pytest.raises(LeaseLost):
        complete(engine, lease1, GeneralAnswerResult(answer="stale"), AnswerSaved(chars=5), clock)
    with pytest.raises(LeaseLost):
        retry_or_fail(engine, lease1, FailureReason.AI_UNAVAILABLE, "err", True, settings, clock)

    assert job_events(engine, lease1.job_id) == before_events
    with Session(engine) as session:
        loaded = session.get(Job, lease1.job_id)
        assert loaded is not None
        assert loaded.status == JobStatus.RUNNING
        assert loaded.worker == "w1"
        assert loaded.attempt == 2


def test_stale_worker_other_name_gets_lease_lost(engine: Engine) -> None:
    """A stale worker with a different name is fenced out on both reclaim and same-attempt."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)

    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    clock.advance(61)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1
    clock.advance(2)

    lease2 = claim(engine, "w2", settings, clock)
    assert lease2 is not None and lease2.worker == "w2" and lease2.attempt == 2
    before_events = job_events(engine, lease1.job_id)

    # Stale attempt-1 lease from w1 fails after w2 reclaimed attempt 2.
    with pytest.raises(LeaseLost):
        event(engine, lease1, CharsReceived(chars=10), settings, clock)

    # Wrong worker name at the SAME attempt=2 also fails via the worker fence check.
    wrong_worker_same_attempt = Lease(
        job_id=lease2.job_id,
        worker="w1",
        attempt=lease2.attempt,
        kind=lease2.kind,
        input=lease2.input,
        started_at=lease2.started_at,
    )
    with pytest.raises(LeaseLost):
        event(engine, wrong_worker_same_attempt, CharsReceived(chars=10), settings, clock)
    with pytest.raises(LeaseLost):
        complete(
            engine,
            wrong_worker_same_attempt,
            GeneralAnswerResult(answer="stale"),
            AnswerSaved(chars=5),
            clock,
        )
    with pytest.raises(LeaseLost):
        retry_or_fail(
            engine,
            wrong_worker_same_attempt,
            FailureReason.AI_UNAVAILABLE,
            "err",
            True,
            settings,
            clock,
        )

    assert job_events(engine, lease2.job_id) == before_events
    with Session(engine) as session:
        loaded = session.get(Job, lease2.job_id)
        assert loaded is not None
        assert loaded.status == JobStatus.RUNNING
        assert loaded.worker == "w2"
        assert loaded.attempt == 2


def test_complete_runs_on_commit_atomically_and_rolls_back_on_lease_lost(engine: Engine) -> None:
    """on_commit commits with DONE, rolls back on error, and does not run when lease is lost."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60)

    # 1. LeaseLost skips on_commit and leaves everything untouched.
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1"), settings, clock)
    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    clock.advance(61)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1
    clock.advance(2)
    assert claim(engine, "w2", settings, clock) is not None

    called = False

    def should_not_run(session: Session) -> None:
        nonlocal called
        called = True
        session.add(Course(name="Ghost", code="G-1", semester="2027A"))

    with pytest.raises(LeaseLost):
        complete(
            engine,
            lease1,
            GeneralAnswerResult(answer="x"),
            AnswerSaved(chars=1),
            clock,
            on_commit=should_not_run,
        )
    assert not called
    with Session(engine) as session:
        assert session.exec(select(Course)).all() == []

    # 2. Failure inside on_commit rolls back both domain write and DONE status.
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2"), settings, clock)
    lease2 = claim(engine, "w1", settings, clock)
    assert lease2 is not None
    before_events = job_events(engine, lease2.job_id)

    def failing_commit(session: Session) -> None:
        session.add(Course(name="RolledBack", code="RB-1", semester="2027A"))
        session.flush()
        raise RuntimeError("domain failure")

    with pytest.raises(RuntimeError, match="domain failure"):
        complete(
            engine,
            lease2,
            GeneralAnswerResult(answer="ok"),
            AnswerSaved(chars=2),
            clock,
            on_commit=failing_commit,
        )

    with Session(engine) as session:
        assert session.exec(select(Course)).all() == []
        still_running = session.get(Job, lease2.job_id)
        assert still_running is not None
        assert still_running.status == JobStatus.RUNNING
        assert still_running.finished_at is None
    assert job_events(engine, lease2.job_id) == before_events

    # 3. Successful on_commit commits domain row, updates result if returned, and writes event.
    def successful_commit(session: Session) -> dict[str, str]:
        session.add(Course(name="Saved", code="SV-1", semester="2027A"))
        return {"answer": "final", "extra": "committed"}

    complete(
        engine,
        lease2,
        GeneralAnswerResult(answer="initial"),
        AnswerSaved(chars=5),
        clock,
        on_commit=successful_commit,
    )

    with Session(engine) as session:
        courses = session.exec(select(Course)).all()
        assert [c.name for c in courses] == ["Saved"]
        done = session.get(Job, lease2.job_id)
        assert done is not None
        assert done.status == JobStatus.DONE
        assert done.result == {"answer": "final", "extra": "committed"}
        assert done.error is None
        assert done.worker is None
        assert done.lease_until is None
        assert done.finished_at == clock()
    assert job_events(engine, lease2.job_id)[-1] == (3, "answer_saved", {"chars": 5})


def test_retry_schedules_backoff(engine: Engine) -> None:
    """Retryable failures requeue with 2**attempt backoff and clear worker lease fields."""
    clock = FakeClock()
    settings = QueueSettings(max_attempts=3)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)

    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    clock.advance(3)
    retry_or_fail(
        engine,
        lease1,
        FailureReason.AI_UNAVAILABLE,
        "AI service unavailable",
        True,
        settings,
        clock,
    )

    with Session(engine) as session:
        job = session.get(Job, lease1.job_id)
        assert job is not None
        assert job.status == JobStatus.QUEUED
        assert job.worker is None
        assert job.lease_until is None
        assert job.started_at is None
        assert job.finished_at is None
        assert job.error is None
        assert job.available_at == clock() + timedelta(seconds=2)

    assert job_events(engine, lease1.job_id)[-1] == (
        3,
        "retry_scheduled",
        {"attempt": 1, "delay_seconds": 2, "reason": "ai_unavailable"},
    )

    # Attempt 2 schedules 2**2 = 4s backoff.
    clock.advance(2)
    lease2 = claim(engine, "w1", settings, clock)
    assert lease2 is not None and lease2.attempt == 2
    retry_or_fail(
        engine,
        lease2,
        FailureReason.AI_UNAVAILABLE,
        "AI service unavailable",
        True,
        settings,
        clock,
    )
    with Session(engine) as session:
        job = session.get(Job, lease2.job_id)
        assert job is not None
        assert job.available_at == clock() + timedelta(seconds=4)
    assert job_events(engine, lease2.job_id)[-1] == (
        5,
        "retry_scheduled",
        {"attempt": 2, "delay_seconds": 4, "reason": "ai_unavailable"},
    )


def test_last_attempt_fails_with_max_attempts(engine: Engine) -> None:
    """A retryable error on the final attempt fails the job with reason max_attempts."""
    clock = FakeClock()
    settings = QueueSettings(max_attempts=2)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)

    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    retry_or_fail(engine, lease1, FailureReason.AI_UNAVAILABLE, "AI down", True, settings, clock)

    clock.advance(2)
    lease2 = claim(engine, "w1", settings, clock)
    assert lease2 is not None and lease2.attempt == 2
    clock.advance(1)
    retry_or_fail(
        engine, lease2, FailureReason.AI_UNAVAILABLE, "AI still down", True, settings, clock
    )

    with Session(engine) as session:
        job = session.get(Job, lease2.job_id)
        assert job is not None
        assert job.status == JobStatus.FAILED
        assert job.error == "AI still down"
        assert job.worker is None
        assert job.lease_until is None
        assert job.finished_at == clock()

    assert job_events(engine, lease2.job_id)[-1] == (5, "failed", {"reason": "max_attempts"})


def test_not_retryable_fails_at_once(engine: Engine) -> None:
    """A non-retryable error fails immediately even when attempts remain."""
    clock = FakeClock()
    settings = QueueSettings(max_attempts=3)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)

    lease = claim(engine, "w1", settings, clock)
    assert lease is not None
    clock.advance(2)
    retry_or_fail(
        engine,
        lease,
        FailureReason.AI_BAD_OUTPUT,
        "AI service returned invalid output",
        False,
        settings,
        clock,
    )

    with Session(engine) as session:
        job = session.get(Job, lease.job_id)
        assert job is not None
        assert job.status == JobStatus.FAILED
        assert job.error == "AI service returned invalid output"
        assert job.worker is None
        assert job.lease_until is None
        assert job.finished_at == clock()

    assert job_events(engine, lease.job_id)[-1] == (3, "failed", {"reason": "ai_bad_output"})
