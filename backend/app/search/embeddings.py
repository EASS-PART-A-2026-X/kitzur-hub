"""Filling in chunk embeddings through the AI service, best effort.

Developer note: embeddings are an upgrade, never a requirement. Every caller (lecture upload,
search) must keep working when the AI service is offline (``enabled=False``), down or broken, so
these helpers log and return instead of raising. Writes happen in a dedicated short-lived session
via Core UPDATE so a caller's read session is never committed or expired and a concurrently deleted
lecture row becomes a safe zero-row update instead of ``StaleDataError``.
"""

import logging
from collections.abc import Callable

from kitzur_contracts.limits import EMBED_BATCH_MAX, EMBED_TEXT_MAX
from sqlalchemy import Engine, or_, update
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Session, col, select

from app.ai_client import AIClient, AIServiceBadOutput, AIServiceUnavailable
from app.models.search_chunk import LectureChunk
from app.search.chunk import pack_vector

logger = logging.getLogger(__name__)

SKIPPED = "chunk embedding skipped: %s"


def _write_batch(session: Session, updates: list[tuple[int, bytes]], model: str) -> bool:
    """Persist one batch of packed embeddings in its own short-lived write session.

    Args:
        session: Caller's session (used only for its bind; never committed or expired).
        updates: ``(chunk_id, packed_bytes)`` pairs to store.
        model: Embedding model name that produced the vectors.

    Returns:
        True on commit, False on a database error (rolled back and logged).
    """
    with Session(session.get_bind()) as write_session:
        try:
            for chunk_id, blob in updates:
                write_session.exec(
                    update(LectureChunk)
                    .where(col(LectureChunk.id) == chunk_id)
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
    ai: AIClient,
    course_id: int,
    lecture_id: int | None = None,
    model: str | None = None,
) -> str | None:
    """Embed every chunk in scope that has no embedding, or one from another model.

    Args:
        session: Open session used to read chunk ids and texts; left untouched and un-committed.
        ai: Open AI client.
        course_id: Course to fill in.
        lecture_id: Optional single lecture.
        model: The active embedding model, when known; chunks embedded by another are redone.

    Returns:
        The embedding model, or None when embeddings are off or an AI or DB error occurred.
    """
    stale = col(LectureChunk.embedding).is_(None)
    if model is not None:
        stale = or_(stale, col(LectureChunk.embedding_model).is_distinct_from(model))
    stmt = select(col(LectureChunk.id), col(LectureChunk.text)).where(
        LectureChunk.course_id == course_id, stale
    )
    if lecture_id is not None:
        stmt = stmt.where(LectureChunk.lecture_id == lecture_id)
    # Snapshot plain tuples before any network I/O so ORM rows can never expire across batches.
    rows = [
        (chunk_id, text)
        for chunk_id, text in session.exec(stmt.order_by(col(LectureChunk.id)))
        if chunk_id is not None
    ]
    for start in range(0, len(rows), EMBED_BATCH_MAX):
        batch = rows[start : start + EMBED_BATCH_MAX]
        try:
            reply = ai.embed_texts([text[:EMBED_TEXT_MAX] for _, text in batch])
        except (AIServiceUnavailable, AIServiceBadOutput) as exc:
            logger.warning(SKIPPED, exc)
            return None
        if not reply.enabled:
            return None
        try:
            updates = [
                (chunk_id, pack_vector(vector))
                for (chunk_id, _), vector in zip(batch, reply.vectors, strict=True)
            ]
        except ValueError as exc:
            logger.warning(SKIPPED, exc)
            return None
        if not _write_batch(session, updates, reply.model):
            return None
        model = reply.model
    return model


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
