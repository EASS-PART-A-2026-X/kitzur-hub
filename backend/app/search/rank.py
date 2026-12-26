"""Finding and ranking matching segments: FTS hits, substring scan, merging and token weights."""

import math
import re

from sqlalchemy import func, select
from sqlmodel import Session

from app.models.common import saved_id
from app.models.lecture import Lecture
from app.search.fts import OR, bm25, matches, phrase, scope, segment_fts
from app.search.tokenize import HEBREW_PREFIX
from app.text_normalize import normalize_marks

# The FTS5 trigram index only matches words of at least three characters.
TRIGRAM_MIN = 3
# Shorter words are too common to search for at all.
FALLBACK_MIN = 2


# A hit whose BM25 magnitude is below this share of the best one is noise.
WEAK_TAIL_RATIO = 0.25
# Pruning only applies when this many strong hits remain; otherwise the weak ones are all we have.
MIN_STRONG_HITS = 2
# Scales BM25 down so it only breaks ties between equal short-word counts.
BM25_TIE_WEIGHT = 1e-4


def fts_hits(
    session: Session, course_id: int, tokens: list[str], lecture_id: int | None, limit: int
) -> list[tuple[int, int, float]]:
    """Rank segments by BM25 over an ``OR`` of the trigram-sized tokens.

    Args:
        session: Open session.
        course_id: Course to search in.
        tokens: Query words.
        lecture_id: Optional single lecture scope.
        limit: Maximum candidates.

    Returns:
        ``(lecture_id, seg_index, score)`` rows, strongest first (most negative score).
    """
    terms = [t for t in tokens if len(t) >= TRIGRAM_MIN]
    if not terms:
        return []
    score = bm25().label("score")
    stmt = (
        select(segment_fts.c.lecture_id, segment_fts.c.seg_index, score)
        .where(matches(OR.join(phrase(t) for t in terms)), *scope(course_id, lecture_id))
        .order_by(score)
        .limit(limit)
    )
    rows = session.connection().execute(stmt)
    return [(int(lec), int(idx), float(score)) for lec, idx, score in rows]


def prune_weak_tail(hits: list[tuple[int, int, float]]) -> list[tuple[int, int, float]]:
    """Drop hits far weaker than the best one, when at least two strong hits remain.

    Args:
        hits: Ranked hits, strongest first.

    Returns:
        The hits worth sending to the model.
    """
    if not hits:
        return hits
    floor = abs(hits[0][2]) * WEAK_TAIL_RATIO
    strong = [h for h in hits if abs(h[2]) >= floor]
    return strong if len(strong) >= MIN_STRONG_HITS else hits


def token_pattern(token: str) -> re.Pattern[str]:
    """Compile a matcher for one token.

    Developer note: Latin tokens match whole words, or ``ai`` would hit "again". A short
    Hebrew token must be a whole word with at most one attached prefix letter, or ``שם``
    would hit "משמעות". Longer Hebrew tokens stay substrings, like the trigram index. A token
    ending in a symbol (``c++``) has no word boundary to match after it.

    Args:
        token: Lowercase query token.

    Returns:
        Case-insensitive compiled pattern.
    """
    escaped = re.escape(token)
    if token.isascii():
        pattern = rf"\b{escaped}\b" if token[-1].isalnum() else rf"\b{escaped}"
    elif len(token) < TRIGRAM_MIN:
        pattern = rf"(?<![א-ת])[{HEBREW_PREFIX}]?{escaped}(?![א-ת])"
    else:
        pattern = escaped
    return re.compile(pattern, re.IGNORECASE)


def scan_hits(
    lectures: list[Lecture], tokens: list[str], limit: int
) -> list[tuple[int, int, float]]:
    """Case-insensitive scan for tokens too short for the trigram index.

    Developer note: see ``token_pattern`` for how each kind of token is matched.

    Args:
        lectures: Lectures in scope.
        tokens: Query words.
        limit: Maximum hits.

    Returns:
        Hits ranked by how many tokens a segment contains (score is minus that count).
    """
    patterns = [token_pattern(t) for t in tokens if len(t) >= FALLBACK_MIN]
    hits: list[tuple[int, int, float]] = []
    for lecture in lectures:
        lecture_id = saved_id(lecture.id, "lecture")
        for i, seg in enumerate(lecture.segments):
            text = normalize_marks(seg.text)
            found = sum(p.search(text) is not None for p in patterns)
            if found:
                hits.append((lecture_id, i, -float(found)))
    hits.sort(key=lambda h: h[2])
    return hits[:limit]


def merge_short_hits(
    fts_hits: list[tuple[int, int, float]],
    lectures: list[Lecture],
    tokens: list[str],
    short: list[str],
    limit: int,
) -> list[tuple[int, int, float]]:
    """Merge 2-char Latin token matches ahead of FTS-only hits so short terms are not dropped.

    Developer note: FTS5 trigram skips tokens shorter than 3 characters, so a query like
    "מה המרצה אמר על AI?" would otherwise match only the longer Hebrew filler words. Only
    Latin short tokens (``AI``, ``PR``) jump the queue: they are almost always the topic,
    while a 2-letter Hebrew word is almost always filler, so it never outranks BM25.

    Args:
        fts_hits: Ranked hits from the trigram index.
        lectures: Lectures in scope.
        tokens: All query tokens.
        short: Latin tokens of length 2 that the trigram index could not match.
        limit: Maximum combined hits.

    Returns:
        Deduplicated hits with short-token matches prioritized by total token overlap.
    """
    short_patterns = [token_pattern(t) for t in short]
    other_patterns = [token_pattern(t) for t in tokens if len(t) >= TRIGRAM_MIN]
    fts_scores = {(lec, idx): score for lec, idx, score in fts_hits}

    short_hits: list[tuple[int, int, float]] = []
    for lecture in lectures:
        lecture_id = saved_id(lecture.id, "lecture")
        for i, seg in enumerate(lecture.segments):
            text = normalize_marks(seg.text)
            short_count = sum(p.search(text) is not None for p in short_patterns)
            if not short_count:
                continue
            other_count = sum(p.search(text) is not None for p in other_patterns)
            # Negative score keeps the strongest-first convention; FTS BM25 breaks ties.
            tie = fts_scores.get((lecture_id, i), 0.0) * BM25_TIE_WEIGHT
            short_hits.append((lecture_id, i, -float(short_count + other_count) + tie))

    if not short_hits:
        return fts_hits
    short_hits.sort(key=lambda h: h[2])
    seen = {(lec, idx) for lec, idx, _ in short_hits[:limit]}
    combined = list(short_hits[:limit])
    for hit in fts_hits:
        if (hit[0], hit[1]) not in seen:
            combined.append(hit)
            seen.add((hit[0], hit[1]))
    return combined[:limit]


def unmatched_words(
    session: Session, course_id: int, tokens: list[str], lecture_id: int | None
) -> list[str]:
    """Return the trigram-sized words that no segment in scope holds.

    Args:
        session: Open session.
        course_id: Course to search in.
        tokens: Query words.
        lecture_id: Optional single lecture scope.

    Returns:
        The unmatched words, in the order given.
    """
    return [
        token
        for token in tokens
        if len(token) >= TRIGRAM_MIN
        and not fts_hits(session, course_id, [token], lecture_id, limit=1)
    ]


def token_weights(
    session: Session, course_id: int, tokens: list[str], lecture_id: int | None
) -> dict[str, float]:
    """Weigh each query word by how rare it is among the segments in scope (IDF).

    Args:
        session: Open session.
        course_id: Course to search in.
        tokens: Query words.
        lecture_id: Optional single lecture scope.

    Returns:
        ``log((N + 1) / (df + 1)) + 1`` per trigram-sized word; shorter words weigh 1.
    """
    where = scope(course_id, lecture_id)
    count = select(func.count()).select_from(segment_fts)
    conn = session.connection()
    total = conn.execute(count.where(*where)).scalar()
    weights: dict[str, float] = {}
    for token in tokens:
        if len(token) < TRIGRAM_MIN:
            continue
        df = conn.execute(count.where(matches(phrase(token)), *where)).scalar()
        weights[token] = math.log((int(total or 0) + 1) / (int(df or 0) + 1)) + 1.0
    return weights
