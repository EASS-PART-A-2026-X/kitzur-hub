"""Transcript segments as the lecture analysis endpoints receive them, keyed by real index."""

from kitzur_contracts.lecture_stream import TranscriptSegmentInput
from kitzur_contracts.limits import SEGMENT_TEXT_MAX

from app.models.lecture import Segment
from app.search.excerpt import format_time

# Transcript characters one summary or cards call reads well; longer lectures are chunked.
AI_TEXT_BUDGET = 18_000


def segment_input(index: int, segment: Segment) -> TranscriptSegmentInput:
    """Build the AI request view of one stored segment.

    Developer note: the stored limit is wider than the AI contract's, so the text is cut to the
    contract; a quote is still verified against the full stored text.

    Args:
        index: The segment's position in its lecture.
        segment: The stored segment.

    Returns:
        The segment with its index, display timestamp, speaker and text.
    """
    return TranscriptSegmentInput(
        segment_index=index,
        timestamp=format_time(segment.start_sec),
        speaker=segment.speaker,
        text=segment.text[:SEGMENT_TEXT_MAX],
    )


def text_size(item: TranscriptSegmentInput) -> int:
    """Return how many transcript characters a segment adds to a request.

    Args:
        item: A segment as sent to the AI.

    Returns:
        Its text length.
    """
    return len(item.text)
