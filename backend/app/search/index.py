"""Keeping the FTS5 search index and the lecture chunks in sync with stored lectures."""

from sqlalchemy import Engine, delete, insert
from sqlmodel import Session, col, select

from app.models.common import saved_id
from app.models.lecture import Lecture
from app.models.search_chunk import LectureChunk
from app.search.chunk import chunk_segments
from app.search.fts import segment_fts
from app.text_normalize import normalize_marks


def ensure_search_index(engine: Engine) -> None:
    """Index lectures with no ``segment_fts`` rows or chunks, and refresh rows in an old spelling.

    Developer note: the tables themselves come from migrations; this backfill indexes lectures
    stored before the index (or Search v2's chunks) existed, so an old ``app.db`` needs no
    rebuild. Chunk embeddings are not made here: search fills them in lazily. Rows written
    before ``normalize_marks`` was applied are rewritten alone, so paid embeddings are kept.

    Args:
        engine: Database engine.
    """
    with Session(engine) as session:
        conn = session.connection()
        indexed: set[int] = set()
        outdated: set[int] = set()
        for lecture_id, text in conn.execute(select(segment_fts.c.lecture_id, segment_fts.c.text)):
            indexed.add(lecture_id)
            if normalize_marks(text) != text:
                outdated.add(lecture_id)
        chunked = set(session.exec(select(LectureChunk.lecture_id).distinct()))
        done = indexed & chunked
        for lecture in session.exec(select(Lecture).where(col(Lecture.id).not_in(done))):
            index_lecture(session, lecture)
        for lecture in session.exec(select(Lecture).where(col(Lecture.id).in_(outdated & done))):
            _index_text(session, lecture)
        session.commit()


def _index_text(session: Session, lecture: Lecture) -> None:
    """Replace a lecture's ``segment_fts`` rows with its normalized segment texts."""
    lecture_id = saved_id(lecture.id, "lecture")
    rows = [
        {
            "text": normalize_marks(seg.text),
            "course_id": lecture.course_id,
            "lecture_id": lecture_id,
            "seg_index": i,
        }
        for i, seg in enumerate(lecture.segments)
    ]
    conn = session.connection()
    conn.execute(delete(segment_fts).where(segment_fts.c.lecture_id == lecture_id))
    if rows:
        conn.execute(insert(segment_fts), rows)


def index_lecture(session: Session, lecture: Lecture) -> None:
    """Replace a lecture's index rows and chunks (not yet embedded) in the caller's transaction.

    Args:
        session: Open session; the caller commits.
        lecture: Lecture with an assigned id.
    """
    lecture_id = saved_id(lecture.id, "lecture")
    delete_lecture_index(session, lecture_id)
    _index_text(session, lecture)
    session.add_all(
        LectureChunk(
            course_id=lecture.course_id,
            lecture_id=lecture_id,
            chunk_index=span.chunk_index,
            start_seg_index=span.start_seg_index,
            end_seg_index=span.end_seg_index,
            text=span.text,
        )
        for span in chunk_segments(lecture.segments)
    )


def delete_lecture_index(session: Session, lecture_id: int) -> None:
    """Remove a lecture's index rows (FTS5 tables ignore ``ON DELETE CASCADE``) and chunks.

    Args:
        session: Open session; the caller commits.
        lecture_id: Lecture id.
    """
    conn = session.connection()
    conn.execute(delete(segment_fts).where(segment_fts.c.lecture_id == lecture_id))
    conn.execute(delete(LectureChunk).where(col(LectureChunk.lecture_id) == lecture_id))


def delete_course_index(session: Session, course_id: int) -> None:
    """Remove every index row and chunk of a course.

    Args:
        session: Open session; the caller commits.
        course_id: Course id.
    """
    conn = session.connection()
    conn.execute(delete(segment_fts).where(segment_fts.c.course_id == course_id))
    conn.execute(delete(LectureChunk).where(col(LectureChunk.course_id) == course_id))
