"""A database that is only locked costs a job another try, never its answer."""

import json
import sqlite3
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy import Engine, event
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.exc import OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlmodel import Session

import app.db as db_module
from app.job_payloads import GeneralAnswerInput
from app.models.job import Job, JobKind, JobStatus
from app.queue.enqueue import JobRequest, enqueue
from app.queue.errors import is_database_busy
from app.queue.settings import QueueSettings
from app.worker import WorkerPool
from tests.conftest import FakeClock
from tests.fake_ai import GOOD, fake, streaming
from tests.queue_helpers import job_events


class OutsideWriter:
    """Another program that holds the database's write lock until the app fails on it once."""

    def __init__(self, engine: Engine, path: Path) -> None:
        """Connect to the same file and watch the app's engine for errors."""
        self._connection = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        self.failures = 0
        event.listen(engine, "handle_error", self._release)

    def lock(self) -> None:
        """Take the write lock."""
        self._connection.execute("BEGIN IMMEDIATE")

    def _release(self, _context: ExceptionContext) -> None:
        """Release the lock after the app's first failure, so the next statement works."""
        self.failures += 1
        if self._connection.in_transaction:
            self._connection.execute("ROLLBACK")

    def close(self) -> None:
        """Close the connection."""
        self._connection.close()


@pytest.fixture(autouse=True)
def short_busy_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    """Give up on a lock after 20 ms instead of 5 s."""
    monkeypatch.setattr(db_module, "BUSY_TIMEOUT_MS", 20)


@pytest.fixture
def writer(engine: Engine, tmp_path: Path) -> Iterator[OutsideWriter]:
    """Yield an outside writer on the test's database."""
    outside = OutsideWriter(engine, tmp_path / "test.db")
    yield outside
    outside.close()


def add_job(engine: Engine, clock: FakeClock) -> int:
    """Queue one general answer job and return its id."""
    request = JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="מה זה BFS?"))
    job = enqueue(engine, request, QueueSettings(), clock)
    assert job.id is not None
    return job.id


def read_job(engine: Engine, job_id: int) -> Job:
    """Read a job back."""
    with Session(engine) as session:
        job = session.get(Job, job_id)
        assert job is not None
        return job


def locked_before(writer: OutsideWriter, event_type: str) -> httpx.Response:
    """Stream a good answer, taking the lock just before the first ``event_type`` line."""

    def lines() -> Iterator[bytes]:
        """Yield one line at a time: the worker has stored each before it asks for the next."""
        waiting = True
        for line in GOOD.splitlines(keepends=True):
            if waiting and json.loads(line)["type"] == event_type:
                writer.lock()
                waiting = False
            yield line

    return httpx.Response(200, content=lines())


def test_lock_while_recording_progress_schedules_a_retry(
    engine: Engine, writer: OutsideWriter
) -> None:
    """A progress write that meets a lock requeues the job, and the next attempt finishes it."""
    clock = FakeClock()
    clients = iter([fake(lambda _req: locked_before(writer, "progress")), streaming(GOOD)])
    pool = WorkerPool(engine, lambda: next(clients), QueueSettings(), clock=clock)
    job_id = add_job(engine, clock)

    assert pool.run_once("w1") is True
    assert writer.failures == 1
    assert read_job(engine, job_id).status == JobStatus.QUEUED

    clock.advance(2)
    assert pool.run_once("w1") is True
    job = read_job(engine, job_id)
    assert (job.status, job.attempt) == (JobStatus.DONE, 2)


def test_lock_while_saving_the_answer_does_not_run_the_ai_again(
    engine: Engine, writer: OutsideWriter
) -> None:
    """The final write is tried again, so the paid answer is kept on the first attempt."""
    clock = FakeClock()
    clients = iter([fake(lambda _req: locked_before(writer, "result"))])
    pool = WorkerPool(engine, lambda: next(clients), QueueSettings(), clock=clock)
    job_id = add_job(engine, clock)

    assert pool.run_once("w1") is True
    assert writer.failures == 1
    job = read_job(engine, job_id)
    assert (job.status, job.attempt) == (JobStatus.DONE, 1)
    assert [kind for _, kind, _ in job_events(engine, job_id)].count("answer_saved") == 1


def test_only_locks_and_pool_timeouts_count_as_busy(engine: Engine) -> None:
    """A broken database is a crash, which must stay final."""
    assert is_database_busy(PoolTimeoutError("QueuePool limit reached"))
    with pytest.raises(OperationalError) as missing, engine.connect() as connection:
        connection.exec_driver_sql("SELECT * FROM no_such_table")
    assert not is_database_busy(missing.value)
    assert not is_database_busy(RuntimeError("bug"))
