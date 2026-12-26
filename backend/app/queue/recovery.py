"""Recovery of jobs whose worker lease expired or whose process restarted."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import ColumnElement, Engine, not_, or_, update
from sqlmodel import Session, col, select

from app import messages
from app.events import (
    FailureReason,
    LeaseExpired,
)
from app.models.job import Job, JobKind, JobStatus
from app.queue.settings import Clock, QueueSettings
from app.queue.transitions import Failure, append_events, failure_transition


def _running_jobs(
    engine: Engine, *where: ColumnElement[bool]
) -> list[tuple[int | None, JobKind, str | None, int]]:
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


@dataclass(frozen=True)
class SweepPolicy:
    """How a sweep treats the jobs it takes back.

    Attributes:
        retry_safe: Whether a job of this kind may run again.
        extra_where: More conditions every fenced UPDATE must still meet.
        immediate: Requeue without backoff (the previous boot is gone, nothing to wait for).
    """

    retry_safe: Callable[[JobKind], bool]
    extra_where: tuple[ColumnElement[bool], ...] = ()
    immediate: bool = False


def _sweep_candidates(
    engine: Engine,
    candidates: list[tuple[int | None, JobKind, str | None, int]],
    settings: QueueSettings,
    now: datetime,
    policy: SweepPolicy,
) -> int:
    """Sweep candidate RUNNING jobs using a fenced conditional UPDATE per job.

    Developer note: candidates are collected in a separate read session so each
    sweep transaction starts directly with ``UPDATE`` instead of upgrading a WAL
    read snapshot to a write lock (which would raise ``SQLITE_BUSY_SNAPSHOT``).
    """
    swept = 0
    delay_seconds = 0 if policy.immediate else None
    for job_id, kind, worker, attempt in candidates:
        if job_id is None:
            continue
        values, follow_up = failure_transition(
            attempt,
            Failure(
                FailureReason.LEASE_EXPIRED,
                messages.JOB_LEASE_EXPIRED,
                policy.retry_safe(kind),
            ),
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
                    *policy.extra_where,
                )
                .values(**values)
            )
            if res.rowcount != 1:
                session.rollback()
                continue
            append_events(session, job_id, now, LeaseExpired(attempt=attempt), follow_up)
            session.commit()
            swept += 1
    return swept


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
    policy = SweepPolicy(retry_safe, extra_where=(expired_filter,))
    return _sweep_candidates(engine, candidates, settings, now, policy)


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
    policy = SweepPolicy(retry_safe, immediate=True)
    return _sweep_candidates(engine, candidates, settings, now, policy)
