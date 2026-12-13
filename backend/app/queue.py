"""SQLite-backed job queue settings, clock, and atomic state transitions."""

import os
from collections.abc import Callable
from dataclasses import dataclass, fields
from datetime import UTC, datetime, timedelta
from typing import Any, Self

from pydantic import BaseModel
from sqlalchemy import Engine, func, not_, or_, update
from sqlmodel import Session, col, select

from app.events import (
    AnswerSaved,
    AttemptStarted,
    FailureReason,
    JobEventData,
    JobFailed,
    LeaseExpired,
    Queued,
    RetryScheduled,
    stored_facts,
)
from app.models.job import Job, JobEvent, JobKind, JobStatus

Clock = Callable[[], datetime]
FINISHED = (JobStatus.DONE, JobStatus.FAILED)


class QueueFull(Exception):
    """Raised when ``enqueue`` exceeds ``QueueSettings.queue_max``."""


class JobActive(Exception):
    """Raised when ``enqueue`` is asked for one active job per course and one already exists."""


class LeaseLost(Exception):
    """Raised when a worker's lease was expired, reclaimed, or otherwise replaced."""


@dataclass(frozen=True)
class Lease:
    """Ownership token returned by ``claim`` and passed to fenced queue writes."""

    job_id: int
    worker: str
    attempt: int
    kind: JobKind
    input: dict[str, Any]
    started_at: datetime
    course_id: int | None = None


def utcnow() -> datetime:
    """Return the current timezone-aware UTC instant."""
    return datetime.now(UTC)


@dataclass(frozen=True)
class QueueSettings:
    """Configuration for the job queue and worker pool."""

    workers: int = 2
    queue_max: int = 20
    lease_seconds: int = 60
    max_attempts: int = 3
    poll_seconds: float = 1.0
    recover_on_startup: bool = True

    @classmethod
    def from_env(cls) -> Self:
        """Load queue settings from ``JOB_*`` environment variables.

        Returns:
            Parsed settings with field defaults applied for unset variables.
        """
        # Each variable is JOB_<FIELD>, so defaults live only on the fields above.
        overrides: dict[str, Any] = {}
        for field in fields(cls):
            raw = os.environ.get(f"JOB_{field.name.upper()}")
            if raw is None:
                continue
            if isinstance(field.default, bool):
                overrides[field.name] = raw.strip().lower() in {"1", "true", "yes", "on"}
            else:
                overrides[field.name] = type(field.default)(raw)
        return cls(**overrides)


def _lease_fence(lease: Lease) -> tuple[Any, ...]:
    """Return WHERE predicates ensuring the caller still owns the active lease."""
    return (
        col(Job.id) == lease.job_id,
        col(Job.status) == JobStatus.RUNNING,
        col(Job.worker) == lease.worker,
        col(Job.attempt) == lease.attempt,
    )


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


def _running_jobs(engine: Engine, *where: Any) -> list[tuple[int | None, JobKind, str | None, int]]:
    """Return ``(id, kind, worker, attempt)`` for RUNNING jobs matching ``where``.

    Developer note: ``JobKind(kind)`` is a no-op at runtime; it narrows the column
    type, which the type checker infers as ``str`` for a multi-column select.
    """
    with Session(engine) as session:
        rows = session.exec(
            select(Job.id, Job.kind, Job.worker, Job.attempt).where(
                Job.status == JobStatus.RUNNING, *where
            )
        ).all()
    return [(job_id, JobKind(kind), worker, attempt) for job_id, kind, worker, attempt in rows]


def _sweep_candidates(
    engine: Engine,
    candidates: list[tuple[int | None, JobKind, str | None, int]],
    settings: QueueSettings,
    now: datetime,
    retry_safe: Callable[[JobKind], bool],
    *,
    extra_where: tuple[Any, ...] = (),
    immediate: bool = False,
) -> int:
    """Sweep candidate RUNNING jobs using a fenced conditional UPDATE per job.

    Developer note: candidates are collected in a separate read session so each
    sweep transaction starts directly with ``UPDATE`` instead of upgrading a WAL
    read snapshot to a write lock (which would raise ``SQLITE_BUSY_SNAPSHOT``).
    """
    swept = 0
    delay_seconds = 0 if immediate else None
    for job_id, kind, worker, attempt in candidates:
        if job_id is None:
            continue
        values, follow_up = _failure_transition(
            attempt,
            FailureReason.LEASE_EXPIRED,
            "Job lease expired",
            retry_safe(kind),
            settings,
            now,
            delay_seconds=delay_seconds,
        )
        worker_match = col(Job.worker).is_(None) if worker is None else col(Job.worker) == worker
        with Session(engine) as session:
            res = session.exec(
                update(Job)
                .where(
                    col(Job.id) == job_id,
                    col(Job.status) == JobStatus.RUNNING,
                    worker_match,
                    col(Job.attempt) == attempt,
                    *extra_where,
                )
                .values(**values)
            )
            if res.rowcount != 1:
                session.rollback()
                continue
            _append_events(session, job_id, now, LeaseExpired(attempt=attempt), follow_up)
            session.commit()
            swept += 1
    return swept


def enqueue(
    engine: Engine,
    kind: JobKind,
    input: BaseModel,
    settings: QueueSettings,
    clock: Clock,
    *,
    course_id: int | None = None,
    one_per_course: bool = False,
) -> Job:
    """Queue a new job atomically while enforcing ``settings.queue_max``.

    Developer note: on SQLite, ``BEGIN IMMEDIATE`` acquires the write lock before
    counting queued rows so concurrent callers cannot slip past ``queue_max``.

    Args:
        engine: Database engine.
        kind: Pipeline kind to run.
        input: The pipeline input for this job kind; stored as JSON.
        settings: Queue configuration.
        clock: Aware-UTC clock.
        course_id: Optional owning course id.
        one_per_course: Refuse when the course already has a queued or running job of
            this kind, checked under the same write lock as the insert.

    Returns:
        The persisted and refreshed ``Job``.

    Raises:
        QueueFull: If ``QUEUED`` jobs already meet or exceed ``settings.queue_max``.
        JobActive: If ``one_per_course`` and the course already has an active job of ``kind``.
    """
    now = clock()
    with Session(engine) as session:
        if engine.dialect.name == "sqlite":
            session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        count = session.exec(
            select(func.count()).select_from(Job).where(Job.status == JobStatus.QUEUED)
        ).one()
        if count >= settings.queue_max:
            session.rollback()
            raise QueueFull("Job queue is full")
        if one_per_course and course_id is not None:
            active = session.exec(
                select(func.count())
                .select_from(Job)
                .where(
                    Job.kind == kind,
                    Job.course_id == course_id,
                    col(Job.status).in_([JobStatus.QUEUED, JobStatus.RUNNING]),
                )
            ).one()
            if active:
                session.rollback()
                raise JobActive(f"Course {course_id} already has an active {kind} job")

        job = Job(
            kind=kind,
            course_id=course_id,
            input=input.model_dump(mode="json"),
            created_at=now,
            available_at=now,
        )
        session.add(job)
        session.flush()
        assert job.id is not None
        _append_events(session, job.id, now, Queued(position=count + 1))
        session.commit()
        session.refresh(job)
        return job


def claim(engine: Engine, worker: str, settings: QueueSettings, clock: Clock) -> Lease | None:
    """Atomically claim the oldest available queued job for ``worker``.

    Developer note: a single ``UPDATE ... WHERE id = (SELECT ...) RETURNING ...``
    statement acquires SQLite's write lock directly and preserves enum and JSON
    types via SQLAlchemy Core.

    Args:
        engine: Database engine.
        worker: Unique worker identifier for this claim.
        settings: Queue configuration.
        clock: Aware-UTC clock.

    Returns:
        A ``Lease`` for the claimed job, or ``None`` if no job is available.
    """
    now = clock()
    subq = (
        select(Job.id)
        .where(Job.status == JobStatus.QUEUED, col(Job.available_at) <= now)
        .order_by(col(Job.id))
        .limit(1)
        .scalar_subquery()
    )
    stmt = (
        update(Job)
        .where(col(Job.id) == subq)
        .values(
            status=JobStatus.RUNNING,
            worker=worker,
            attempt=col(Job.attempt) + 1,
            lease_until=now + timedelta(seconds=settings.lease_seconds),
            started_at=now,
        )
        .returning(
            col(Job.id),
            col(Job.attempt),
            col(Job.kind),
            col(Job.input),
            col(Job.started_at),
            col(Job.course_id),
        )
    )
    with Session(engine) as session:
        row = session.exec(stmt).first()
        if row is None:
            session.rollback()
            return None
        job_id, attempt, kind, job_input, started_at, course_id = row
        assert job_id is not None and started_at is not None
        _append_events(session, job_id, now, AttemptStarted(attempt=attempt))
        session.commit()
    return Lease(
        job_id=job_id,
        worker=worker,
        attempt=attempt,
        kind=kind,
        input=job_input,
        started_at=started_at,
        course_id=course_id,
    )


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


def sweep_expired(
    engine: Engine,
    settings: QueueSettings,
    clock: Clock,
    retry_safe: Callable[[JobKind], bool],
) -> int:
    """Sweep expired RUNNING jobs back to queued (with backoff) or failed.

    Args:
        engine: Database engine.
        settings: Queue configuration.
        clock: Aware-UTC clock.
        retry_safe: Predicate returning whether ``kind`` is safe to retry.

    Returns:
        Number of expired jobs swept.
    """
    now = clock()
    expired_filter = or_(col(Job.lease_until) < now, col(Job.lease_until).is_(None))
    candidates = _running_jobs(engine, expired_filter)
    return _sweep_candidates(
        engine,
        candidates,
        settings,
        now,
        retry_safe,
        extra_where=(expired_filter,),
    )


def recover_previous_boots(
    engine: Engine,
    boot_prefix: str,
    settings: QueueSettings,
    clock: Clock,
    retry_safe: Callable[[JobKind], bool],
) -> int:
    """Immediately recover RUNNING jobs left behind by earlier process boots.

    Args:
        engine: Database engine.
        boot_prefix: Worker name prefix identifying the current process boot.
        settings: Queue configuration.
        clock: Aware-UTC clock.
        retry_safe: Predicate returning whether ``kind`` is safe to retry.

    Returns:
        Number of prior-boot jobs recovered.
    """
    now = clock()
    candidates = _running_jobs(
        engine,
        or_(
            col(Job.worker).is_(None),
            not_(col(Job.worker).startswith(boot_prefix, autoescape=True)),
        ),
    )
    return _sweep_candidates(engine, candidates, settings, now, retry_safe, immediate=True)


def stats(engine: Engine, clock: Clock) -> tuple[int, int, float | None]:
    """Return ``(queued, running, oldest_queued_seconds)`` queue depth metrics.

    Args:
        engine: Database engine.
        clock: Aware-UTC clock.

    Returns:
        Count of queued jobs, count of running jobs, and age in seconds of the
        oldest queued job (clamped ``>= 0.0``), or ``None`` when none are queued.
    """
    now = clock()
    with Session(engine) as session:
        queued, oldest = session.exec(
            select(func.count(col(Job.id)), func.min(Job.created_at)).where(
                Job.status == JobStatus.QUEUED
            )
        ).one()
        running = session.exec(
            select(func.count()).select_from(Job).where(Job.status == JobStatus.RUNNING)
        ).one()
    if queued == 0 or oldest is None:
        return (queued, running, None)
    return (queued, running, max(0.0, (now - oldest).total_seconds()))
