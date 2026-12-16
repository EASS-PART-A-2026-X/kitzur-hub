"""The exam-hint radar scorer: planted hints found, decoys ignored, quotes grounded, Hebrew text.

Pure and database free: the runner turns saved radar rows into ``RadarHitRecord`` values and the
stored segments into a ``segment_index -> text`` map, so every rule here is unit tested directly.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from enum import StrEnum

from kitzur_contracts.quotes import grounded_quote

from evals.scoring import FAIL, PASS, is_hebrew_text, share
from evals.types import RadarCase, Scores

# A student's exam question and the lecturer's reply are neighbouring segments, and the radar may
# pin the hint on either one, so a hit one segment away still finds the planted hint.
SEGMENT_TOLERANCE = 1
TEXT_SEPARATOR = " "


class RadarMetric(StrEnum):
    """What the radar suite measures."""

    HINT_RECALL = "hint_recall"
    HINT_PRECISION = "hint_precision"
    QUOTE_VALIDITY = "quote_validity"
    HEBREW_RATE = "hebrew_rate"


@dataclass(frozen=True)
class RadarHitRecord:
    """One saved radar hit, as the scorer reads it.

    Attributes:
        segment_index: The segment the hit points at.
        quote: The words the hit quotes from that segment.
        topic: The topic the hint is about.
        reason: Why the radar thinks it is an exam hint.
    """

    segment_index: int
    quote: str
    topic: str
    reason: str


def near(index: int, targets: Iterable[int]) -> bool:
    """Return True when ``index`` is within ``SEGMENT_TOLERANCE`` of any target segment."""
    return any(abs(index - target) <= SEGMENT_TOLERANCE for target in targets)


def _precision(expected: list[int], found: list[int]) -> float:
    """Share of hits that land on a planted hint.

    Developer note: with nothing planted and nothing found the radar was right to stay quiet, so
    that scores 1; finding nothing when hints were planted scores 0 instead of "no hits, no
    error", so a silent radar cannot pass on precision.
    """
    if not found:
        return FAIL if expected else PASS
    return share(near(index, expected) for index in found)


def score_radar_case(
    case: RadarCase, hits: list[RadarHitRecord], segments: dict[int, str]
) -> Scores:
    """Score one lecture's radar hits against its planted hints.

    Recall applies when the case plants hints; quote validity and Hebrew apply when the radar
    returned hits.

    Args:
        case: The planted hint segments (and decoys) of the lecture.
        hits: The radar hits saved for the lecture.
        segments: The lecture's stored segment text by segment index.

    Returns:
        A score per metric that applies to this case.
    """
    found = [hit.segment_index for hit in hits]
    expected = case.expected_hit_segments
    scores: Scores = {RadarMetric.HINT_PRECISION: _precision(expected, found)}
    if expected:
        scores[RadarMetric.HINT_RECALL] = share(near(index, found) for index in expected)
    if hits:
        scores[RadarMetric.QUOTE_VALIDITY] = share(
            hit.segment_index in segments
            and grounded_quote(hit.quote, segments[hit.segment_index]) is not None
            for hit in hits
        )
        # Topic and reason are shown together, so a short English topic (KMP, BFS) next to a
        # Hebrew reason still reads as Hebrew; a foreign-script leak in either one fails the hit.
        scores[RadarMetric.HEBREW_RATE] = share(
            is_hebrew_text(TEXT_SEPARATOR.join((hit.topic, hit.reason))) for hit in hits
        )
    return scores
