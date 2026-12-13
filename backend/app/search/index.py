"""Keeping the FTS5 search index in sync with stored lectures."""

from sqlalchemy import Engine, text
from sqlmodel import Session, col, select

from app.models.common import saved_id
from app.models.lecture import Lecture


def ensure_search_index(engine: Engine) -> None:
    """Index every lecture that has no rows in ``segment_fts`` yet.

    Developer note: the table itself comes from the baseline migration; this backfill
    indexes lectures stored before the index existed, so an old ``app.db`` needs no rebuild.

    Args:
        engine: Database engine.
    """
    with Session(engine) as session:
        indexed = {
            row[0]
            for row in session.connection().execute(
                text("SELECT DISTINCT lecture_id FROM segment_fts")
            )
        }
        for lecture in session.exec(select(Lecture).where(col(Lecture.id).not_in(indexed))):
            index_lecture(session, lecture)
        session.commit()


def index_lecture(session: Session, lecture: Lecture) -> None:
    """Replace a lecture's index rows inside the caller's transaction.

    Args:
        session: Open session; the caller commits.
        lecture: Lecture with an assigned id.
    """
    lecture_id = saved_id(lecture.id, "lecture")
    delete_lecture_index(session, lecture_id)
    rows = [
        {"text": seg.text, "course_id": lecture.course_id, "lecture_id": lecture_id, "i": i}
        for i, seg in enumerate(lecture.segments)
    ]
    if rows:
        session.connection().execute(
            text(
                "INSERT INTO segment_fts (text, course_id, lecture_id, seg_index) "
                "VALUES (:text, :course_id, :lecture_id, :i)"
            ),
            rows,
        )


def delete_lecture_index(session: Session, lecture_id: int) -> None:
    """Remove a lecture's index rows (FTS5 tables ignore ``ON DELETE CASCADE``).

    Args:
        session: Open session; the caller commits.
        lecture_id: Lecture id.
    """
    session.connection().execute(
        text("DELETE FROM segment_fts WHERE lecture_id = :id"), {"id": lecture_id}
    )


def delete_course_index(session: Session, course_id: int) -> None:
    """Remove every index row of a course.

    Args:
        session: Open session; the caller commits.
        course_id: Course id.
    """
    session.connection().execute(
        text("DELETE FROM segment_fts WHERE course_id = :id"), {"id": course_id}
    )
