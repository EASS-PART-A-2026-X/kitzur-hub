"""Filling in chunk embeddings through the AI service, best effort.

Developer note: embeddings are an upgrade, never a requirement. Every caller (lecture upload,
search) must keep working when the AI service is offline (``enabled=False``), down or broken, so
these helpers log and return instead of raising. Writes happen in a dedicated short-lived session
via Core UPDATE so a caller's read session is never committed or expired and a concurrently deleted
lecture row becomes a safe zero-row update instead of ``StaleDataError``.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.limits import EMBED_BATCH_MAX, EMBED_TEXT_MAX
from sqlalchemy import Engine, or_, update
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Session, col, select

from app.ai_client import AIClient
from app.ai_errors import AIServiceBadOutput, AIServiceRejected, AIServiceUnavailable
from app.models.search_chunk import LectureChunk
from app.search.chunk import pack_vector
from app.search.job_ai import RetrievalAI

logger = logging.getLogger(__name__)

SKIPPED = "chunk embedding skipped: %s"


@dataclass(frozen=True)
class _PendingChunk:
    """A chunk to embed, as plain values read before any network call."""

    id: int
    lecture_id: int
    text: str


def _write_batch(session: Session, updates: list[tuple[_PendingChunk, bytes]], model: str) -> bool:
    """Persist one batch of packed embeddings in its own short-lived write session.

    Developer note: SQLite reuses the ids of deleted rows, so an id alone could name a chunk of
    a lecture imported during the call; the lecture and text must still be the embedded ones.

    Args:
        session: Caller's session (used only for its bind; never committed or expired).
        updates: ``(chunk, packed_bytes)`` pairs to store.
        model: Embedding model name that produced the vectors.

    Returns:
        True on commit, False on a database error (rolled back and logged).
    """
    with Session(session.get_bind()) as write_session:
        try:
            for chunk, blob in updates:
                write_session.exec(
                    update(LectureChunk)
                    .where(
                        col(LectureChunk.id) == chunk.id,
                        col(LectureChunk.lecture_id) == chunk.lecture_id,
                        col(LectureChunk.text) == chunk.text,
                    )
                    .values(embedding=blob, embedding_model=model)
                )
            write_session.commit()
        except SQLAlchemyError as exc:
            write_session.rollback()
            logger.warning(SKIPPED, exc)
            return False
    return True


def embed_missing_chunks(
    session: Session,
    ai: RetrievalAI,
    course_id: int,
    lecture_id: int | None = None,
    model: str | None = None,
) -> None:
    """Embed every chunk in scope that has no embedding, or one from another model.

    A batch with an unusable reply is skipped; an outage, a refusal or a failed write ends the
    run. The chunks left over are tried again next time.

    Args:
        session: Open session used to read chunk ids and texts; left untouched and un-committed.
        ai: Open AI client.
        course_id: Course to fill in.
        lecture_id: Optional single lecture.
        model: The active embedding model, when known; chunks embedded by another are redone.
    """
    stale = col(LectureChunk.embedding).is_(None)
    if model is not None:
        stale = or_(stale, col(LectureChunk.embedding_model).is_distinct_from(model))
    stmt = select(col(LectureChunk.id), col(LectureChunk.lecture_id), col(LectureChunk.text)).where(
        LectureChunk.course_id == course_id, stale
    )
    if lecture_id is not None:
        stmt = stmt.where(LectureChunk.lecture_id == lecture_id)
    # Snapshot plain tuples before any network I/O so ORM rows can never expire across batches.
    rows = [
        _PendingChunk(chunk_id, chunk_lecture_id, text)
        for chunk_id, chunk_lecture_id, text in session.exec(stmt.order_by(col(LectureChunk.id)))
        if chunk_id is not None
    ]
    for start in range(0, len(rows), EMBED_BATCH_MAX):
        batch = rows[start : start + EMBED_BATCH_MAX]
        try:
            reply = ai.embed_texts([chunk.text[:EMBED_TEXT_MAX] for chunk in batch])
            if not reply.enabled:
                return
            updates = [
                (chunk, pack_vector(vector))
                for chunk, vector in zip(batch, reply.vectors, strict=True)
            ]
        except (AIServiceUnavailable, AIServiceRejected) as exc:
            logger.warning(SKIPPED, exc)
            return
        except (AIServiceBadOutput, ValueError) as exc:
            logger.warning(SKIPPED, exc)
            continue
        if not _write_batch(session, updates, reply.model):
            return


def embed_lecture(engine: Engine, make_ai: Callable[[], AIClient], lecture_id: int) -> None:
    """Embed one newly imported lecture's chunks; meant to run after the upload response.

    Args:
        engine: Database engine.
        make_ai: Opens an AI client.
        lecture_id: The lecture to embed.
    """
    with Session(engine) as session:
        course_id = session.exec(
            select(LectureChunk.course_id).where(LectureChunk.lecture_id == lecture_id)
        ).first()
        if course_id is None:
            return
        ai = make_ai()
        try:
            embed_missing_chunks(session, ai, course_id, lecture_id)
        finally:
            ai.close()
