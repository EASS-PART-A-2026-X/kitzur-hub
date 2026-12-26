"""Transcript segments as the lecture analysis endpoints receive them, keyed by real index."""

from collections.abc import Iterable, Sequence

from kitzur_contracts.lecture_stream import TranscriptSegmentInput
from kitzur_contracts.limits import LECTURE_CHUNK_SEGMENTS_MAX, SEGMENT_TEXT_MAX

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


def fill_budget(segments: list[Segment], order: Iterable[int]) -> list[TranscriptSegmentInput]:
    """Pick segments for one AI call, most wanted first, until its budget is used.

    Args:
        segments: The lecture's transcript.
        order: Segment indices, most wanted first; repeats are ignored.

    Returns:
        At most ``LECTURE_CHUNK_SEGMENTS_MAX`` segments within ``AI_TEXT_BUDGET``, in time order.
    """
    chosen: dict[int, TranscriptSegmentInput] = {}
    size = 0
    for index in dict.fromkeys(order):
        if len(chosen) >= LECTURE_CHUNK_SEGMENTS_MAX:
            break
        item = segment_input(index, segments[index])
        if size + text_size(item) <= AI_TEXT_BUDGET:
            chosen[index] = item
            size += text_size(item)
    return [chosen[index] for index in sorted(chosen)]


def spread_order[T](items: Sequence[T]) -> list[T]:
    """Order items so that any number taken from the front comes from all over the sequence.

    Developer note: sorting positions by their reversed binary digits visits the start, the
    middle, the quarters and so on, so a cap never cuts off the end of a lecture.

    Args:
        items: Items in time order.

    Returns:
        The same items, reordered.
    """
    digits = len(items).bit_length()
    order = sorted(range(len(items)), key=lambda position: f"{position:0{digits}b}"[::-1])
    return [items[position] for position in order]
