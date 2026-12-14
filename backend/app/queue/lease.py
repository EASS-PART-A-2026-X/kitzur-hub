"""A worker's claim on a running job, and the fence that checks it."""

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import ColumnElement
from sqlmodel import col

from app.models.common import JsonObject
from app.models.job import Job, JobKind, JobStatus


@dataclass(frozen=True)
class Lease:
    """Ownership token returned by ``claim`` and passed to fenced queue writes."""

    job_id: int
    worker: str
    attempt: int
    kind: JobKind
    input: JsonObject
    started_at: datetime
    course_id: int | None = None


def lease_fence(lease: Lease) -> tuple[ColumnElement[bool], ...]:
    """Return WHERE predicates ensuring the caller still owns the active lease."""
    return (
        col(Job.id) == lease.job_id,
        col(Job.status) == JobStatus.RUNNING,
        col(Job.worker) == lease.worker,
        col(Job.attempt) == lease.attempt,
    )
