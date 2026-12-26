"""Stage 3.10a: the deterministic exam-hint pre-filter on synthetic lectures."""

from pathlib import Path

import pytest
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.limits import RADAR_CANDIDATES_MAX, RADAR_WINDOW_SEGMENTS_MAX

from app.importers import build_lecture
from app.models.lecture import Segment
from app.pipelines.lecture_analysis.radar import has_exam_cue, scan_radar_candidates
from app.pipelines.lecture_analysis.segments import AI_TEXT_BUDGET
from app.pipelines.lecture_analysis.tasks import scan_task_candidates

LECTURER, STUDENT = SpeakerRole.LECTURER, SpeakerRole.STUDENT
FILLER = "ממשיכים בחומר"
CUE = "שימו לב לזה"
# Nine such segments fill the text budget of one call.
LONG_TEXT_CHARS = 1900
LONG_SEGMENTS = 40

# The synthetic lectures the evals also use.
SYNTHETIC_DIR = Path(__file__).resolve().parents[2] / "evals" / "datasets" / "algorithms-1"
# Every exam hint planted in the synthetic Algorithms 1 lectures, by segment index, with whether a
# student said it. Lecturer hints and student exam questions must both be caught.
PLANTED = {
    "alg-lecture-01.transcript.md": {8: False, 10: False, 18: False, 19: True, 21: True, 22: False},
    "alg-lecture-02.transcript.md": {6: False, 12: False, 18: False, 22: False},
    "alg-lecture-03.transcript.md": {10: False, 19: True, 20: False},
}
DECOYS = [
    "מבחינת זמן ריצה זה עדיף",
    "האלגוריתם בוחן כל קשת בגרף",
    "מועד ההגשה של התרגיל הוא ביום ראשון",
    "שאלה טובה, נחזור אליה",
    "הבחנה בין שני המקרים",
]


def _segments(rows: list[tuple[SpeakerRole, str]]) -> list[Segment]:
    """Build segments a minute apart."""
    return [
        Segment(start_sec=60.0 * i, end_sec=60.0 * i + 50, speaker=speaker, text=text)
        for i, (speaker, text) in enumerate(rows)
    ]


def _synthetic(name: str) -> list[Segment]:
    """Import one synthetic Algorithms 1 transcript."""
    return build_lecture(1, name, (SYNTHETIC_DIR / name).read_bytes()).segments


@pytest.mark.parametrize("name", PLANTED)
def test_every_planted_hint_in_the_synthetic_lectures_is_a_candidate(name: str) -> None:
    """Lecturer hints and student exam questions are matched and keep their context."""
    segments = _synthetic(name)
    windows = scan_radar_candidates(segments)
    matched = {index for window in windows for index in window.matched_indices}
    assert set(PLANTED[name]) <= matched
    for index, by_student in PLANTED[name].items():
        assert (segments[index].speaker is STUDENT) == by_student
        [window] = [w for w in windows if index in w.matched_indices]
        assert index in [item.segment_index for item in window.segments]


def test_a_student_question_window_includes_the_lecturer_reply() -> None:
    """The window around a student's exam question carries the lecturer's answer after it."""
    rows = [(LECTURER, FILLER), (STUDENT, "זה יהיה במבחן?"), (LECTURER, "כן, תלמדו את ההוכחה")]
    [window] = scan_radar_candidates(_segments(rows))
    assert window.matched_indices == [1]
    assert [item.segment_index for item in window.segments] == [0, 1, 2]
    assert [item.speaker for item in window.segments] == [LECTURER, STUDENT, LECTURER]
    assert window.segments[2].timestamp == "02:00"


@pytest.mark.parametrize("text", DECOYS)
def test_decoys_are_not_cues(text: str) -> None:
    """Words that only look like exam terms do not match."""
    assert not has_exam_cue(text)


@pytest.mark.parametrize(
    "text",
    ["ובמבחן זו נקודה שבודקים", "בשאלה הזאת", "זה יופיע במועד ב", "טעות נפוצה", "תזכרו את זה"],
)
def test_cues_match_with_hebrew_prefixes(text: str) -> None:
    """Exam terms match with their attached prepositions and conjunctions."""
    assert has_exam_cue(text)


def test_adjacent_matches_merge_without_overlap_and_within_the_size_limit() -> None:
    """Close matches share one window up to the limit; the next window starts after it."""
    rows = [(LECTURER, FILLER)] + [(LECTURER, CUE)] * 6 + [(LECTURER, FILLER)]
    windows = scan_radar_candidates(_segments(rows))
    spans = [[item.segment_index for item in w.segments] for w in windows]
    assert spans == [[0, 1, 2, 3, 4], [5, 6, 7]]
    assert [w.matched_indices for w in windows] == [[1, 2, 3, 4], [5, 6]]
    assert all(len(span) <= RADAR_WINDOW_SEGMENTS_MAX for span in spans)


def test_far_apart_matches_get_separate_windows() -> None:
    """Matches with a gap keep separate windows clipped at the transcript's ends."""
    rows = [(LECTURER, CUE)] + [(LECTURER, FILLER)] * 4 + [(LECTURER, CUE)]
    windows = scan_radar_candidates(_segments(rows))
    assert [[item.segment_index for item in w.segments] for w in windows] == [[0, 1], [4, 5]]


def test_windows_are_capped() -> None:
    """A lecture full of cues sends at most ``RADAR_CANDIDATES_MAX`` windows, in time order."""
    rows = ([(LECTURER, CUE)] + [(LECTURER, FILLER)] * 3) * (RADAR_CANDIDATES_MAX + 5)
    windows = scan_radar_candidates(_segments(rows))
    assert len(windows) == RADAR_CANDIDATES_MAX
    starts = [window.segments[0].segment_index for window in windows]
    assert starts == sorted(starts)


def test_hints_near_the_end_survive_the_cap() -> None:
    """The windows left out of a lecture full of cues are not all its last ones."""
    dropped = 5
    rows = ([(LECTURER, CUE)] + [(LECTURER, FILLER)] * 3) * (RADAR_CANDIDATES_MAX + dropped)
    sent = {index for w in scan_radar_candidates(_segments(rows)) for index in w.matched_indices}
    cues = range(0, len(rows), 4)
    assert sent & set(cues[-dropped:])


def test_tasks_near_the_end_survive_the_text_budget() -> None:
    """A lecture full of long task mentions still sends some from its last quarter, in order."""
    segments = _segments([(LECTURER, "הפרויקט " + "א" * LONG_TEXT_CHARS)] * LONG_SEGMENTS)
    sent = scan_task_candidates(segments)
    indices = [item.segment_index for item in sent]
    assert indices == sorted(indices)
    assert indices[0] == 0 and indices[-1] >= LONG_SEGMENTS * 3 // 4
    assert sum(len(item.text) for item in sent) <= AI_TEXT_BUDGET


def test_a_lecture_without_cues_has_no_candidates() -> None:
    """No cue, no candidate."""
    assert scan_radar_candidates(_segments([(LECTURER, FILLER)] * 3)) == []
