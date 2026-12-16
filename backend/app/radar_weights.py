"""Course radar rollups: topic weights for mock exam generation and hits matching a topic."""

from collections.abc import Iterable
from dataclasses import dataclass

from kitzur_contracts.lecture_analysis import RadarTopicHint
from kitzur_contracts.limits import RADAR_TOPIC_HINTS_MAX, RADAR_TOPIC_QUOTES_MAX
from sqlmodel import Session, col, select

from app.models.lecture import Lecture
from app.models.lecture_analysis import RadarHit
from app.search.tokenize import HEBREW_PREFIX, tokenize

# A Hebrew word this long or longer may carry a one-letter prefix ("בתרמיל" -> "תרמיל").
PREFIXED_WORD_MIN = 4


@dataclass(frozen=True)
class RadarMoment:
    """A radar hit with the text of its segment, read before any network call.

    Attributes:
        lecture_id: The hit's lecture.
        lecture_title: That lecture's title.
        segment_index: The flagged segment.
        start_sec: When the segment starts.
        text: The segment's full text.
    """

    lecture_id: int
    lecture_title: str
    segment_index: int
    start_sec: float
    text: str


def _topic_key(topic: str) -> str:
    """Return the grouping key of a topic: lowercase with whitespace collapsed."""
    return " ".join(topic.lower().split())


def _stems(text: str) -> set[str]:
    """Return a text's search words, each also without a leading Hebrew prefix letter."""
    words = set(tokenize(text))
    return words | {
        word[1:] for word in words if len(word) >= PREFIXED_WORD_MIN and word[0] in HEBREW_PREFIX
    }


def course_radar_weights(session: Session, course_id: int) -> list[RadarTopicHint]:
    """Aggregate a course's radar hits into topic weights.

    Args:
        session: Open session.
        course_id: The course.

    Returns:
        At most ``RADAR_TOPIC_HINTS_MAX`` topics, most hits first then by topic, each weighted by
        its share of the busiest topic's hits (so weights are in ``(0, 1]``) with a few quotes.
        Empty when the course has no radar hits.
    """
    rows = session.exec(
        select(RadarHit.topic, RadarHit.quote)
        .where(RadarHit.course_id == course_id)
        .order_by(col(RadarHit.lecture_id), col(RadarHit.segment_index), col(RadarHit.id))
    ).all()
    topics: dict[str, tuple[str, list[str]]] = {}
    for topic, quote in rows:
        _, quotes = topics.setdefault(_topic_key(topic), (topic, []))
        quotes.append(quote)
    if not topics:
        return []
    busiest = max(len(quotes) for _, quotes in topics.values())
    hints = [
        RadarTopicHint(
            topic=topic,
            hit_count=len(quotes),
            weight=len(quotes) / busiest,
            quotes=list(dict.fromkeys(quotes))[:RADAR_TOPIC_QUOTES_MAX],
        )
        for topic, quotes in topics.values()
    ]
    hints.sort(key=lambda hint: (-hint.hit_count, hint.topic))
    return hints[:RADAR_TOPIC_HINTS_MAX]


def radar_moments(session: Session, course_id: int, terms: Iterable[str]) -> list[RadarMoment]:
    """Return the course's radar hits whose topic shares a word with any of ``terms``.

    Args:
        session: Open session.
        course_id: The course.
        terms: Texts describing what is asked, such as a template question's topic and patterns.

    Returns:
        One moment per flagged segment, in lecture and segment order.
    """
    wanted = set().union(*(_stems(term) for term in terms))
    if not wanted:
        return []
    rows = session.exec(
        select(RadarHit, Lecture)
        .join(Lecture, col(Lecture.id) == RadarHit.lecture_id)
        .where(RadarHit.course_id == course_id)
        .order_by(col(RadarHit.lecture_id), col(RadarHit.segment_index), col(RadarHit.id))
    ).all()
    moments: dict[tuple[int, int], RadarMoment] = {}
    for hit, lecture in rows:
        key = (hit.lecture_id, hit.segment_index)
        if key in moments or hit.segment_index >= len(lecture.segments):
            continue
        if _stems(hit.topic) & wanted:
            segment = lecture.segments[hit.segment_index]
            moments[key] = RadarMoment(
                lecture_id=hit.lecture_id,
                lecture_title=lecture.title,
                segment_index=hit.segment_index,
                start_sec=segment.start_sec,
                text=segment.text,
            )
    return list(moments.values())
