"""Search v2's AI legs: dense chunk ranking, Reciprocal Rank Fusion, and the reranker gate.

Developer note: every step here is optional. With no AI client, an offline AI service
(``enabled=False``) or an AI error, each step hands back the ranking it was given, so search
degrades to the lexical order instead of failing the question.
"""

import re
from dataclasses import dataclass

from kitzur_contracts.limits import EMBED_TEXT_MAX, RERANK_DOC_MAX, RERANK_QUERY_MAX
from sqlmodel import Session, col, select

from app.ai_client import AIClient, AIServiceBadOutput, AIServiceUnavailable
from app.models.lecture import Lecture
from app.models.search_chunk import LectureChunk
from app.search.chunk import cosine_similarity, unpack_vector
from app.search.embeddings import embed_missing_chunks
from app.search.rank import token_pattern

# A search result: (lecture_id, seg_index).
Key = tuple[int, int]

# The usual RRF constant: damps the top ranks so one list cannot dominate the fusion.
RRF_K = 60
# Chunks the dense leg contributes: three times the five excerpts a question uses.
DENSE_POOL = 15
# Candidates the reranker scores in its one batched call (well under the contract's 30).
RERANK_POOL = 12
# Below this a candidate is noise: a live probe scored off-topic excerpts 0.02 and a related but
# wrong one 0.14, against 0.97 for the answer. Dropping them lets "not in the lectures" show.
RERANK_MIN_SCORE = 0.15


@dataclass(frozen=True)
class SearchContext:
    """Inputs the hybrid search legs share: session, AI client, scope and question."""

    session: Session
    ai: AIClient
    course_id: int
    lecture_id: int | None
    query: str
    words: tuple[str, ...]


def fuse(rankings: list[list[Key]]) -> list[Key]:
    """Merge rankings with Reciprocal Rank Fusion; one ranking comes back unchanged.

    Args:
        rankings: Rankings, strongest first; earlier rankings win ties.

    Returns:
        Every key once, by summed ``1 / (RRF_K + rank)``.
    """
    scores: dict[Key, float] = {}
    for ranking in rankings:
        for rank, key in enumerate(dict.fromkeys(ranking), start=1):
            scores[key] = scores.get(key, 0.0) + 1.0 / (RRF_K + rank)
    return sorted(scores, key=lambda key: -scores[key])


def refine(ctx: SearchContext, ranked: list[Key]) -> list[Key]:
    """Add the dense leg to a lexical ranking, then let the reranker reorder and gate it.

    Args:
        ctx: Shared search inputs (session, AI client, scope, question and search words).
        ranked: The lexical ranking, strongest first.

    Returns:
        The final ranking; possibly empty when the reranker judged every candidate noise.
    """
    try:
        chunks = _dense_chunks(ctx)
    except AIServiceUnavailable:
        # The service is down: a rerank call would only wait for the same timeout again.
        return ranked
    lectures: dict[int, Lecture] = {}
    lexical_rank = {key: rank for rank, key in enumerate(ranked)}
    patterns = tuple(token_pattern(word) for word in ctx.words)
    dense = [_representative(ctx, lectures, c, lexical_rank, patterns) for c in chunks]
    return _rerank(ctx, fuse([ranked, dense]))


def _dense_chunks(ctx: SearchContext) -> list[LectureChunk]:
    """Rank the chunks in scope by cosine similarity to the question's embedding.

    Developer note: the question is embedded first as a probe; only when embeddings are live
    are missing chunk embeddings filled in, so an offline service costs one quick call.

    Raises:
        AIServiceUnavailable: The AI service is down (embeddings skipped).
    """
    try:
        probe = ctx.ai.embed_texts([ctx.query[:EMBED_TEXT_MAX]])
    except AIServiceBadOutput:
        return []
    if not probe.enabled:
        return []
    model = embed_missing_chunks(ctx.session, ctx.ai, ctx.course_id, ctx.lecture_id, probe.model)
    if model is None:
        return []
    stmt = select(LectureChunk).where(
        LectureChunk.course_id == ctx.course_id,
        LectureChunk.embedding_model == model,
        col(LectureChunk.embedding).is_not(None),
    )
    if ctx.lecture_id is not None:
        stmt = stmt.where(LectureChunk.lecture_id == ctx.lecture_id)
    vector = probe.vectors[0]
    scored = [
        (cosine_similarity(vector, unpack_vector(chunk.embedding)), chunk)
        for chunk in ctx.session.exec(stmt.execution_options(populate_existing=True))
        if chunk.embedding is not None
    ]
    scored.sort(key=lambda pair: -pair[0])
    return [chunk for _, chunk in scored[:DENSE_POOL]]


def _lecture(session: Session, lectures: dict[int, Lecture], lecture_id: int) -> Lecture | None:
    """Load a lecture once per search."""
    if lecture_id not in lectures:
        lecture = session.get(Lecture, lecture_id)
        if lecture is None:
            return None
        lectures[lecture_id] = lecture
    return lectures[lecture_id]


def _representative(
    ctx: SearchContext,
    lectures: dict[int, Lecture],
    chunk: LectureChunk,
    lexical_rank: dict[Key, int],
    patterns: tuple[re.Pattern[str], ...],
) -> Key:
    """Pick the segment that stands for a dense chunk in the results.

    Returns:
        The chunk's best lexical hit; else the segment holding the most search words; else
        its first segment (a purely semantic match).
    """
    start, end = chunk.start_seg_index, chunk.end_seg_index
    inside = [key for key in lexical_rank if key[0] == chunk.lecture_id and start <= key[1] <= end]
    if inside:
        return min(inside, key=lambda key: lexical_rank[key])
    lecture = _lecture(ctx.session, lectures, chunk.lecture_id)
    best, best_count = start, 0
    for index, seg in enumerate(lecture.segments[start : end + 1] if lecture else [], start):
        count = sum(pattern.search(seg.text) is not None for pattern in patterns)
        if count > best_count:
            best, best_count = index, count
    return chunk.lecture_id, best


def _context(session: Session, key: Key) -> str:
    """Return the chunk text around a segment, the reranker's view of a candidate."""
    lecture_id, seg_index = key
    chunk = session.exec(
        select(LectureChunk)
        .where(
            LectureChunk.lecture_id == lecture_id,
            LectureChunk.start_seg_index <= seg_index,
            LectureChunk.end_seg_index >= seg_index,
        )
        .order_by(col(LectureChunk.chunk_index))
    ).first()
    if chunk is not None:
        return chunk.text
    lecture = session.get(Lecture, lecture_id)
    if lecture is not None and seg_index < len(lecture.segments):
        return lecture.segments[seg_index].text
    return ""


def _rerank(ctx: SearchContext, ranked: list[Key]) -> list[Key]:
    """Reorder the top candidates by reranker score and drop the ones below the noise gate.

    Returns:
        The gated reranked candidates, or ``ranked`` unchanged when the reranker is off or failed.
    """
    pool = ranked[:RERANK_POOL]
    docs = [_context(ctx.session, key)[:RERANK_DOC_MAX] for key in pool]
    pairs = [(key, doc) for key, doc in zip(pool, docs, strict=True) if doc]
    if not pairs:
        return ranked
    live_keys = [key for key, _ in pairs]
    live_docs = [doc for _, doc in pairs]
    try:
        reply = ctx.ai.rerank_documents(ctx.query[:RERANK_QUERY_MAX], live_docs)
    except AIServiceUnavailable, AIServiceBadOutput:
        return ranked
    if not reply.enabled:
        return ranked
    order = sorted(range(len(live_keys)), key=lambda i: -reply.scores[i])
    return [live_keys[i] for i in order if reply.scores[i] >= RERANK_MIN_SCORE]
