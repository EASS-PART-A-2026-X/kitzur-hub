"""Helpers shared by the job queue tests."""

from sqlalchemy import Engine
from sqlmodel import Session, col, select

from app.models.job import JobEvent


def job_events(engine: Engine, job_id: int) -> list[tuple[int, str, dict]]:
    """Read a job's events as (seq, type, data) tuples in order."""
    with Session(engine) as session:
        rows = session.exec(
            select(JobEvent).where(JobEvent.job_id == job_id).order_by(col(JobEvent.seq))
        ).all()
        return [(row.seq, row.type, row.data) for row in rows]
