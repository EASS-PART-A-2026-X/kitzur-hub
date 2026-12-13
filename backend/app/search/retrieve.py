"""The search entry point: matching segments of a course or lecture, with excerpts."""

from dataclasses import dataclass

from kitzur_contracts.enums import SpeakerRole
from sqlmodel import Session, select

from app.models.lecture import Lecture
from app.search.excerpt import ELLIPSIS, _cut, window
from app.search.rank import (
    FALLBACK_MIN,
    TRIGRAM_MIN,
    _fts_hits,
    _merge_short_hits,
    _prune_weak_tail,
    _scan_hits,
    _token_weights,
)
from app.search.tokenize import tokenize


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
        excerpt = window(seg.text, tokens, window_threshold, weights)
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
