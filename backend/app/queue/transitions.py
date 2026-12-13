"""Job state transitions after claim: progress events and finishing."""

from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from pydantic import BaseModel
from sqlalchemy import Engine, func, update
from sqlmodel import Session, col, select

from app.events import (
    AnswerSaved,
    FailureReason,
    JobEventData,
    JobFailed,
    RetryScheduled,
    stored_facts,
)
from app.models.job import Job, JobEvent, JobStatus
from app.queue.errors import LeaseLost
from app.queue.lease import Lease, _lease_fence
from app.queue.settings import Clock, QueueSettings


def _append_events(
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


def _failure_transition(
    attempt: int,
    reason: FailureReason,
    error: str,
    retryable: bool,
    settings: QueueSettings,
    now: datetime,
    *,
    delay_seconds: int | None = None,
) -> tuple[dict[str, Any], JobEventData]:
    """Compute column updates and follow-up event for a retryable or terminal failure."""
    if retryable and attempt < settings.max_attempts:
        delay = 2**attempt if delay_seconds is None else delay_seconds
        values: dict[str, Any] = {
            "status": JobStatus.QUEUED,
            "worker": None,
            "lease_until": None,
            "started_at": None,
            "available_at": now + timedelta(seconds=delay),
        }
        return values, RetryScheduled(attempt=attempt, delay_seconds=delay, reason=reason)

    exhausted = retryable and attempt >= settings.max_attempts
    fail_reason = FailureReason.MAX_ATTEMPTS if exhausted else reason
    values = {
        "status": JobStatus.FAILED,
        "error": error,
        "worker": None,
        "lease_until": None,
        "finished_at": now,
    }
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
            .where(*_lease_fence(lease))
            .values(lease_until=now + timedelta(seconds=settings.lease_seconds))
        )
        if res.rowcount != 1:
            session.rollback()
            raise LeaseLost(f"Lost lease on job {lease.job_id}")
        _append_events(session, lease.job_id, now, data)
        session.commit()


def complete(
    engine: Engine,
    lease: Lease,
    result: BaseModel,
    final: AnswerSaved,
    clock: Clock,
    *,
    on_commit: Callable[[Session], dict[str, Any] | None] | None = None,
) -> None:
    """Mark a job done under the lease fence, optionally committing domain rows atomically.

    Args:
        engine: Database engine.
        lease: Active worker lease.
        result: The pipeline result; stored as JSON.
        final: The final event and its measured facts.
        clock: Aware-UTC clock.
        on_commit: Optional callback run in the same transaction; returning a dict
            replaces ``Job.result``.

    Raises:
        LeaseLost: If the lease is no longer active on this job.
    """
    now = clock()
    with Session(engine) as session:
        res = session.exec(
            update(Job)
            .where(*_lease_fence(lease))
            .values(
                status=JobStatus.DONE,
                result=result.model_dump(mode="json"),
                error=None,
                worker=None,
                lease_until=None,
                finished_at=now,
            )
        )
        if res.rowcount != 1:
            session.rollback()
            raise LeaseLost(f"Lost lease on job {lease.job_id}")
        try:
            if on_commit is not None:
                updated = on_commit(session)
                if updated is not None:
                    session.exec(
                        update(Job).where(col(Job.id) == lease.job_id).values(result=updated)
                    )
            _append_events(session, lease.job_id, now, final)
            session.commit()
        except Exception:
            session.rollback()
            raise


def retry_or_fail(
    engine: Engine,
    lease: Lease,
    reason: FailureReason,
    error: str,
    retryable: bool,
    settings: QueueSettings,
    clock: Clock,
) -> None:
    """Schedule a retry with exponential backoff or fail the job under the lease fence.

    Args:
        engine: Database engine.
        lease: Active worker lease.
        reason: Why the attempt failed.
        error: Human-readable error stored if the job fails.
        retryable: Whether this failure is safe and eligible to retry.
        settings: Queue configuration.
        clock: Aware-UTC clock.

    Raises:
        LeaseLost: If the lease is no longer active on this job.
    """
    now = clock()
    values, follow_up = _failure_transition(lease.attempt, reason, error, retryable, settings, now)
    with Session(engine) as session:
        res = session.exec(update(Job).where(*_lease_fence(lease)).values(**values))
        if res.rowcount != 1:
            session.rollback()
            raise LeaseLost(f"Lost lease on job {lease.job_id}")
        _append_events(session, lease.job_id, now, follow_up)
        session.commit()
