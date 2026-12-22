"""Ending the jobs of a lecture that is being deleted."""

from datetime import datetime

from sqlalchemy import update
from sqlmodel import Session, col

from app import messages
from app.events import FailureReason, JobFailed
from app.models.job import Job, JobStatus
from app.queue.enqueue import LECTURE_KEY
from app.queue.transitions import append_events


def end_lecture_jobs(session: Session, lecture_id: int, now: datetime) -> None:
    """Fail every queued and running job whose input names the lecture.

    Developer note: SQLite gives a deleted lecture's id to the next one, so a job left alive
    would save its result there and block a new run. Clearing the running status and worker
    makes the lease fence refuse the worker's next write. One ``UPDATE`` finds and ends the
    jobs, so none can finish between the two steps.

    Args:
        session: Open session; the caller commits together with the delete.
        lecture_id: The lecture about to be deleted.
        now: When the jobs end.
    """
    ended = session.exec(
        update(Job)
        .where(
            col(Job.status).in_([JobStatus.QUEUED, JobStatus.RUNNING]),
            col(Job.input)[LECTURE_KEY].as_integer() == lecture_id,
        )
        .values(
            status=JobStatus.FAILED,
            error=messages.LECTURE_JOB_NO_LECTURE.format(lecture_id=lecture_id),
            worker=None,
            lease_until=None,
            finished_at=now,
        )
        .returning(col(Job.id))
    ).all()
    for (job_id,) in ended:
        append_events(session, job_id, now, JobFailed(reason=FailureReason.CRASH))
