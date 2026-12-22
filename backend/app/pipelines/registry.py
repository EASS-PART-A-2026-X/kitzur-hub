"""Pipeline types: the runtime context, the result, and typed failures."""

import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import timedelta

from sqlalchemy import Engine

from app import messages
from app.ai_client import AIClient
from app.events import (
    FailureReason,
    JobEventData,
)
from app.job_payloads import (
    AnalyzeLectureResult,
    AskLectureResult,
    ExtractTemplateResult,
    GeneralAnswerResult,
    GenerateMockExamResult,
    GeneratePracticeResult,
)
from app.pipelines.outage import OutageRetries
from app.queue.lease import Lease
from app.queue.settings import Clock, QueueSettings
from app.queue.transitions import Completion, renew
from app.queue.transitions import event as record_event


class JobError(Exception):
    """Typed pipeline error carrying failure reason, message, and retryability."""

    def __init__(self, reason: FailureReason, error: str, retryable: bool) -> None:
        """Initialize a pipeline failure.

        Args:
            reason: Why the attempt failed; recorded on the job event.
            error: Human-readable message stored on the job row if terminal.
            retryable: Whether the failure is transient and eligible for retry.
        """
        super().__init__(error)
        self.reason = reason
        self.error = error
        self.retryable = retryable


@dataclass(frozen=True)
class PipelineResult(Completion):
    """Result returned by a pipeline for fenced completion in ``app.queue``.

    Attributes:
        result: The pipeline's own result model, narrowed from ``Completion.result``; None
            when ``on_commit`` returns it.
    """

    result: (
        GeneralAnswerResult
        | AskLectureResult
        | ExtractTemplateResult
        | GenerateMockExamResult
        | AnalyzeLectureResult
        | GeneratePracticeResult
        | None
    )


class CallStopped(Exception):
    """A call of a job stopped early because another call of the same job already failed."""


@dataclass(frozen=True)
class Context:
    """Execution context passed to each pipeline run.

    ``stop`` is set when one of the job's parallel calls fails; every other call then stops at
    its next event, so a job that will fail anyway stops paying for AI calls.
    ``outages`` is the attempt's budget for repeating a call that hit an outage.
    """

    engine: Engine
    lease: Lease
    make_ai: Callable[[], AIClient]
    settings: QueueSettings
    clock: Clock
    timeout_seconds: int
    stop: threading.Event = field(default_factory=threading.Event)
    outages: OutageRetries = field(default_factory=OutageRetries)

    def _check_running(self) -> None:
        """Raise ``CallStopped`` or the timeout ``JobError`` when the job must not go on."""
        if self.stop.is_set():
            raise CallStopped
        if self.clock() > self.lease.started_at + timedelta(seconds=self.timeout_seconds):
            raise JobError(FailureReason.TIMEOUT, messages.JOB_TIMED_OUT, retryable=False)

    def event(self, data: JobEventData) -> None:
        """Enforce the per-job timeout, renew the lease, and append a progress event.

        Safe to call from several threads: the lease ``UPDATE`` runs first and takes SQLite's
        write lock, so the next sequence number is read by one writer at a time.

        Args:
            data: The event and its measured facts.

        Raises:
            JobError: Non-retryable timeout error if elapsed time exceeds
                ``timeout_seconds``.
            LeaseLost: If the worker's lease is no longer active.
            CallStopped: Another call of this job already failed.
        """
        self._check_running()
        record_event(self.engine, self.lease, data, self.settings, self.clock)

    def wait(self, seconds: float) -> None:
        """Wait before repeating a call, holding the lease and waking when the job stops.

        Developer note: the failed call may have used up most of the lease, so it is renewed
        before the wait, which is short next to it. The renewal after the wait stops a job that
        ended meanwhile (its lecture was deleted) before it pays for another call.

        Args:
            seconds: How long to wait.

        Raises:
            JobError: Non-retryable timeout error if the time limit has passed.
            LeaseLost: If the worker's lease is no longer active.
            CallStopped: Another call of this job already failed.
        """
        renew(self.engine, self.lease, self.settings, self.clock)
        self.stop.wait(seconds)
        self._check_running()
        renew(self.engine, self.lease, self.settings, self.clock)


@dataclass(frozen=True)
class Pipeline:
    """Pipeline metadata and runner registered per ``JobKind``."""

    run: Callable[[Context], PipelineResult]
    retry_safe: bool
    timeout_seconds: int
