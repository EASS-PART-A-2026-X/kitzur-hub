"""Unit and concurrency tests for the SQLite-backed job queue and schema helpers."""

import json
import threading
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone

import pytest
from kitzur_contracts.enums import AnswerMode
from sqlalchemy import Engine, text
from sqlalchemy.exc import StatementError
from sqlmodel import Session, SQLModel, col, select

from app.db import make_engine
from app.events import AIRequestSent, AnswerSaved, CharsReceived, FailureReason
from app.job_payloads import GeneralAnswerInput, GeneralAnswerResult, job_public
from app.models.course import Course
from app.models.job import Job, JobEvent, JobKind, JobStatus
from app.queue.enqueue import claim, enqueue
from app.queue.errors import LeaseLost, QueueFull
from app.queue.lease import Lease
from app.queue.recovery import recover_previous_boots, sweep_expired
from app.queue.settings import FINISHED, QueueSettings
from app.queue.stats import stats
from app.queue.transitions import complete, event, retry_or_fail
from tests.conftest import FakeClock


@pytest.fixture
def engine(db_url: str) -> Iterator[Engine]:
    """Create a fresh SQLite file engine with tables and dispose it afterwards."""
    eng = make_engine(db_url)
    SQLModel.metadata.create_all(eng)
    try:
        yield eng
    finally:
        eng.dispose()


def test_settings_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    """QueueSettings.from_env uses the documented defaults when unset."""
    for key in (
        "JOB_WORKERS",
        "JOB_QUEUE_MAX",
        "JOB_LEASE_SECONDS",
        "JOB_MAX_ATTEMPTS",
        "JOB_POLL_SECONDS",
        "JOB_RECOVER_ON_STARTUP",
    ):
        monkeypatch.delenv(key, raising=False)

    settings = QueueSettings.from_env()
    assert settings == QueueSettings(
        workers=2,
        queue_max=20,
        lease_seconds=60,
        max_attempts=3,
        poll_seconds=1.0,
        recover_on_startup=True,
    )


def test_settings_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """QueueSettings.from_env reads overrides from JOB_* environment variables."""
    monkeypatch.setenv("JOB_WORKERS", "4")
    monkeypatch.setenv("JOB_QUEUE_MAX", "50")
    monkeypatch.setenv("JOB_LEASE_SECONDS", "120")
    monkeypatch.setenv("JOB_MAX_ATTEMPTS", "5")
    monkeypatch.setenv("JOB_POLL_SECONDS", "0.25")
    monkeypatch.setenv("JOB_RECOVER_ON_STARTUP", "false")

    settings = QueueSettings.from_env()
    assert settings == QueueSettings(
        workers=4,
        queue_max=50,
        lease_seconds=120,
        max_attempts=5,
        poll_seconds=0.25,
        recover_on_startup=False,
    )


def test_utc_datetime_round_trips_aware_utc_and_rejects_naive(engine: Engine) -> None:
    """UTCDateTime stores naive UTC in SQLite, returns aware UTC, and rejects naive."""
    plus_two = timezone(timedelta(hours=2))
    local_time = datetime(2026, 12, 7, 14, 30, tzinfo=plus_two)
    expected_utc = datetime(2026, 12, 7, 12, 30, tzinfo=UTC)

    with Session(engine) as session:
        job = Job(
            kind=JobKind.GENERAL_ANSWER,
            input={"question": "q"},
            created_at=local_time,
            available_at=local_time,
            started_at=local_time,
            lease_until=local_time,
            finished_at=local_time,
        )
        session.add(job)
        session.flush()
        assert job.id is not None
        session.add(
            JobEvent(job_id=job.id, seq=1, type="queued", data={"position": 1}, at=local_time)
        )
        session.commit()
        job_id = job.id

    with Session(engine) as session:
        raw_created = (
            session.connection()
            .execute(text("SELECT created_at FROM job WHERE id = :id"), {"id": job_id})
            .one()
        )
        assert raw_created[0] == "2026-12-07 12:30:00.000000"

        loaded = session.get(Job, job_id)
        assert loaded is not None
        for stamp in (
            loaded.created_at,
            loaded.available_at,
            loaded.started_at,
            loaded.lease_until,
            loaded.finished_at,
        ):
            assert stamp is not None
            assert stamp == expected_utc
            assert stamp.tzinfo is UTC

        payload = json.loads(job_public(loaded).model_dump_json())
        assert payload["created_at"].endswith("Z")
        assert payload["finished_at"].endswith("Z")

        loaded_event = session.get(JobEvent, 1)
        assert loaded_event is not None
        assert loaded_event.at == expected_utc
        assert loaded_event.at.tzinfo is UTC

    with Session(engine) as session:
        session.add(
            Job(
                kind=JobKind.GENERAL_ANSWER,
                input={"question": "naive"},
                created_at=datetime(2026, 12, 7, 12, 0),
                available_at=expected_utc,
            )
        )
        with pytest.raises(StatementError, match="timezone-aware"):
            session.commit()


def test_make_engine_configures_sqlite_wal_and_pragmas(engine: Engine) -> None:
    """File SQLite engines enable WAL mode, busy_timeout, foreign_keys, and NORMAL sync."""
    with engine.connect() as conn:
        assert conn.exec_driver_sql("PRAGMA journal_mode").scalar() == "wal"
        assert conn.exec_driver_sql("PRAGMA busy_timeout").scalar() == 5000
        assert conn.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
        assert conn.exec_driver_sql("PRAGMA synchronous").scalar() == 1


def _job_events(engine: Engine, job_id: int) -> list[tuple[int, str, dict]]:
    """Read a job's events as (seq, type, data) tuples in order."""
    with Session(engine) as session:
        rows = session.exec(
            select(JobEvent).where(JobEvent.job_id == job_id).order_by(col(JobEvent.seq))
        ).all()
        return [(row.seq, row.type, row.data) for row in rows]


def test_enqueue_records_position(engine: Engine) -> None:
    """Each queued job gets its queue depth position and optional course_id."""
    clock = FakeClock()
    settings = QueueSettings()

    with Session(engine) as session:
        course = Course(name="Algorithms", code="ALG-1", semester="2027A")
        session.add(course)
        session.commit()
        session.refresh(course)
        assert course.id is not None
        course_id = course.id

    j1 = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1"), settings, clock)
    j2 = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2"), settings, clock)
    j3 = enqueue(
        engine,
        JobKind.GENERAL_ANSWER,
        GeneralAnswerInput(question="3"),
        settings,
        clock,
        course_id=course_id,
    )

    assert FINISHED == (JobStatus.DONE, JobStatus.FAILED)
    assert j1.id is not None and j2.id is not None and j3.id is not None
    assert j3.course_id == course_id
    assert j3.status == JobStatus.QUEUED
    assert j3.attempt == 0
    assert j3.created_at == clock()
    assert j3.available_at == clock()
    assert _job_events(engine, j1.id) == [(1, "queued", {"position": 1})]
    assert _job_events(engine, j2.id) == [(1, "queued", {"position": 2})]
    assert _job_events(engine, j3.id) == [(1, "queued", {"position": 3})]


def test_queue_full_raises(engine: Engine) -> None:
    """Enqueuing past queue_max raises QueueFull without inserting a row."""
    clock = FakeClock()
    settings = QueueSettings(queue_max=2)

    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1"), settings, clock)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2"), settings, clock)

    with pytest.raises(QueueFull):
        enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3"), settings, clock)

    with Session(engine) as session:
        assert len(session.exec(select(Job)).all()) == 2

    # Claiming one frees a queued slot because queue_max bounds QUEUED depth.
    assert claim(engine, "w1", settings, clock) is not None
    j4 = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="4"), settings, clock)
    assert j4.id is not None
    assert _job_events(engine, j4.id) == [(1, "queued", {"position": 2})]


def test_concurrent_enqueue_respects_queue_max(engine: Engine) -> None:
    """Six racing threads cannot exceed queue_max=3 on a file SQLite DB."""
    clock = FakeClock()
    settings = QueueSettings(queue_max=3)
    barrier = threading.Barrier(6)
    succeeded: list[int] = []
    full_count = 0
    errors: list[Exception] = []
    lock = threading.Lock()

    def worker(idx: int) -> None:
        nonlocal full_count
        barrier.wait()
        try:
            job = enqueue(
                engine,
                JobKind.GENERAL_ANSWER,
                GeneralAnswerInput(question=str(idx)),
                settings,
                clock,
            )
            assert job.id is not None
            with lock:
                succeeded.append(job.id)
        except QueueFull:
            with lock:
                full_count += 1
        except Exception as exc:
            with lock:
                errors.append(exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(6)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert errors == []
    assert len(succeeded) == 3
    assert full_count == 3
    positions = sorted(_job_events(engine, jid)[0][2]["position"] for jid in succeeded)
    assert positions == [1, 2, 3]


def test_claim_is_fifo_and_respects_available_at(engine: Engine) -> None:
    """Claim takes the oldest available queued job and skips future available_at."""
    clock = FakeClock()
    settings = QueueSettings()

    j1 = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1"), settings, clock)
    j2 = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2"), settings, clock)
    j3 = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3"), settings, clock)
    assert j1.id is not None and j2.id is not None and j3.id is not None

    # Claim j1 and schedule retry with 2s backoff (available_at = t + 2s).
    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None and lease1.job_id == j1.id
    retry_or_fail(engine, lease1, FailureReason.AI_UNAVAILABLE, "down", True, settings, clock)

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
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="bfs"), settings, clock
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

    assert _job_events(engine, job.id) == [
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
            engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question=str(idx)), settings, clock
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

    assert _job_events(engine, lease.job_id)[-1] == (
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
    before_events = _job_events(engine, lease1.job_id)

    with pytest.raises(LeaseLost):
        event(engine, lease1, CharsReceived(chars=10), settings, clock)
    with pytest.raises(LeaseLost):
        complete(engine, lease1, GeneralAnswerResult(answer="stale"), AnswerSaved(chars=5), clock)
    with pytest.raises(LeaseLost):
        retry_or_fail(engine, lease1, FailureReason.AI_UNAVAILABLE, "err", True, settings, clock)

    assert _job_events(engine, lease1.job_id) == before_events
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
    before_events = _job_events(engine, lease1.job_id)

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

    assert _job_events(engine, lease2.job_id) == before_events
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
    before_events = _job_events(engine, lease2.job_id)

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
    assert _job_events(engine, lease2.job_id) == before_events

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
    assert _job_events(engine, lease2.job_id)[-1] == (3, "answer_saved", {"chars": 5})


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

    assert _job_events(engine, lease1.job_id)[-1] == (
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
    assert _job_events(engine, lease2.job_id)[-1] == (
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

    assert _job_events(engine, lease2.job_id)[-1] == (5, "failed", {"reason": "max_attempts"})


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

    assert _job_events(engine, lease.job_id)[-1] == (3, "failed", {"reason": "ai_bad_output"})


def test_sweep_requeues_expired_retry_safe_job(engine: Engine) -> None:
    """Expired leases on retry-safe jobs are swept back to queued with backoff."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60, max_attempts=3)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)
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

    assert _job_events(engine, lease.job_id)[-2:] == [
        (3, "lease_expired", {"attempt": 1}),
        (4, "retry_scheduled", {"attempt": 1, "delay_seconds": 2, "reason": "lease_expired"}),
    ]


def test_sweep_fails_expired_unsafe_job(engine: Engine) -> None:
    """Expired leases on non-retry-safe jobs fail directly with reason lease_expired."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=60, max_attempts=3)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)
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

    assert _job_events(engine, lease.job_id)[-2:] == [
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
            engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question=str(idx)), settings, clock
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
        expired_events = [ev for ev in _job_events(engine, jid) if ev[1] == "lease_expired"]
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
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="prior"), settings, clock
    )
    current_job = enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="current"), settings, clock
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

    assert _job_events(engine, prior_job.id)[-2:] == [
        (3, "lease_expired", {"attempt": 1}),
        (4, "retry_scheduled", {"attempt": 1, "delay_seconds": 0, "reason": "lease_expired"}),
    ]
    reclaimed = claim(engine, "curboot-w1", settings, clock)
    assert reclaimed is not None and reclaimed.job_id == prior_job.id

    # Non-retry-safe prior-boot job fails immediately.
    unsafe_job = enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="unsafe"), settings, clock
    )
    assert unsafe_job.id is not None
    assert claim(engine, "oldboot-w1", settings, clock) is not None
    assert recover_previous_boots(engine, "curboot-", settings, clock, lambda _: False) == 1
    with Session(engine) as session:
        loaded_unsafe = session.get(Job, unsafe_job.id)
        assert loaded_unsafe is not None
        assert loaded_unsafe.status == JobStatus.FAILED
    assert _job_events(engine, unsafe_job.id)[-1] == (4, "failed", {"reason": "lease_expired"})


def test_stats_reports_depth_and_non_negative_oldest_age(engine: Engine) -> None:
    """Report queued, running, and clamped oldest queued age including retried jobs."""
    clock = FakeClock()
    settings = QueueSettings(max_attempts=3)

    assert stats(engine, clock) == (0, 0, None)

    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1"), settings, clock)
    clock.advance(10)
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2"), settings, clock)

    clock.advance(15)  # t = +25s; j1 created at 0, j2 created at +10s
    assert stats(engine, clock) == (2, 0, 25.0)

    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    assert stats(engine, clock) == (1, 1, 15.0)

    # Retry j1 at t=+25s -> status=QUEUED with future available_at=t+27s, created_at=0.
    retry_or_fail(engine, lease1, FailureReason.AI_UNAVAILABLE, "down", True, settings, clock)
    clock.advance(1)  # t = +26s (before j1's available_at=+27s)
    assert stats(engine, clock) == (2, 0, 26.0)

    # Clock slightly earlier than created_at still clamps age to >= 0.0.
    future_clock = FakeClock(clock() + timedelta(seconds=10))
    enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3"), settings, future_clock
    )
    claim(engine, "w1", settings, future_clock)
    claim(engine, "w1", settings, future_clock)
    queued, running, oldest = stats(engine, clock)
    assert (queued, running, oldest) == (1, 2, 0.0)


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
    assert _job_events(engine, job_id) == [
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
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="last"), settings, clock
    )
    assert job.id is not None
    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    retry_or_fail(engine, lease1, FailureReason.AI_UNAVAILABLE, "down", True, settings, clock)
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
    assert _job_events(engine, job.id)[-2:] == [
        (5, "lease_expired", {"attempt": 2}),
        (6, "failed", {"reason": "max_attempts"}),
    ]
