"""Typed job events: storage round trip, the SSE body, and strict event data."""

from collections.abc import Iterator

import pytest
from pydantic import ValidationError
from sqlalchemy import Engine
from sqlmodel import Session, SQLModel, col, select

from app.db import make_engine
from app.events import CharsReceived, FailureReason, JobEventType, RetryScheduled
from app.job_payloads import GeneralAnswerInput
from app.models.job import JobEvent, JobEventPublic, JobKind
from app.queue.enqueue import claim, enqueue
from app.queue.settings import QueueSettings
from app.queue.transitions import retry_or_fail
from app.routers.jobs import sse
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


def stored_events(engine: Engine, job_id: int) -> list[JobEvent]:
    """Return a job's stored events in order."""
    with Session(engine) as session:
        query = select(JobEvent).where(JobEvent.job_id == job_id).order_by(col(JobEvent.seq))
        return list(session.exec(query))


def test_event_round_trips_through_storage(engine: Engine) -> None:
    """A retry event read back through the public model equals the one written."""
    clock, settings = FakeClock(), QueueSettings()
    job = enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)
    lease = claim(engine, "w1", settings, clock)
    assert job.id is not None and lease is not None

    retry_or_fail(engine, lease, FailureReason.AI_UNAVAILABLE, "down", True, settings, clock)

    last = JobEventPublic.from_row(stored_events(engine, job.id)[-1])
    assert last.data == RetryScheduled(
        attempt=1, delay_seconds=2, reason=FailureReason.AI_UNAVAILABLE
    )


def test_sse_body_is_typed(engine: Engine) -> None:
    """The SSE data line parses as a typed public event."""
    job = enqueue(
        engine,
        JobKind.GENERAL_ANSWER,
        GeneralAnswerInput(question="q"),
        QueueSettings(),
        FakeClock(),
    )
    assert job.id is not None

    message = sse(stored_events(engine, job.id)[0])
    data_line = next(line for line in message.splitlines() if line.startswith("data: "))

    body = JobEventPublic.model_validate_json(data_line.removeprefix("data: "))
    assert body.data.type is JobEventType.QUEUED


def test_unknown_event_fact_is_rejected() -> None:
    """Event data has a fixed shape; an extra fact is a bug, not data."""
    with pytest.raises(ValidationError):
        CharsReceived.model_validate({"type": "chars_received", "chars": 1, "extra": 2})
