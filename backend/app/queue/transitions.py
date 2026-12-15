"""Job state transitions after claim: progress events and finishing."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TypedDict

from pydantic import BaseModel
from sqlalchemy import Engine, func, update
from sqlmodel import Session, select

from app import messages
from app.events import (
    AnswerSaved,
    FailureReason,
    JobEventData,
    JobFailed,
    RetryScheduled,
    TemplateSaved,
    stored_facts,
)
from app.models.job import Job, JobEvent, JobStatus
from app.queue.errors import LeaseLost
from app.queue.lease import Lease, lease_fence
from app.queue.settings import Clock, QueueSettings

# Retry n waits BACKOFF_BASE ** n seconds: 2 then 4 with the default three attempts.
BACKOFF_BASE = 2

OnCommit = Callable[[Session], None]
"""Writes a pipeline's domain rows inside the job's completing transaction."""


def append_events(
    session: Session,
    job_id: int,
    at: datetime,
    *events: JobEventData,
) -> None:
    """Append one or more sequential ``JobEvent`` rows inside the active transaction."""
    last = session.exec(select(func.max(JobEvent.seq)).where(JobEvent.job_id == job_id)).one() or 0
    for offset, data in enumerate(events, start=1):
        session.add(
            JobEvent(
                job_id=job_id, seq=last + offset, type=data.type, data=stored_facts(data), at=at
            )
        )


@dataclass(frozen=True)
class Completion:
    """What a finished attempt stores when it completes its job.

    Attributes:
        result: The pipeline result; stored as JSON.
        final: The final event and its measured facts.
        on_commit: Optional writer for domain rows, run atomically with completion.
    """

    result: BaseModel
    final: AnswerSaved | TemplateSaved
    on_commit: OnCommit | None = None


@dataclass(frozen=True)
class Failure:
    """Why an attempt failed and whether trying again could help.

    Attributes:
        reason: Why the attempt failed; recorded on the follow-up event.
        error: Human-readable message stored on the job if it fails for good.
        retryable: Whether the failure is transient and eligible for retry.
    """

    reason: FailureReason
    error: str
    retryable: bool


class JobUpdate(TypedDict, total=False):
    """Column values a failure writes to its job row."""

    status: JobStatus
    error: str
    worker: None
    lease_until: None
    started_at: None
    available_at: datetime
    finished_at: datetime


def failure_transition(
    attempt: int,
    failure: Failure,
    settings: QueueSettings,
    now: datetime,
    *,
    delay_seconds: int | None = None,
) -> tuple[JobUpdate, JobEventData]:
    """Compute column updates and follow-up event for a retryable or terminal failure."""
    reason, retryable = failure.reason, failure.retryable
    if retryable and attempt < settings.max_attempts:
        delay = BACKOFF_BASE**attempt if delay_seconds is None else delay_seconds
        values: JobUpdate = {
            "status": JobStatus.QUEUED,
            "worker": None,
            "lease_until": None,
            "started_at": None,
            "available_at": now + timedelta(seconds=delay),
        }
        return values, RetryScheduled(attempt=attempt, delay_seconds=delay, reason=reason)

    exhausted = retryable and attempt >= settings.max_attempts
    fail_reason = FailureReason.MAX_ATTEMPTS if exhausted else reason
    values = JobUpdate(
        status=JobStatus.FAILED,
        error=failure.error,
        worker=None,
        lease_until=None,
        finished_at=now,
    )
    return values, JobFailed(reason=fail_reason)


def event(
    engine: Engine,
    lease: Lease,
    data: JobEventData,
    settings: QueueSettings,
    clock: Clock,
) -> None:
    """Renew the job's lease and append a progress event under the lease fence.

    Args:
        engine: Database engine.
        lease: Active worker lease.
        data: The event and its measured facts.
        settings: Queue configuration (supplies ``lease_seconds``).
        clock: Aware-UTC clock.

    Raises:
        LeaseLost: If the lease is no longer active on this job.
    """
    now = clock()
    with Session(engine) as session:
        res = session.exec(
            update(Job)
            .where(*lease_fence(lease))
            .values(lease_until=now + timedelta(seconds=settings.lease_seconds))
        )
        if res.rowcount != 1:
            session.rollback()
            raise LeaseLost(messages.LEASE_LOST.format(job_id=lease.job_id))
        append_events(session, lease.job_id, now, data)
        session.commit()


def complete(engine: Engine, lease: Lease, done: Completion, clock: Clock) -> None:
    """Mark a job done under the lease fence, save its domain rows and append its final event.

    Developer note: ``done.on_commit`` runs only after the fenced update matched this
    lease, and in the same transaction, so a stale worker never writes domain rows and a
    failing write leaves the job running with nothing saved.

    Args:
        engine: Database engine.
        lease: Active worker lease.
        done: The result, final event and optional domain row writer.
        clock: Aware-UTC clock.

    Raises:
        LeaseLost: If the lease is no longer active on this job.
    """
    now = clock()
    with Session(engine) as session:
        res = session.exec(
            update(Job)
            .where(*lease_fence(lease))
            .values(
                status=JobStatus.DONE,
                result=done.result.model_dump(mode="json"),
                error=None,
                worker=None,
                lease_until=None,
                finished_at=now,
            )
        )
        if res.rowcount != 1:
            session.rollback()
            raise LeaseLost(messages.LEASE_LOST.format(job_id=lease.job_id))
        try:
            if done.on_commit is not None:
                done.on_commit(session)
            append_events(session, lease.job_id, now, done.final)
            session.commit()
        except Exception:
            session.rollback()
            raise


def retry_or_fail(
    engine: Engine, lease: Lease, failure: Failure, settings: QueueSettings, clock: Clock
) -> None:
    """Schedule a retry with exponential backoff or fail the job under the lease fence.

    Args:
        engine: Database engine.
        lease: Active worker lease.
        failure: Why the attempt failed and whether it may be retried.
        settings: Queue configuration.
        clock: Aware-UTC clock.

    Raises:
        LeaseLost: If the lease is no longer active on this job.
    """
    now = clock()
    values, follow_up = failure_transition(lease.attempt, failure, settings, now)
    with Session(engine) as session:
        res = session.exec(update(Job).where(*lease_fence(lease)).values(**values))
        if res.rowcount != 1:
            session.rollback()
            raise LeaseLost(messages.LEASE_LOST.format(job_id=lease.job_id))
        append_events(session, lease.job_id, now, follow_up)
        session.commit()
