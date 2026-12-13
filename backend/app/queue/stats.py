"""Queue counters for the health endpoint."""

from sqlalchemy import Engine, func
from sqlmodel import Session, col, select

from app.models.job import Job, JobStatus
from app.queue.settings import Clock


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
