"""The radar scorer on passing and failing hits, and the committed radar dataset."""

from pathlib import PurePath

import pytest
from app.importers import import_transcript

from evals import ROOT
from evals.datasets import load_courses, load_radar_cases
from evals.scoring_radar import RadarHitRecord, RadarMetric, matched_hints, near, score_radar_case
from evals.types import CourseSpec, RadarCase

QUOTE = "ובמבחן זו נקודה שבודקים"
SEGMENTS = {
    3: "האם דוגמה נגדית אחת מספיקה במבחן?",
    4: f"בלי מקרי בסיס נכונים כל הטבלה מתמוטטת, {QUOTE}.",
    9: "המבחן האמיתי של אלגוריתם הוא זמן הריצה שלו.",
    12: "כשנשאלים על אורך ממוצע, תכתבו את החישוב המלא.",
}
CASE = RadarCase(id="radar", lecture="l.md", expected_hit_segments=[4, 12], decoy_segments=[9])
TOPIC = "מקרי בסיס"
REASON = "המרצה אמר במפורש שזה נבדק במבחן"


def _hit(
    index: int, quote: str = QUOTE, topic: str = TOPIC, reason: str = REASON
) -> RadarHitRecord:
    """Build a hit on one segment; the quote defaults to the words of segment 4."""
    return RadarHitRecord(index, quote, topic, reason)


def _calc_hit() -> RadarHitRecord:
    """A grounded hit on segment 12, the second planted hint."""
    return _hit(12, "תכתבו את החישוב המלא", "אורך קוד ממוצע")


def test_exact_hits_score_full_marks() -> None:
    """Every planted hint found on its own segment, grounded and in Hebrew."""
    scores = score_radar_case(CASE, [_hit(4), _calc_hit()], SEGMENTS)
    assert scores == {
        RadarMetric.HINT_PRECISION: 1.0,
        RadarMetric.HINT_RECALL: 1.0,
        RadarMetric.QUOTE_VALIDITY: 1.0,
        RadarMetric.HEBREW_RATE: 1.0,
    }


def test_neighbouring_segment_counts_for_student_qa() -> None:
    """A hit on the student's question just before the lecturer's reply finds the hint."""
    scores = score_radar_case(CASE, [_hit(3, "האם דוגמה נגדית אחת מספיקה"), _calc_hit()], SEGMENTS)
    assert scores[RadarMetric.HINT_RECALL] == 1.0
    assert scores[RadarMetric.HINT_PRECISION] == 1.0


def test_two_segments_away_is_not_a_match() -> None:
    """The tolerance is one segment, not more."""
    assert near(5, [4]) and near(3, [4]) and not near(6, [4]) and not near(2, [4])


@pytest.mark.parametrize(
    ("expected", "found", "pairs"),
    [
        ([6, 12, 14, 18, 20, 22], [6, 13, 19, 22], 4),
        ([12, 14], [13], 1),
        ([6], [5, 6, 7], 1),
        ([6, 8], [7, 9], 2),
        ([6, 8], [7, 5], 2),
    ],
    ids=["reported-case", "one-hit-two-hints", "three-hits-one-hint", "shifted", "unsorted"],
)
def test_each_hit_finds_one_hint(expected: list[int], found: list[int], pairs: int) -> None:
    """Hits and hints pair one to one, and the pairing is the largest possible."""
    assert matched_hints(expected, found) == pairs


def test_hits_around_one_hint_are_not_all_precise() -> None:
    """Two hits near one planted hint count once; the second is a false positive."""
    scores = score_radar_case(CASE, [_hit(3), _hit(4), _calc_hit()], SEGMENTS)
    assert scores[RadarMetric.HINT_RECALL] == 1.0
    assert scores[RadarMetric.HINT_PRECISION] == pytest.approx(2 / 3)


def test_decoy_hit_lowers_precision_only() -> None:
    """Flagging the idiom "the real test of an algorithm" is a false positive."""
    hits = [_hit(4), _calc_hit(), _hit(9, "המבחן האמיתי של אלגוריתם")]
    scores = score_radar_case(CASE, hits, SEGMENTS)
    assert scores[RadarMetric.HINT_RECALL] == 1.0
    assert scores[RadarMetric.HINT_PRECISION] == pytest.approx(2 / 3)
    assert scores[RadarMetric.QUOTE_VALIDITY] == 1.0


def test_missing_hint_lowers_recall_only() -> None:
    """Finding one of two planted hints halves recall; the hit found is still precise."""
    scores = score_radar_case(CASE, [_hit(4)], SEGMENTS)
    assert scores[RadarMetric.HINT_RECALL] == 0.5
    assert scores[RadarMetric.HINT_PRECISION] == 1.0


def test_silent_radar_fails_recall_and_precision() -> None:
    """No hits on a lecture with planted hints scores zero; quote and Hebrew do not apply."""
    assert score_radar_case(CASE, [], SEGMENTS) == {
        RadarMetric.HINT_PRECISION: 0.0,
        RadarMetric.HINT_RECALL: 0.0,
    }


def test_nothing_planted() -> None:
    """With no planted hint, silence is right and any hit is a false positive."""
    quiet = CASE.model_copy(update={"expected_hit_segments": []})
    assert score_radar_case(quiet, [], SEGMENTS) == {RadarMetric.HINT_PRECISION: 1.0}
    scores = score_radar_case(quiet, [_hit(4)], SEGMENTS)
    assert scores[RadarMetric.HINT_PRECISION] == 0.0
    assert RadarMetric.HINT_RECALL not in scores


@pytest.mark.parametrize(
    "hit",
    [
        _hit(4, "במבחן תמיד בודקים מקרי בסיס"),
        _hit(12),
        _hit(40),
    ],
    ids=["paraphrase", "quote-from-another-segment", "unknown-segment"],
)
def test_ungrounded_quote_fails_quote_validity(hit: RadarHitRecord) -> None:
    """A quote counts only when its own stored segment holds it word for word."""
    scores = score_radar_case(CASE, [_hit(4), hit], SEGMENTS)
    assert scores[RadarMetric.QUOTE_VALIDITY] == 0.5


@pytest.mark.parametrize(
    ("topic", "reason"),
    [
        (TOPIC, "The lecturer said it will be tested"),
        (TOPIC, "המרצה אמר 这 שזה יהיה במבחן"),
        ("مقرי בסיס", REASON),
    ],
    ids=["english-reason", "cjk-leak", "arabic-leak-in-topic"],
)
def test_foreign_text_fails_hebrew_rate(topic: str, reason: str) -> None:
    """English prose or an Arabic, CJK or Cyrillic leak in topic or reason fails the hit."""
    scores = score_radar_case(CASE, [_hit(4), _hit(4, topic=topic, reason=reason)], SEGMENTS)
    assert scores[RadarMetric.HEBREW_RATE] == 0.5


def test_english_term_topic_with_hebrew_reason_is_hebrew() -> None:
    """A topic that is a bare English term (KMP) still reads as Hebrew next to its reason."""
    scores = score_radar_case(CASE, [_hit(4, topic="KMP")], SEGMENTS)
    assert scores[RadarMetric.HEBREW_RATE] == 1.0


def _transcript(course: CourseSpec, case: RadarCase) -> str:
    """Resolve a case's lecture to its repository-relative transcript path."""
    for path in course.lectures:
        if PurePath(path).name == case.lecture:
            return path
    return case.lecture


def _radar_cases() -> list[tuple[CourseSpec, RadarCase]]:
    """Every committed radar case with its course."""
    return [(course, case) for course in load_courses() for case in load_radar_cases(course)]


DATASET = [pytest.param(course, case, id=case.id) for course, case in _radar_cases()]


def test_dataset_has_cases_with_decoys() -> None:
    """The committed dataset tests recall on every seed lecture and precision on decoys."""
    cases = [case for _, case in _radar_cases()]
    assert len(cases) >= 4
    assert len({case.id for case in cases}) == len(cases)
    assert sum(len(case.decoy_segments) for case in cases) >= 6


@pytest.mark.parametrize(("course", "case"), DATASET)
def test_dataset_segments_exist_and_decoys_stay_clear(course: CourseSpec, case: RadarCase) -> None:
    """Every planted and decoy index is a real segment, and no decoy sits next to a hint."""
    path = ROOT / _transcript(course, case)
    _, transcript = import_transcript(path.name, path.read_bytes())
    segments = transcript.segments
    indices = case.expected_hit_segments + case.decoy_segments
    assert case.expected_hit_segments
    assert all(index < len(segments) for index in indices)
    assert not any(near(decoy, case.expected_hit_segments) for decoy in case.decoy_segments)
