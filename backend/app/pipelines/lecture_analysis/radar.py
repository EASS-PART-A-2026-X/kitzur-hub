"""Deterministic exam-hint pre-filter: Hebrew cue regexes and their context windows.

Developer note: the regex only has to be cheap and generous; the AI classifier decides which
candidates are real exam hints. Students' questions count too ("will this be on the exam?"),
so each match keeps one segment of context on both sides: the lecturer's reply after a
student's question is usually where the hint itself is.
"""

import re
from dataclasses import dataclass, field

from kitzur_contracts.lecture_stream import RadarCandidateWindow
from kitzur_contracts.limits import RADAR_CANDIDATES_MAX, RADAR_WINDOW_SEGMENTS_MAX

from app.models.lecture import Segment
from app.pipelines.lecture_analysis.segments import segment_input, spread_order

# Hebrew attaches prepositions and conjunctions to the next word ("ובמבחן", "שבבחינה").
# "מ" and "כ" are left out on purpose: "מבחינת" means "in terms of", not "exam".
PREFIX = r"(?<!\w)[והבלש]{0,3}"
END = r"(?!\w)"
CUES = (
    rf"{PREFIX}(?:מבחן|מבחנים){END}",
    rf"{PREFIX}(?:בחינה|בחינות){END}",
    # A bare "בוחן" is usually the verb ("the algorithm checks"), so the quiz needs a prefix.
    rf"(?<!\w)(?:ב|ל|ה|וב|ול|שב)בוחן{END}",
    rf"{PREFIX}מועד\s+[אבג](?:['׳]|(?!\w))",
    rf"(?<!\w)ו?ב(?:שאלה|שאלות){END}",
    r"שאל(?:ת|ות)\s+(?:המשך|הוכח|חשב)",
    rf"(?<!\w)ו?(?:שואלים|נשאלים|כשנשאלים|כשמבקשים){END}",
    r"נקודה\s+שבודקים",
    r"דוגמה\s+נגדית\s+קלאסית",
    r"טעות\s+(?:נפוצה|קלאסית)",
    r"מלכוד(?:ת|ות)",
    r"(?:יכול|יכולה|עלול|עלולה)\s+להופיע",
    r"(?<!\w)ש?(?:יופיע|יופיעו|מופיע|מופיעה)\s+(?:הרבה|ב(?:שאל|מבחן|בחינ))",
    r"יהיה\s+ב(?:מבחן|בחינה|מועד)",
    r"חשוב\s+מאוד",
    rf"(?<!\w)(?:לזכור|תזכרו|זכרו){END}",
    r"שימו\s+לב",
    r"מצפה\s+לראות",
    r"(?:את\s+כל\s+|מ)הנקודות",
)
CUE = re.compile("|".join(f"(?:{cue})" for cue in CUES))


def has_exam_cue(text: str) -> bool:
    """Return True when a segment's text holds an exam-hint cue.

    Args:
        text: One segment's text.

    Returns:
        Whether any cue matches.
    """
    return CUE.search(text) is not None


@dataclass
class _Window:
    """A run of segment indices ``start..end`` (inclusive) and the cue matches inside it."""

    start: int
    end: int
    matched: list[int] = field(default_factory=list)

    def fits(self, end: int) -> bool:
        """Return True when stretching the window to ``end`` keeps it within the size limit."""
        return max(self.end, end) - self.start + 1 <= RADAR_WINDOW_SEGMENTS_MAX


def _windows(matches: list[int], last: int) -> list[_Window]:
    """Group matched indices into context windows that never overlap.

    Developer note: a match touching the current window joins it while the window stays within
    ``RADAR_WINDOW_SEGMENTS_MAX``; otherwise a new window starts right after the current one, so
    no segment is sent twice. A match already inside a full window joins it as is.

    Args:
        matches: Matched segment indices, ascending.
        last: The lecture's last segment index.

    Returns:
        The windows in time order.
    """
    windows: list[_Window] = []
    for index in matches:
        start, end = max(0, index - 1), min(last, index + 1)
        current = windows[-1] if windows else None
        if current is not None and index <= current.end:
            current.matched.append(index)
            if current.fits(end):
                current.end = max(current.end, end)
        elif current is not None and start <= current.end + 1 and current.fits(end):
            current.end = end
            current.matched.append(index)
        else:
            floor = 0 if current is None else current.end + 1
            windows.append(_Window(start=max(start, floor), end=end, matched=[index]))
    return windows


def scan_radar_candidates(segments: list[Segment]) -> list[RadarCandidateWindow]:
    """Find the transcript moments that may be exam hints, with their context.

    Args:
        segments: The lecture's transcript in order; a segment's index is its position.

    Returns:
        At most ``RADAR_CANDIDATES_MAX`` windows in time order, each at most
        ``RADAR_WINDOW_SEGMENTS_MAX`` segments long, taken from all over the lecture.
    """
    matches = [index for index, segment in enumerate(segments) if has_exam_cue(segment.text)]
    found = _windows(matches, len(segments) - 1)
    windows = sorted(spread_order(found)[:RADAR_CANDIDATES_MAX], key=lambda window: window.start)
    return [
        RadarCandidateWindow(
            matched_indices=window.matched,
            segments=[
                segment_input(index, segments[index])
                for index in range(window.start, window.end + 1)
            ],
        )
        for window in windows
    ]
