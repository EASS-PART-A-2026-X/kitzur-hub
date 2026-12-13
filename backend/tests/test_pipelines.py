"""Unit tests for the job pipeline registry and Context timeout checks."""

from collections.abc import Iterator

import httpx
import pytest
from kitzur_contracts.enums import AnswerMode
from sqlalchemy import Engine
from sqlmodel import Session, SQLModel, col, select

from app.ai_client import AIClient
from app.db import make_engine
from app.events import AIRequestSent, AnswerSaved, CharsReceived
from app.job_payloads import GeneralAnswerInput, GeneralAnswerResult
from app.models.job import JobEvent, JobKind
from app.pipelines.catalog import PIPELINES
from app.pipelines.general_answer import general_answer
from app.pipelines.registry import Context, JobError, PipelineResult
from app.queue.enqueue import claim, enqueue
from app.queue.settings import QueueSettings
from app.queue.transitions import complete
from tests.conftest import FakeClock
from tests.fake_ai import FAILED_RUN, GOOD, fake, ndjson, refused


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
    """Create a fake AI client that streams ``stream`` for any POST."""
    return fake(lambda _req: httpx.Response(200, content=stream))


def _events(engine: Engine, job_id: int) -> list[tuple[int, str, dict]]:
    """Return stored (seq, type, data) tuples for a job."""
    with Session(engine) as session:
        rows = session.exec(
            select(JobEvent).where(JobEvent.job_id == job_id).order_by(col(JobEvent.seq))
        ).all()
        return [(row.seq, row.type, row.data) for row in rows]


def test_general_answer_emits_the_3_3_sequence(engine: Engine) -> None:
    """general_answer emits ai_request_sent and chars_received and returns answer_saved."""
    clock = FakeClock()
    settings = QueueSettings()
    enqueue(
        engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="מה זה BFS?"), settings, clock
    )
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None

    pipeline = PIPELINES[JobKind.GENERAL_ANSWER]
    assert pipeline.retry_safe is True
    assert pipeline.timeout_seconds == 120

    ctx = Context(
        engine=engine,
        lease=lease,
        make_ai=lambda: _stream_ai(GOOD),
        settings=settings,
        clock=clock,
        timeout_seconds=pipeline.timeout_seconds,
    )
    res = pipeline.run(ctx)

    assert res == PipelineResult(
        result=GeneralAnswerResult(answer="תשובה כללית"),
        final=AnswerSaved(chars=len("תשובה כללית")),
        on_commit=None,
    )
    assert _events(engine, lease.job_id) == [
        (1, "queued", {"position": 1}),
        (2, "attempt_started", {"attempt": 1}),
        (3, "ai_request_sent", {"model": "test", "mode": "general"}),
        (4, "chars_received", {"chars": 4}),
        (5, "chars_received", {"chars": 9}),
    ]

    complete(engine, lease, res.result, res.final, clock)
    assert _events(engine, lease.job_id)[-1] == (
        6,
        "answer_saved",
        {"chars": len("תשובה כללית")},
    )


def test_unavailable_is_retryable(engine: Engine) -> None:
    """AI outage or mid-stream error event raises a retryable JobError."""
    clock = FakeClock()
    settings = QueueSettings()
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q1"), settings, clock)
    lease1 = claim(engine, "w1", settings, clock)
    assert lease1 is not None

    ctx1 = Context(
        engine=engine,
        lease=lease1,
        make_ai=lambda: _stream_ai(FAILED_RUN),
        settings=settings,
        clock=clock,
        timeout_seconds=120,
    )
    with pytest.raises(JobError) as exc_info:
        general_answer(ctx1)

    assert exc_info.value.reason == "ai_unavailable"
    assert exc_info.value.error == "AI service unavailable"
    assert exc_info.value.retryable is True

    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q2"), settings, clock)
    lease2 = claim(engine, "w1", settings, clock)
    assert lease2 is not None
    ctx2 = Context(
        engine=engine,
        lease=lease2,
        make_ai=lambda: fake(refused),
        settings=settings,
        clock=clock,
        timeout_seconds=120,
    )
    with pytest.raises(JobError) as exc_info2:
        general_answer(ctx2)

    assert exc_info2.value.reason == "ai_unavailable"
    assert exc_info2.value.retryable is True


def test_bad_output_is_not_retryable(engine: Engine) -> None:
    """A contract violation raises a non-retryable JobError."""
    clock = FakeClock()
    settings = QueueSettings()
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None

    ctx = Context(
        engine=engine,
        lease=lease,
        make_ai=lambda: _stream_ai(ndjson({"type": "started", "model": "m"})),
        settings=settings,
        clock=clock,
        timeout_seconds=120,
    )
    with pytest.raises(JobError) as exc_info:
        general_answer(ctx)

    assert exc_info.value.reason == "ai_bad_output"
    assert exc_info.value.error == "AI service returned invalid output"
    assert exc_info.value.retryable is False


def test_timeout_raises_non_retryable_job_error(engine: Engine) -> None:
    """Advancing the clock past timeout_seconds before an event raises non-retryable JobError."""
    clock = FakeClock()
    settings = QueueSettings()
    enqueue(engine, JobKind.GENERAL_ANSWER, GeneralAnswerInput(question="q"), settings, clock)
    lease = claim(engine, "w1", settings, clock)
    assert lease is not None

    ctx = Context(
        engine=engine,
        lease=lease,
        make_ai=lambda: _stream_ai(GOOD),
        settings=settings,
        clock=clock,
        timeout_seconds=120,
    )

    # At exact timeout boundary, emitting an event still succeeds.
    clock.advance(120)
    ctx.event(AIRequestSent(model="test", mode=AnswerMode.GENERAL))

    # Past timeout_seconds, the next event raises a non-retryable timeout JobError.
    clock.advance(1)
    with pytest.raises(JobError) as exc_info:
        ctx.event(CharsReceived(chars=4))

    assert exc_info.value.reason == "timeout"
    assert exc_info.value.error == "Job timed out"
    assert exc_info.value.retryable is False
    assert [ev[1] for ev in _events(engine, lease.job_id)] == [
        "queued",
        "attempt_started",
        "ai_request_sent",
    ]
