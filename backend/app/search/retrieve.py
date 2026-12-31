"""The search entry point: matching segments of a course or lecture, with excerpts."""

from dataclasses import dataclass

from kitzur_contracts.enums import SpeakerRole
from sqlmodel import Session, col, select

from app.models.lecture import Lecture, Segment
from app.search.bilingual import expand
from app.search.excerpt import ELLIPSIS, cut, window
from app.search.hybrid import Key, SearchContext, fuse, refine
from app.search.job_ai import RetrievalAI
from app.search.rank import (
    FALLBACK_MIN,
    TRIGRAM_MIN,
    fts_hits,
    merge_short_hits,
    prune_weak_tail,
    scan_hits,
    token_weights,
    unmatched_words,
)
from app.search.tokenize import bare_forms, tokenize


@dataclass(frozen=True)
class RetrievedSegment:
    """One transcript segment selected for a question, with a prompt-sized excerpt."""

    lecture_id: int
    lecture_title: str
    seg_index: int
    start_sec: float
    end_sec: float
    speaker: SpeakerRole
    excerpt: str


# Five excerpts give the model enough evidence without crowding its prompt.
RESULT_LIMIT = 5
# Excerpt budget per question, sized to the lecture agent's prompt.
MAX_TOTAL_CHARS = 4500
# Segments longer than this are cut to a window around the matched words.
WINDOW_THRESHOLD = 900
# Fetch this many times RESULT_LIMIT candidates, so pruning and merging still have choice.
CANDIDATE_FACTOR = 3
# A cut excerpt needs room for an ellipsis on each side and at least one character.
MIN_CUT_ROOM = 2 * len(ELLIPSIS) + 1
# Bilingual translations center an excerpt when the original word is absent, while staying
# below exact matches of the student's own words.
BILINGUAL_WINDOW_WEIGHT = 0.5

Hit = tuple[int, int, float]


def search_segments(
    session: Session,
    course_id: int,
    query: str,
    *,
    lecture_id: int | None = None,
    ai_client: RetrievalAI | None = None,
) -> list[RetrievedSegment]:
    """Find the transcript segments most relevant to a question, sized for a prompt.

    Developer note: the trigram index finds "הנגזרת" from "נגזרת" but not the other way round.
    A question word found nowhere is searched without its prefix letter like any other word. For
    a word that was found, the bare form only fills places left empty, after every exact match:
    stripping a letter that is not a prefix ("שלום") would otherwise add noise to good results.

    Args:
        session: Open session.
        course_id: Course to search in.
        query: The student question.
        lecture_id: Optional single lecture scope.
        ai_client: Optional AI client for dense chunk retrieval and candidate reranking; a job
            wraps its client in ``LeaseKeepingAI``.

    Returns:
        Up to ``RESULT_LIMIT`` segments, strongest first, then the lecturer's reply to each
        student segment among them, all within ``MAX_TOTAL_CHARS``.
    """
    tokens = tokenize(query)
    if not tokens:
        return []
    bare = bare_forms(tokens)
    tokens += bare_forms(unmatched_words(session, course_id, tokens, lecture_id))
    extras = expand(query, tokens)
    hits = _candidates(session, course_id, tokens, lecture_id)
    ranked: list[Key] = [(lec, idx) for lec, idx, _ in hits]
    if bare and len(ranked) < RESULT_LIMIT:
        bare_hits = _candidates(session, course_id, bare, lecture_id)
        ranked = list(dict.fromkeys([*ranked, *((lec, idx) for lec, idx, _ in bare_hits)]))
        tokens = list(dict.fromkeys([*tokens, *bare]))
    if extras:
        extra_hits = _candidates(session, course_id, extras, lecture_id)
        ranked = fuse([ranked, [(lec, idx) for lec, idx, _ in extra_hits]])
    all_tokens = [*tokens, *extras]
    if ai_client is not None:
        ctx = SearchContext(session, ai_client, course_id, lecture_id, query, tuple(all_tokens))
        ranked = refine(ctx, ranked)
    if not ranked:
        return []
    weights = token_weights(session, course_id, tokens, lecture_id)
    if extras:
        extra_weights = token_weights(session, course_id, extras, lecture_id)
        for word in extras:
            weights.setdefault(word, extra_weights.get(word, 1.0) * BILINGUAL_WINDOW_WEIGHT)
    return _excerpts(session, ranked[:RESULT_LIMIT], all_tokens, weights)


def _candidates(
    session: Session, course_id: int, tokens: list[str], lecture_id: int | None
) -> list[Hit]:
    """Rank candidate segments: FTS first, a substring scan for short or unmatched words.

    Args:
        session: Open session.
        course_id: Course to search in.
        tokens: Query words.
        lecture_id: Optional single lecture scope.

    Returns:
        Ranked hits.
    """
    pool = RESULT_LIMIT * CANDIDATE_FACTOR
    hits = prune_weak_tail(fts_hits(session, course_id, tokens, lecture_id, pool))
    short = [t for t in tokens if FALLBACK_MIN <= len(t) < TRIGRAM_MIN and t.isascii()]
    if hits and not short:
        return hits
    stmt = select(Lecture).where(Lecture.course_id == course_id)
    if lecture_id is not None:
        stmt = stmt.where(Lecture.id == lecture_id)
    lectures = list(session.exec(stmt))
    if not hits:
        return scan_hits(lectures, tokens, pool)
    return merge_short_hits(hits, lectures, tokens, short, pool)


def _with_replies(keys: list[Key], segments: dict[int, list[Segment]]) -> list[Key]:
    """Add the lecturer's reply to each student segment, after every hit.

    Developer note: a question asked in class often matches the student's words better than the
    lecturer's answer does, and a question alone gives the model nothing to answer from. Replies
    come last because one placed among the hits pushed the best passage out of the results.

    Args:
        keys: Ranked ``(lecture_id, seg_index)`` pairs, strongest first.
        segments: The segments of each lecture that still exists.

    Returns:
        The hits in their order, then the replies not already among them.
    """
    replies: list[Key] = []
    for lec_id, idx in keys:
        pair = [seg.speaker for seg in segments.get(lec_id, [])[idx : idx + 2]]
        if pair == [SpeakerRole.STUDENT, SpeakerRole.LECTURER]:
            replies.append((lec_id, idx + 1))
    return list(dict.fromkeys([*keys, *replies]))


def _excerpts(
    session: Session,
    keys: list[Key],
    tokens: list[str],
    weights: dict[str, float],
) -> list[RetrievedSegment]:
    """Turn ranked ``(lecture_id, seg_index)`` keys into excerpts until the character budget ends.

    Developer note: the lectures are read as columns, not taken from the session's cache, so a
    lecture deleted while the AI calls ran is dropped instead of cited.

    Args:
        session: Open session.
        keys: Ranked ``(lecture_id, seg_index)`` pairs to use, strongest first.
        tokens: Query words, for windowing long segments.
        weights: Word weights, for choosing the window.

    Returns:
        The segments with excerpts, within ``MAX_TOTAL_CHARS``.
    """
    stmt = select(col(Lecture.id), col(Lecture.title), col(Lecture.segments)).where(
        col(Lecture.id).in_({lec_id for lec_id, _ in keys})
    )
    lectures = {lec_id: (title, segments) for lec_id, title, segments in session.exec(stmt)}
    found: list[RetrievedSegment] = []
    used = 0
    by_lecture = {lec_id: segments for lec_id, (_, segments) in lectures.items()}
    for lec_id, idx in _with_replies(keys, by_lecture):
        title, segments = lectures.get(lec_id, ("", []))
        if idx >= len(segments):
            continue
        seg = segments[idx]
        excerpt = window(seg.text, tokens, WINDOW_THRESHOLD, weights)
        room = MAX_TOTAL_CHARS - used
        last = len(excerpt) > room
        if last:
            if found and room < MIN_CUT_ROOM:
                break
            excerpt = cut(excerpt, room)
        found.append(
            RetrievedSegment(
                lecture_id=lec_id,
                lecture_title=title,
                seg_index=idx,
                start_sec=seg.start_sec,
                end_sec=seg.end_sec,
                speaker=seg.speaker,
                excerpt=excerpt,
            )
        )
        used += len(excerpt)
        if last:
            break
    return found
