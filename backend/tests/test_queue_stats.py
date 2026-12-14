"""Queue statistics for the health endpoint."""

from datetime import timedelta

from sqlalchemy import Engine

from app.events import FailureReason
from app.job_payloads import GeneralAnswerInput
from app.models.job import JobKind
from app.queue.enqueue import JobRequest, claim, enqueue
from app.queue.settings import QueueSettings
from app.queue.stats import stats
from app.queue.transitions import Failure, retry_or_fail
from tests.conftest import FakeClock


def test_stats_reports_depth_and_non_negative_oldest_age(engine: Engine) -> None:
    """Report queued, running, and clamped oldest queued age including retried jobs."""
    clock = FakeClock()
    settings = QueueSettings(max_attempts=3)

    assert stats(engine, clock) == (0, 0, None)

    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="1")),
        settings,
        clock,
    )
    clock.advance(10)
    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="2")),
        settings,
        clock,
    )

    clock.advance(15)  # t = +25s; j1 created at 0, j2 created at +10s
    assert stats(engine, clock) == (2, 0, 25.0)

    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None
    assert stats(engine, clock) == (1, 1, 15.0)

    # Retry j1 at t=+25s -> status=QUEUED with future available_at=t+27s, created_at=0.
    retry_or_fail(
        engine, lease1, Failure(FailureReason.AI_UNAVAILABLE, "down", True), settings, clock
    )
    clock.advance(1)  # t = +26s (before j1's available_at=+27s)
    assert stats(engine, clock) == (2, 0, 26.0)

    # Clock slightly earlier than created_at still clamps age to >= 0.0.
    future_clock = FakeClock(clock() + timedelta(seconds=10))
    enqueue(
        engine,
        JobRequest(JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="3")),
        settings,
        future_clock,
    )
    claim(engine, "w1", settings, future_clock)
    claim(engine, "w1", settings, future_clock)
    queued, running, oldest = stats(engine, clock)
    assert (queued, running, oldest) == (1, 2, 0.0)
