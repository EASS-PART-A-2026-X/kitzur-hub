"""Putting jobs on the queue and claiming them for a worker."""

from dataclasses import dataclass
from datetime import timedelta

from pydantic import BaseModel
from sqlalchemy import Engine, func, update
from sqlmodel import Session, col, select

from app import messages
from app.events import (
    AttemptStarted,
    Queued,
)
from app.models.common import UnsavedRowError, saved_id
from app.models.course import Course
from app.models.job import Job, JobKind, JobStatus
from app.models.lecture import Lecture
from app.queue.errors import (
    JobActive,
    JobCourseMissing,
    JobLectureMissing,
    QueueFull,
    RateLimitExceeded,
)
from app.queue.lease import Lease
from app.queue.settings import Clock, QueueSettings
from app.queue.throttle import check_rate_limit, record_usage
from app.queue.transitions import append_events
from app.write_lock import begin_write

# The job input key that names a lecture, for one active job per lecture.
LECTURE_KEY = "lecture_id"


@dataclass(frozen=True)
class JobRequest:
    """What to queue.

    Attributes:
        kind: Pipeline kind to run.
        input: The pipeline input for this job kind; stored as JSON.
        course_id: Optional owning course id.
        one_per_course: Refuse when the course already has a queued or running job of
            this kind, checked under the same write lock as the insert.
        one_per_lecture: Refuse when a queued or running job of this kind already has the
            same ``lecture_id`` in its input, checked under the same write lock.
    """

    kind: JobKind
    input: BaseModel
    course_id: int | None = None
    one_per_course: bool = False
    one_per_lecture: int | None = None


def enqueue(engine: Engine, request: JobRequest, settings: QueueSettings, clock: Clock) -> Job:
    """Queue a new job atomically while enforcing ``settings.queue_max``.

    Developer note: on SQLite, ``begin_write`` acquires the write lock before
    counting queued rows so concurrent callers cannot slip past ``queue_max``.

    Args:
        engine: Database engine.
        request: The job to queue.
        settings: Queue configuration.
        clock: Aware-UTC clock.

    Returns:
        The persisted and refreshed ``Job``.

    Raises:
        JobCourseMissing: If ``request.course_id`` names a course that no longer exists.
        QueueFull: If ``QUEUED`` jobs already meet or exceed ``settings.queue_max``.
        JobActive: If ``request.one_per_course`` and the course already has an active job
            of that kind, or ``request.one_per_lecture`` and that lecture has one.
        RateLimitExceeded: If an hourly AI limit is used up.
    """
    kind, course_id = request.kind, request.course_id
    now = clock()
    with Session(engine) as session:
        begin_write(session.connection())
        if course_id is not None and session.get(Course, course_id) is None:
            session.rollback()
            raise JobCourseMissing(course_id, kind)
        lecture_id = request.one_per_lecture
        if lecture_id is not None:
            lecture = session.get(Lecture, lecture_id)
            if lecture is None or (course_id is not None and lecture.course_id != course_id):
                session.rollback()
                raise JobLectureMissing(lecture_id, kind)
        count = session.exec(
            select(func.count()).select_from(Job).where(Job.status == JobStatus.QUEUED)
        ).one()
        if count >= settings.queue_max:
            session.rollback()
            raise QueueFull(messages.QUEUE_FULL_INTERNAL)
        if request.one_per_course and course_id is not None:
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
                raise JobActive(
                    messages.COURSE_JOB_ACTIVE.format(course_id=course_id, kind=kind), kind
                )

        if lecture_id is not None and active_lecture_job(session, kind, lecture_id) is not None:
            session.rollback()
            raise JobActive(
                messages.LECTURE_JOB_ACTIVE.format(lecture_id=lecture_id, kind=kind), kind
            )
        try:
            check_rate_limit(session, kind, now, settings)
        except RateLimitExceeded:
            session.rollback()
            raise

        job = Job(
            kind=kind,
            course_id=course_id,
            input=request.input.model_dump(mode="json"),
            created_at=now,
            available_at=now,
        )
        session.add(job)
        record_usage(session, kind, now, settings)
        session.flush()
        append_events(session, saved_id(job.id, "job"), now, Queued(position=count + 1))
        session.commit()
        session.refresh(job)
        return job


def active_lecture_job(session: Session, kind: JobKind, lecture_id: int) -> int | None:
    """Return the id of a queued or running job of ``kind`` whose input names the lecture.

    Args:
        session: Open session.
        kind: The job kind.
        lecture_id: The lecture named by the job input.

    Returns:
        The oldest such job's id, or None.
    """
    return session.exec(
        select(Job.id)
        .where(
            Job.kind == kind,
            col(Job.status).in_([JobStatus.QUEUED, JobStatus.RUNNING]),
            col(Job.input)[LECTURE_KEY].as_integer() == lecture_id,
        )
        .order_by(col(Job.id))
    ).first()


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
        if job_id is None or started_at is None:
            raise UnsavedRowError(messages.CLAIMED_ROW_UNSAVED)
        append_events(session, job_id, now, AttemptStarted(attempt=attempt))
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
