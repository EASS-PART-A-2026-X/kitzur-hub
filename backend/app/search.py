"""Lecture transcript search: SQLite FTS5 trigram index, sync helpers, and windowed retrieval.

Developer note: the trigram tokenizer matches any 3-character substring, so a Hebrew
query word finds the same word with prefixes (``ב``, ``ל``, ``ה``) or suffixes attached,
which a word tokenizer would miss.
"""

import math
import re
from dataclasses import dataclass

from sqlalchemy import Engine, text
from sqlmodel import Session, col, select

from app.models import Lecture

FTS_DDL = """
CREATE VIRTUAL TABLE IF NOT EXISTS segment_fts USING fts5(
    text,
    course_id UNINDEXED,
    lecture_id UNINDEXED,
    seg_index UNINDEXED,
    tokenize='trigram'
)
"""

STOP_WORDS = frozenset(
    {
        "מה", "מי", "איך", "למה", "מתי", "איפה", "האם", "את", "של", "על", "עם", "אל", "או",
        "גם", "כי", "אם", "זה", "זו", "זאת", "הוא", "היא", "הם", "הן", "יש", "אין", "לא", "כן",
        "כל", "רק", "עוד", "כמו", "אבל", "אז", "אני", "אתה", "אנחנו", "עד", "כך", "שם", "לו",
        "לה", "לי", "לך", "בו", "בה", "בי", "פה", "אך", "אף", "מן", "די", "the", "is", "are",
        "what", "how", "why", "and", "or", "in", "on", "of", "to", "for", "a", "an",
    }
)  # fmt: skip
# Geresh and gershayim stay inside Hebrew words (צ'אט, מנכ"ל) instead of splitting them.
WORD = re.compile(r"[א-ת]+(?:['\"׳״][א-ת]+)*|[A-Za-z0-9]+")
TRIGRAM_MIN = 3
FALLBACK_MIN = 2
# A hit whose BM25 magnitude is below this share of the best one is noise.
WEAK_TAIL_RATIO = 0.25
WINDOW_BEFORE = 400
WINDOW_AFTER = 500
# Hebrew one-letter prefixes (ב, ל, ה, מ, ו, כ, ש) that attach to a word.
HEBREW_PREFIX = "בלהמוכש"
# Occurrences of one token considered as window centers; enough for any real segment.
MAX_CENTERS = 50
ELLIPSIS = "..."


@dataclass(frozen=True)
class RetrievedSegment:
    """One transcript segment selected for a question, with a prompt-sized excerpt."""

    lecture_id: int
    lecture_title: str
    seg_index: int
    start_sec: float
    end_sec: float
    speaker: str
    excerpt: str


def format_time(seconds: float) -> str:
    """Format seconds from the start of a recording as a compact timestamp.

    Args:
        seconds: Offset in seconds.

    Returns:
        ``MM:SS``, or ``H:MM:SS`` from one hour on.
    """
    total = int(seconds)
    hours, rest = divmod(total, 3600)
    minutes, secs = divmod(rest, 60)
    return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes:02d}:{secs:02d}"


def tokenize(query: str) -> list[str]:
    """Split a question into unique lowercase search words without stop words.

    Args:
        query: Free-text question.

    Returns:
        Words in first-seen order.
    """
    words = (w.lower() for w in WORD.findall(query))
    return list(dict.fromkeys(w for w in words if w not in STOP_WORDS))


def ensure_search_index(engine: Engine) -> None:
    """Create ``segment_fts`` if missing and index every lecture that has no rows yet.

    Developer note: the backfill lets an existing ``app.db`` from before this table
    existed upgrade on startup without being deleted.

    Args:
        engine: Database engine.
    """
    with Session(engine) as session:
        session.connection().exec_driver_sql(FTS_DDL)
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
    assert lecture.id is not None
    delete_lecture_index(session, lecture.id)
    rows = [
        {"text": seg["text"], "course_id": lecture.course_id, "lecture_id": lecture.id, "i": i}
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


def _fts_hits(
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
    match = " OR ".join('"' + t.replace('"', '""') + '"' for t in terms)
    sql = (
        "SELECT lecture_id, seg_index, bm25(segment_fts) AS score FROM segment_fts "
        "WHERE segment_fts MATCH :match AND course_id = :course_id"
    )
    params: dict[str, object] = {"match": match, "course_id": course_id, "limit": limit}
    if lecture_id is not None:
        sql += " AND lecture_id = :lecture_id"
        params["lecture_id"] = lecture_id
    sql += " ORDER BY score LIMIT :limit"
    rows = session.connection().execute(text(sql), params)
    return [(int(lec), int(idx), float(score)) for lec, idx, score in rows]


def _prune_weak_tail(hits: list[tuple[int, int, float]]) -> list[tuple[int, int, float]]:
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
    return strong if len(strong) >= 2 else hits


def _token_pattern(token: str) -> re.Pattern[str]:
    """Compile a matcher for one token.

    Developer note: Latin tokens match whole words, or ``ai`` would hit "again". A short
    Hebrew token must be a whole word with at most one attached prefix letter, or ``שם``
    would hit "משמעות". Longer Hebrew tokens stay substrings, like the trigram index.

    Args:
        token: Lowercase query token.

    Returns:
        Case-insensitive compiled pattern.
    """
    escaped = re.escape(token)
    if token.isascii():
        pattern = rf"\b{escaped}\b"
    elif len(token) < TRIGRAM_MIN:
        pattern = rf"(?<![א-ת])[{HEBREW_PREFIX}]?{escaped}(?![א-ת])"
    else:
        pattern = escaped
    return re.compile(pattern, re.IGNORECASE)


def _scan_hits(
    lectures: list[Lecture], tokens: list[str], limit: int
) -> list[tuple[int, int, float]]:
    """Case-insensitive scan for tokens too short for the trigram index.

    Developer note: see ``_token_pattern`` for how each kind of token is matched.

    Args:
        lectures: Lectures in scope.
        tokens: Query words.
        limit: Maximum hits.

    Returns:
        Hits ranked by how many tokens a segment contains (score is minus that count).
    """
    patterns = [_token_pattern(t) for t in tokens if len(t) >= FALLBACK_MIN]
    hits: list[tuple[int, int, float]] = []
    for lecture in lectures:
        assert lecture.id is not None
        for i, seg in enumerate(lecture.segments):
            found = sum(p.search(seg["text"]) is not None for p in patterns)
            if found:
                hits.append((lecture.id, i, -float(found)))
    hits.sort(key=lambda h: h[2])
    return hits[:limit]


def _merge_short_hits(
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
    short_patterns = [_token_pattern(t) for t in short]
    other_patterns = [_token_pattern(t) for t in tokens if len(t) >= TRIGRAM_MIN]
    fts_scores = {(lec, idx): score for lec, idx, score in fts_hits}

    short_hits: list[tuple[int, int, float]] = []
    for lecture in lectures:
        assert lecture.id is not None
        for i, seg in enumerate(lecture.segments):
            short_count = sum(p.search(seg["text"]) is not None for p in short_patterns)
            if not short_count:
                continue
            other_count = sum(p.search(seg["text"]) is not None for p in other_patterns)
            # Negative score keeps the strongest-first convention; FTS BM25 breaks ties.
            tie = fts_scores.get((lecture.id, i), 0.0) * 1e-4
            short_hits.append((lecture.id, i, -float(short_count + other_count) + tie))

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


def _best_center(lowered: str, tokens: list[str], weights: dict[str, float]) -> int:
    """Pick the match position whose window holds the most informative query words.

    Developer note: centering on the first match of any word let filler such as "המרצה"
    near the start push the real topic out of the excerpt. Each candidate window scores
    the summed weight of the distinct words it contains; the earliest best one wins.

    Args:
        lowered: Lowercase segment text.
        tokens: Query words.
        weights: Weight per word; rarer words weigh more.

    Returns:
        The chosen center position, or 0 when no word occurs.
    """
    occurrences = {
        t: [m.start() for m in re.finditer(re.escape(t), lowered)][:MAX_CENTERS] for t in tokens
    }
    best, best_score = 0, 0.0
    for center in sorted(p for positions in occurrences.values() for p in positions):
        low, high = center - WINDOW_BEFORE, center + WINDOW_AFTER
        score = sum(
            weights.get(t, 1.0)
            for t, positions in occurrences.items()
            if any(low <= p < high for p in positions)
        )
        if score > best_score:
            best, best_score = center, score
    return best


def window(
    text_: str, tokens: list[str], threshold: int, weights: dict[str, float] | None = None
) -> str:
    """Cut a long segment down to the part with the most informative query words.

    Args:
        text_: Segment text.
        tokens: Query words.
        threshold: Texts up to this length are returned whole.
        weights: Weight per word (see ``_token_weights``); by default every word counts 1.

    Returns:
        The text, or a word-aligned slice around the match with ``...`` where trimmed.
    """
    if len(text_) <= threshold:
        return text_
    pos = _best_center(text_.lower(), tokens, weights or {})
    start = max(0, pos - WINDOW_BEFORE)
    end = min(len(text_), pos + WINDOW_AFTER)
    if start > 0:
        space = text_.find(" ", start, pos)
        start = space + 1 if space >= 0 else start
    if end < len(text_):
        space = text_.rfind(" ", pos, end)
        end = space if space > pos else end
    prefix = ELLIPSIS if start > 0 else ""
    suffix = ELLIPSIS if end < len(text_) else ""
    return prefix + text_[start:end].strip() + suffix


def _cut(excerpt: str, size: int) -> str:
    """Shorten an excerpt to at most ``size`` characters at a word boundary.

    Args:
        excerpt: Excerpt text.
        size: Maximum length including the trailing ``...``.

    Returns:
        The shortened excerpt.
    """
    body = excerpt[: size - len(ELLIPSIS)]
    space = body.rfind(" ")
    if space > 0:
        body = body[:space]
    return body.rstrip() + ELLIPSIS


def _token_weights(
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
    scope = "course_id = :course_id"
    params: dict[str, object] = {"course_id": course_id}
    if lecture_id is not None:
        scope += " AND lecture_id = :lecture_id"
        params["lecture_id"] = lecture_id
    conn = session.connection()
    total = conn.execute(text(f"SELECT count(*) FROM segment_fts WHERE {scope}"), params).scalar()
    weights: dict[str, float] = {}
    for token in tokens:
        if len(token) < TRIGRAM_MIN:
            continue
        match = '"' + token.replace('"', '""') + '"'
        df = conn.execute(
            text(f"SELECT count(*) FROM segment_fts WHERE segment_fts MATCH :m AND {scope}"),
            {**params, "m": match},
        ).scalar()
        weights[token] = math.log((int(total or 0) + 1) / (int(df or 0) + 1)) + 1.0
    return weights


def search_segments(
    session: Session,
    course_id: int,
    query: str,
    *,
    lecture_id: int | None = None,
    limit: int = 5,
    max_total_chars: int = 4500,
    window_threshold: int = 900,
) -> list[RetrievedSegment]:
    """Find the transcript segments most relevant to a question, sized for a prompt.

    Args:
        session: Open session.
        course_id: Course to search in.
        query: The student question.
        lecture_id: Optional single lecture scope.
        limit: Maximum segments returned.
        max_total_chars: Budget for the sum of excerpt lengths.
        window_threshold: Segments longer than this are windowed around the match.

    Returns:
        Up to ``limit`` segments, strongest first, within ``max_total_chars``.
    """
    tokens = tokenize(query)
    if not tokens:
        return []
    hits = _prune_weak_tail(_fts_hits(session, course_id, tokens, lecture_id, limit * 3))
    short = [t for t in tokens if FALLBACK_MIN <= len(t) < TRIGRAM_MIN and t.isascii()]
    lectures: dict[int, Lecture] = {}
    if not hits or short:
        scope = select(Lecture).where(Lecture.course_id == course_id)
        if lecture_id is not None:
            scope = scope.where(Lecture.id == lecture_id)
        lectures = {lec.id: lec for lec in session.exec(scope) if lec.id is not None}
        if not hits:
            hits = _scan_hits(list(lectures.values()), tokens, limit * 3)
        elif short:
            hits = _merge_short_hits(hits, list(lectures.values()), tokens, short, limit * 3)

    weights = _token_weights(session, course_id, tokens, lecture_id)
    found: list[RetrievedSegment] = []
    used = 0
    for lec_id, idx, _score in hits[:limit]:
        lecture = lectures.get(lec_id) or session.get(Lecture, lec_id)
        if lecture is None or idx >= len(lecture.segments):
            continue
        lectures[lec_id] = lecture
        seg = lecture.segments[idx]
        excerpt = window(seg["text"], tokens, window_threshold, weights)
        room = max_total_chars - used
        last = len(excerpt) > room
        if last:
            if found and room < 2 * len(ELLIPSIS) + 1:
                break
            excerpt = _cut(excerpt, room)
        found.append(
            RetrievedSegment(
                lecture_id=lec_id,
                lecture_title=lecture.title,
                seg_index=idx,
                start_sec=float(seg["start_sec"]),
                end_sec=float(seg["end_sec"]),
                speaker=str(seg["speaker"]),
                excerpt=excerpt,
            )
        )
        used += len(excerpt)
        if last:
            break
    return found
