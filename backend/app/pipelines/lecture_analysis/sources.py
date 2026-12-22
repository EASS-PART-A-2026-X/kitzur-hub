"""What a lecture analysis reads once, before any AI call: the lecture and its course name."""

from dataclasses import dataclass
from datetime import date

from kitzur_contracts.limits import COURSE_NAME_MAX, LECTURE_TITLE_MAX
from sqlmodel import Session

from app import messages
from app.events import FailureReason
from app.models.course import Course
from app.models.lecture import Lecture, Segment
from app.pipelines.registry import Context, JobError


@dataclass(frozen=True)
class LectureSnapshot:
    """Plain values copied out of the session, so no ORM row is held across network I/O.

    Attributes:
        lecture_id: The analyzed lecture.
        course_id: Its course.
        course_name: The course's display name.
        title: The lecture's title.
        segments: Its transcript; a segment's index is its position.
        sha256: The transcript's hash, to recognize the same lecture when saving.
        held_on: Optional calendar date when the lecture took place.
    """

    lecture_id: int
    course_id: int
    course_name: str
    title: str
    segments: list[Segment]
    sha256: str
    held_on: date | None = None


def load_lecture(ctx: Context, lecture_id: int) -> LectureSnapshot:
    """Read the lecture and its course name in a short-lived session.

    Args:
        ctx: Pipeline execution context.
        lecture_id: The lecture to analyze.

    Returns:
        The snapshot.

    Raises:
        JobError: The lecture or its course is gone, or it has no transcript (not retryable).
    """
    with Session(ctx.engine) as session:
        lecture = session.get(Lecture, lecture_id)
        course = None if lecture is None else session.get(Course, lecture.course_id)
        if lecture is None or course is None:
            error = messages.LECTURE_JOB_NO_LECTURE.format(lecture_id=lecture_id)
            raise JobError(FailureReason.CRASH, error, retryable=False)
        if not lecture.segments:
            error = messages.LECTURE_NO_SEGMENTS.format(lecture_id=lecture_id)
            raise JobError(FailureReason.CRASH, error, retryable=False)
        return LectureSnapshot(
            lecture_id=lecture_id,
            course_id=lecture.course_id,
            course_name=course.name[:COURSE_NAME_MAX],
            title=lecture.title[:LECTURE_TITLE_MAX],
            segments=list(lecture.segments),
            sha256=lecture.sha256,
            held_on=lecture.held_on,
        )


def require_same_lecture(session: Session, lecture: LectureSnapshot) -> None:
    """Make sure the snapshot's id still names the lecture it was read from.

    Developer note: SQLite reuses a deleted lecture's id, and a job that chose its lecture
    itself (practice from the newest one) is not ended by the delete, so its lease is still valid.

    Args:
        session: The job's completing session.
        lecture: The snapshot the results were made from.

    Raises:
        JobError: The lecture is gone, or its id now belongs to another one (not retryable).
    """
    found = session.get(Lecture, lecture.lecture_id)
    if found is None or found.course_id != lecture.course_id or found.sha256 != lecture.sha256:
        error = messages.LECTURE_JOB_NO_LECTURE.format(lecture_id=lecture.lecture_id)
        raise JobError(FailureReason.CRASH, error, retryable=False)
