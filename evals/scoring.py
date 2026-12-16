"""Pure, deterministic scorers shared by the suites, and the ask-the-lecture scorer.

Every check is redone here from the database and the request, independently of the pipeline's
own validation, so a pipeline bug that lets a bad citation through still scores zero.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from enum import StrEnum

from app.job_payloads import AskLectureResult
from app.search.excerpt import ELLIPSIS
from kitzur_contracts.ai_stream import LectureSegmentInput
from kitzur_contracts.quotes import grounded_quote

from evals.types import AskCase, Scores, Segments

# The Hebrew block of Unicode (letters, points and marks).
HEBREW_FIRST = "\u0590"
HEBREW_LAST = "\u05ff"
# Scripts that must never leak into Hebrew answers (observed in Qwen4-35B-A3B and MiMo-V2.6-Flash
# during the 2026-12-16 model benchmark, even while Hebrew share stayed well above 40%).
FOREIGN_SCRIPT_RANGES: tuple[tuple[str, str], ...] = (
    ("\u0400", "\u04ff"),  # Cyrillic
    ("\u0600", "\u06ff"),  # Arabic
    ("\u0750", "\u077f"),  # Arabic Supplement
    ("\u3040", "\u30ff"),  # Hiragana and Katakana
    ("\u3400", "\u4dbf"),  # CJK Unified Ideographs Extension A
    ("\u4e00", "\u9fff"),  # CJK Unified Ideographs
    ("\uac00", "\ud7af"),  # Hangul Syllables
    ("\ufb50", "\ufdff"),  # Arabic Presentation Forms-A
    ("\ufe70", "\ufeff"),  # Arabic Presentation Forms-B
)
# Hebrew answers in CS courses keep English terms (BFS, MST, O(n log n)); 40% Hebrew letters
# still reads as Hebrew, while an English answer with one Hebrew word does not.
HEBREW_SHARE_MIN = 0.40
PASS = 1.0
FAIL = 0.0


class AskMetric(StrEnum):
    """What the ask-the-lecture suite measures."""

    SUPPORT_ACCURACY = "support_accuracy"
    CITATION_VALIDITY = "citation_validity"
    REFUSAL_CLEANLINESS = "refusal_cleanliness"
    RETRIEVAL_HIT_RATE = "retrieval_hit_rate"
    HEBREW_RATE = "hebrew_rate"


def score(passed: bool) -> float:
    """Turn a check into a score: 1 when it passed, 0 when not."""
    return PASS if passed else FAIL


def share(passed: Iterable[bool]) -> float:
    """Return the fraction of checks that passed; 0 when there are none."""
    checks = list(passed)
    return sum(checks) / len(checks) if checks else FAIL


def has_foreign_script(text: str) -> bool:
    """Return True when ``text`` contains an Arabic, CJK or Cyrillic character.

    Leaves Hebrew, Latin (English CS terms), Greek math symbols and math operators untouched.

    Args:
        text: Displayed text to inspect.

    Returns:
        True when any character falls inside ``FOREIGN_SCRIPT_RANGES``.
    """
    return any(first <= char <= last for char in text for first, last in FOREIGN_SCRIPT_RANGES)


def is_hebrew_text(text: str) -> bool:
    """Return True when Hebrew letters make up enough of a text's letters without foreign leaks.

    Args:
        text: Displayed text, possibly mixed with English terms and formulas.

    Returns:
        True when the text has Hebrew letters, contains no Arabic/CJK/Cyrillic leak, and
        Hebrew letters are at least ``HEBREW_SHARE_MIN`` of all its letters.
    """
    if has_foreign_script(text):
        return False
    letters = [char for char in text if char.isalpha()]
    hebrew = sum(HEBREW_FIRST <= char <= HEBREW_LAST for char in letters)
    return hebrew > 0 and hebrew / len(letters) >= HEBREW_SHARE_MIN


def quote_in_segment(
    segments: Segments, lecture_id: int | None, index: int | None, quote: str | None
) -> bool:
    """Return True when a stored segment really contains the quote, word for word."""
    if lecture_id is None or index is None or not quote:
        return False
    segment = segments.get((lecture_id, index))
    return segment is not None and grounded_quote(quote, segment.text) is not None


def lectures_shown(
    excerpts: Iterable[LectureSegmentInput], segments: Segments, lecture_files: dict[int, str]
) -> frozenset[str]:
    """Name the lecture files the model was shown, by finding each excerpt's stored segment.

    Developer note: the request sent to the model carries excerpts with opaque refs only. Text
    alone is ambiguous (transcripts repeat fillers such as "okay" across lectures), so an excerpt
    matches a segment only when its start time and speaker agree too, and its text (minus the
    ``...`` that marks a cut) is inside the segment's.

    Args:
        excerpts: Excerpts sent to the model.
        segments: Every stored segment by ``(lecture_id, segment_index)``.
        lecture_files: Lecture file name by lecture id.

    Returns:
        The file names of the lectures at least one excerpt came from.
    """
    found: set[str] = set()
    for excerpt in excerpts:
        core = excerpt.text.strip().removeprefix(ELLIPSIS).removesuffix(ELLIPSIS).strip()
        found.update(
            lecture_files[lecture_id]
            for (lecture_id, _), stored in segments.items()
            if core
            and stored.time == excerpt.time
            and stored.speaker == excerpt.speaker
            and grounded_quote(core, stored.text) is not None
        )
    return frozenset(found)


@dataclass(frozen=True)
class AskEvidence:
    """What one ask case produced and what it is checked against.

    Attributes:
        result: The saved answer, or None when the job failed.
        shown_lectures: File names of the lectures the model was shown.
        segments: Every stored segment by ``(lecture_id, segment_index)``.
    """

    result: AskLectureResult | None
    shown_lectures: frozenset[str]
    segments: Segments


def _citations_valid(result: AskLectureResult, segments: Segments) -> bool:
    """True when the answer cites at least once and every quote is in its stored segment."""
    return bool(result.citations) and all(
        quote_in_segment(segments, c.lecture_id, c.seg_index, c.quote) for c in result.citations
    )


def _clean_refusal(result: AskLectureResult) -> bool:
    """True when an unsupported answer shows only a labelled general answer, with no citation."""
    return (
        not result.supported
        and result.answer is None
        and result.citations == []
        and bool((result.general_answer or "").strip())
    )


def score_ask(case: AskCase, evidence: AskEvidence) -> Scores:
    """Score one ask-the-lecture answer.

    Citation and retrieval checks apply to questions the lectures answer; the refusal check
    applies to the ones they do not.

    Args:
        case: The question and the expected outcome.
        evidence: The answer, what the model was shown, and the stored segments.

    Returns:
        A score per metric that applies to this case.
    """
    result = evidence.result
    scores: Scores = {
        AskMetric.SUPPORT_ACCURACY: score(
            result is not None and result.supported == case.expected_supported
        )
    }
    if case.expected_supported:
        scores[AskMetric.CITATION_VALIDITY] = score(
            result is not None and result.supported and _citations_valid(result, evidence.segments)
        )
        scores[AskMetric.RETRIEVAL_HIT_RATE] = score(
            bool(evidence.shown_lectures & set(case.expected_lectures))
        )
    else:
        scores[AskMetric.REFUSAL_CLEANLINESS] = score(result is not None and _clean_refusal(result))
    shown = None
    if result is not None:
        shown = result.answer if result.supported else result.general_answer
    scores[AskMetric.HEBREW_RATE] = score(shown is not None and is_hebrew_text(shown))
    return scores
