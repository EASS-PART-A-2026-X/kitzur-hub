"""Filling in chunk embeddings through the AI service, best effort.

Developer note: embeddings are an upgrade, never a requirement. Every caller (lecture upload,
search) must keep working when the AI service is offline (``enabled=False``), down or broken, so
these helpers log and return instead of raising.
"""

import logging
from collections.abc import Callable

from kitzur_contracts.limits import EMBED_BATCH_MAX, EMBED_TEXT_MAX
from sqlalchemy import Engine, or_
from sqlmodel import Session, col, select

from app.ai_client import AIClient, AIServiceBadOutput, AIServiceUnavailable
from app.models.search_chunk import LectureChunk
from app.search.chunk import pack_vector

logger = logging.getLogger(__name__)

# Chunks per embedding call; the contract's batch limit keeps each call quick.
EMBED_BATCH_SIZE = EMBED_BATCH_MAX
SKIPPED = "chunk embedding skipped: %s"


def embed_missing_chunks(
    session: Session,
    ai: AIClient,
    course_id: int,
    lecture_id: int | None = None,
    model: str | None = None,
) -> str | None:
    """Embed every chunk in scope that has no embedding, or one from another model, and commit.

    Args:
        session: Open session; committed after each stored batch.
        ai: Open AI client.
        course_id: Course to fill in.
        lecture_id: Optional single lecture.
        model: The active embedding model, when known; chunks embedded by another are redone.

    Returns:
        The embedding model, or None when embeddings are off or the AI service failed.
    """
    stale = col(LectureChunk.embedding).is_(None)
    if model is not None:
        stale = or_(stale, col(LectureChunk.embedding_model) != model)
    stmt = select(LectureChunk).where(LectureChunk.course_id == course_id, stale)
    if lecture_id is not None:
        stmt = stmt.where(LectureChunk.lecture_id == lecture_id)
    chunks = list(session.exec(stmt.order_by(col(LectureChunk.id))))
    for start in range(0, len(chunks), EMBED_BATCH_SIZE):
        batch = chunks[start : start + EMBED_BATCH_SIZE]
        try:
            reply = ai.embed_texts([chunk.text[:EMBED_TEXT_MAX] for chunk in batch])
        except (AIServiceUnavailable, AIServiceBadOutput) as exc:
            logger.warning(SKIPPED, exc)
            return None
        if not reply.enabled:
            return None
        for chunk, vector in zip(batch, reply.vectors, strict=True):
            chunk.embedding = pack_vector(vector)
            chunk.embedding_model = reply.model
        session.commit()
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
