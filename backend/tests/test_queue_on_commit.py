"""The ``on_commit`` hook of ``complete``: domain rows commit atomically with the job."""

import pytest
from sqlalchemy import Engine
from sqlmodel import Session, select

from app.events import AnswerSaved
from app.job_payloads import GeneralAnswerInput, GeneralAnswerResult
from app.models.course import Course
from app.models.job import Job, JobKind, JobStatus
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.errors import LeaseLost
from app.queue.lease import Lease
from app.queue.recovery import sweep_expired
from app.queue.settings import QueueSettings
from app.queue.transitions import Completion, SavedCompletion, complete
from tests.conftest import FakeClock
from tests.queue_helpers import job_events

LEASE_SECONDS = 60
SAVED_COURSE = "Saved"


class DomainWriteError(Exception):
    """Raised by a test ``on_commit`` after it has written a row."""


def _claimed(engine: Engine, clock: FakeClock, settings: QueueSettings) -> Lease:
    """Queue one general answer job and claim it."""
    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q")),
        settings,
        clock,
    )
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None
    return lease


def _save_course(session: Session) -> None:
    """Write one domain row inside the completing transaction."""
    session.add(Course(name=SAVED_COURSE, code="SV-1", semester="2027A"))


def _courses(engine: Engine) -> list[str]:
    """Return the names of all saved courses."""
    with Session(engine) as session:
        return [course.name for course in session.exec(select(Course)).all()]


def test_on_commit_saves_rows_with_the_job_and_final_event(engine: Engine) -> None:
    """Domain rows, the done status and the final event land in one commit."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=LEASE_SECONDS)
    lease = _claimed(engine, clock, settings)

    complete(
        engine,
        lease,
        Completion(GeneralAnswerResult(answer="ok"), AnswerSaved(chars=2), _save_course),
        clock,
    )

    assert _courses(engine) == [SAVED_COURSE]
    with Session(engine) as session:
        done = session.get(Job, lease.job_id)
        assert done is not None
        assert done.status == JobStatus.DONE
        assert done.result == {"answer": "ok"}
        assert done.finished_at == clock()
    assert job_events(engine, lease.job_id)[-1][1:] == ("answer_saved", {"chars": 2})


def test_saved_completion_replaces_result_and_final(engine: Engine) -> None:
    """A writer that names its rows supplies the job result and the final event."""
    clock = FakeClock()
    lease = _claimed(engine, clock, QueueSettings(lease_seconds=LEASE_SECONDS))

    def save(session: Session) -> SavedCompletion:
        """Write a row and name it in the result and the final event."""
        _save_course(session)
        return SavedCompletion(GeneralAnswerResult(answer="saved"), AnswerSaved(chars=5))

    complete(engine, lease, Completion(None, None, save), clock)

    with Session(engine) as session:
        done = session.get(Job, lease.job_id)
        assert done is not None and done.result == {"answer": "saved"}
    assert job_events(engine, lease.job_id)[-1][1:] == ("answer_saved", {"chars": 5})


def test_completion_without_a_final_event_rolls_back(engine: Engine) -> None:
    """No final event from the pipeline or its writer is an error and nothing is saved."""
    clock = FakeClock()
    lease = _claimed(engine, clock, QueueSettings(lease_seconds=LEASE_SECONDS))

    with pytest.raises(ValueError, match="without a final event"):
        complete(engine, lease, Completion(None, None, _save_course), clock)

    assert _courses(engine) == []


def test_lease_lost_skips_on_commit(engine: Engine) -> None:
    """A stale worker's completion never runs ``on_commit`` and writes nothing."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=LEASE_SECONDS)
    stale = _claimed(engine, clock, settings)
    clock.advance(LEASE_SECONDS + 1)
    assert sweep_expired(engine, settings, clock, lambda _: True) == 1
    clock.advance(LEASE_SECONDS)
    assert claim(engine, "w2", settings, clock) is not None
    before_events = job_events(engine, stale.job_id)
    calls: list[Session] = []

    with pytest.raises(LeaseLost):
        complete(
            engine,
            stale,
            Completion(GeneralAnswerResult(answer="stale"), AnswerSaved(chars=5), calls.append),
            clock,
        )

    assert calls == []
    assert _courses(engine) == []
    assert job_events(engine, stale.job_id) == before_events


def test_on_commit_error_rolls_back_the_completion(engine: Engine) -> None:
    """A failing ``on_commit`` leaves the job running with no rows and no new event."""
    clock = FakeClock()
    settings = QueueSettings(lease_seconds=LEASE_SECONDS)
    lease = _claimed(engine, clock, settings)
    before_events = job_events(engine, lease.job_id)

    def failing(session: Session) -> None:
        """Write a row, flush it, then fail."""
        _save_course(session)
        session.flush()
        raise DomainWriteError

    with pytest.raises(DomainWriteError):
        complete(
            engine,
            lease,
            Completion(GeneralAnswerResult(answer="ok"), AnswerSaved(chars=2), failing),
            clock,
        )

    assert _courses(engine) == []
    with Session(engine) as session:
        running = session.get(Job, lease.job_id)
        assert running is not None
        assert running.status == JobStatus.RUNNING
        assert running.result is None
        assert running.finished_at is None
    assert job_events(engine, lease.job_id) == before_events
