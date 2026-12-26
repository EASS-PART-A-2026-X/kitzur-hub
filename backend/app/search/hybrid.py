"""Search v2's AI legs: dense chunk ranking, Reciprocal Rank Fusion, and the reranker gate.

Developer note: every step here is optional. With no AI client, an offline AI service
(``enabled=False``) or an AI error, each step hands back the ranking it was given, so search
degrades to the lexical order instead of failing the question. Rows are read as plain values,
never ORM objects, so nothing stale is held across the network calls.
"""

import re
from dataclasses import dataclass

from kitzur_contracts.limits import EMBED_TEXT_MAX, RERANK_DOC_MAX, RERANK_QUERY_MAX
from sqlmodel import Session, col, select

from app.ai_client import AIServiceBadOutput, AIServiceUnavailable
from app.models.lecture import Lecture, Segment
from app.models.search_chunk import LectureChunk
from app.search.chunk import cosine_similarity, unpack_vector
from app.search.embeddings import embed_missing_chunks
from app.search.job_ai import RetrievalAI
from app.search.rank import token_pattern
from app.text_normalize import normalize_marks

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
    ai: RetrievalAI
    course_id: int
    lecture_id: int | None
    query: str
    words: tuple[str, ...]


@dataclass(frozen=True)
class DenseChunk:
    """A chunk found by meaning: its segment range in the lecture and the text that matched."""

    lecture_id: int
    start_seg_index: int
    end_seg_index: int
    text: str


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
    segments = _segments(ctx.session, {chunk.lecture_id for chunk in chunks})
    lexical_rank = {key: rank for rank, key in enumerate(ranked)}
    patterns = tuple(token_pattern(word) for word in ctx.words)
    matched: dict[Key, str] = {}
    for chunk in chunks:
        key = _representative(chunk, segments.get(chunk.lecture_id, []), lexical_rank, patterns)
        # Strongest chunk first: it keeps a segment that two chunks share.
        matched.setdefault(key, chunk.text)
    return _rerank(ctx, fuse([ranked, list(matched)]), matched)


def _dense_chunks(ctx: SearchContext) -> list[DenseChunk]:
    """Rank the chunks in scope by cosine similarity to the question's embedding.

    Developer note: the question is embedded first as a probe; only when embeddings are live
    are missing chunk embeddings filled in, so an offline service costs one quick call.
    Chunks that could not be embedded are left out and the others still ranked.

    Raises:
        AIServiceUnavailable: The AI service is down (embeddings skipped).
    """
    try:
        probe = ctx.ai.embed_texts([ctx.query[:EMBED_TEXT_MAX]])
    except AIServiceBadOutput:
        return []
    if not probe.enabled:
        return []
    embed_missing_chunks(ctx.session, ctx.ai, ctx.course_id, ctx.lecture_id, probe.model)
    stmt = select(
        col(LectureChunk.embedding),
        col(LectureChunk.lecture_id),
        col(LectureChunk.start_seg_index),
        col(LectureChunk.end_seg_index),
        col(LectureChunk.text),
    ).where(LectureChunk.course_id == ctx.course_id, LectureChunk.embedding_model == probe.model)
    if ctx.lecture_id is not None:
        stmt = stmt.where(LectureChunk.lecture_id == ctx.lecture_id)
    vector = probe.vectors[0]
    scored = [
        (cosine_similarity(vector, unpack_vector(embedding)), DenseChunk(*place))
        for embedding, *place in ctx.session.exec(stmt)
        if embedding is not None
    ]
    scored.sort(key=lambda pair: -pair[0])
    return [chunk for _, chunk in scored[:DENSE_POOL]]


def _segments(session: Session, lecture_ids: set[int]) -> dict[int, list[Segment]]:
    """Read the segments of lectures by lecture id."""
    stmt = select(col(Lecture.id), col(Lecture.segments)).where(col(Lecture.id).in_(lecture_ids))
    return dict(session.exec(stmt).all())


def _representative(
    chunk: DenseChunk,
    segments: list[Segment],
    lexical_rank: dict[Key, int],
    patterns: tuple[re.Pattern[str], ...],
) -> Key:
    """Pick the segment that stands for a dense chunk in the results.

    Developer note: for a purely semantic match no word tells which segment it was, so the
    longest one, which weighs most in the chunk's embedding, stands for it. After a lecture's
    first chunk, the first segment is the overlap with the previous chunk, so it is a last resort.

    Args:
        chunk: The chunk that matched.
        segments: Every segment of its lecture.
        lexical_rank: Position of each lexical hit.
        patterns: One matcher per search word.

    Returns:
        The chunk's best lexical hit; else the segment holding the most search words; else
        its longest segment.
    """
    start, end = chunk.start_seg_index, chunk.end_seg_index
    inside = [key for key in lexical_rank if key[0] == chunk.lecture_id and start <= key[1] <= end]
    if inside:
        return min(inside, key=lambda key: lexical_rank[key])
    texts = {i: seg.text for i, seg in enumerate(segments[start : end + 1], start)}
    counts = {
        i: sum(pattern.search(normalize_marks(text)) is not None for pattern in patterns)
        for i, text in texts.items()
    }
    if any(counts.values()):
        return chunk.lecture_id, max(counts, key=lambda i: counts[i])
    own = [i for i in texts if i > start or i == 0]
    return chunk.lecture_id, max(own, key=lambda i: len(texts[i]), default=start)


def _context(session: Session, key: Key) -> str:
    """Return the chunk text around a segment, the reranker's view of a lexical candidate."""
    lecture_id, seg_index = key
    text = session.exec(
        select(col(LectureChunk.text))
        .where(
            LectureChunk.lecture_id == lecture_id,
            LectureChunk.start_seg_index <= seg_index,
            LectureChunk.end_seg_index >= seg_index,
        )
        .order_by(col(LectureChunk.chunk_index))
    ).first()
    if text is not None:
        return text
    segments = _segments(session, {lecture_id}).get(lecture_id, [])
    return segments[seg_index].text if seg_index < len(segments) else ""


def _rerank(ctx: SearchContext, ranked: list[Key], matched: dict[Key, str]) -> list[Key]:
    """Reorder the top candidates by reranker score and drop the ones below the noise gate.

    Args:
        ctx: Shared search inputs.
        ranked: Candidates, strongest first.
        matched: Text of the chunk that brought in a dense candidate.

    Returns:
        The gated reranked candidates, or ``ranked`` unchanged when the reranker is off or failed.
    """
    pool = ranked[:RERANK_POOL]
    docs = [(matched.get(key) or _context(ctx.session, key))[:RERANK_DOC_MAX] for key in pool]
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
