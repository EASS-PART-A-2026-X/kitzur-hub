"""DB-capable job pipeline registry, runtime context, and typed pipeline failures."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import Engine
from sqlmodel import Session

from app import queue
from app.ai_client import (
    AIClient,
    AIServiceBadOutput,
    AIServiceUnavailable,
    Progress,
    Result,
    Started,
)
from app.models import JobKind
from app.queue import Clock, Lease, QueueSettings


class JobError(Exception):
    """Typed pipeline error carrying failure reason, message, and retryability."""

    def __init__(self, reason: str, error: str, retryable: bool) -> None:
        """Initialize a pipeline failure.

        Args:
            reason: Machine-readable reason recorded on the job event.
            error: Human-readable message stored on the job row if terminal.
            retryable: Whether the failure is transient and eligible for retry.
        """
        super().__init__(error)
        self.reason = reason
        self.error = error
        self.retryable = retryable


@dataclass(frozen=True)
class PipelineResult:
    """Result returned by a pipeline for fenced completion in ``app.queue``."""

    result: dict[str, Any]
    event_type: str
    event_facts: dict[str, Any]
    on_commit: Callable[[Session], dict[str, Any] | None] | None = None


@dataclass(frozen=True)
class Context:
    """Execution context passed to each pipeline run."""

    engine: Engine
    lease: Lease
    make_ai: Callable[[], AIClient]
    settings: QueueSettings
    clock: Clock
    timeout_seconds: int

    def event(self, type_: str, **facts: Any) -> None:
        """Enforce the per-job timeout, renew the lease, and append a progress event.

        Args:
            type_: Event type string.
            **facts: Measured facts stored on the event.

        Raises:
            JobError: Non-retryable timeout error if elapsed time exceeds
                ``timeout_seconds``.
            LeaseLost: If the worker's lease is no longer active.
        """
        if self.clock() > self.lease.started_at + timedelta(seconds=self.timeout_seconds):
            raise JobError("timeout", "Job timed out", retryable=False)
        queue.event(self.engine, self.lease, type_, self.settings, self.clock, **facts)


@dataclass(frozen=True)
class Pipeline:
    """Pipeline metadata and runner registered per ``JobKind``."""

    run: Callable[[Context], PipelineResult]
    retry_safe: bool
    timeout_seconds: int


def general_answer(ctx: Context) -> PipelineResult:
    """Stream a general (non-lecture) answer from the AI service.

    Args:
        ctx: Pipeline execution context carrying question input and AI factory.

    Returns:
        Completed answer payload and ``answer_saved`` final event descriptor.

    Raises:
        JobError: Mapped from AI outages (retryable), contract breaks, or timeouts.
    """
    ai = ctx.make_ai()
    answer = ""
    try:
        for item in ai.stream_general_answer(ctx.lease.input["question"]):
            match item:
                case Started():
                    ctx.event("ai_request_sent", model=item.model)
                case Progress():
                    ctx.event("chars_received", chars=item.chars)
                case Result():
                    answer = item.answer
    except AIServiceUnavailable as exc:
        raise JobError("ai_unavailable", "AI service unavailable", retryable=True) from exc
    except AIServiceBadOutput as exc:
        raise JobError(
            "ai_bad_output", "AI service returned invalid output", retryable=False
        ) from exc
    finally:
        ai.close()

    return PipelineResult(
        result={"answer": answer},
        event_type="answer_saved",
        event_facts={"chars": len(answer)},
    )


PIPELINES: dict[JobKind, Pipeline] = {
    JobKind.GENERAL_ANSWER: Pipeline(run=general_answer, retry_safe=True, timeout_seconds=120),
}
