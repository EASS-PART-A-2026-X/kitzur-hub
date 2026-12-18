"""Write grounded practice cards from the summary sections, key segments and radar hits."""

from collections.abc import Iterable

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.lecture_analysis import RadarHitDraft
from kitzur_contracts.lecture_stream import (
    PracticeCardsRequest,
    PracticeCardsResult,
    TranscriptSegmentInput,
)
from kitzur_contracts.lecture_summary import CardSummarySection, SummarySection
from kitzur_contracts.limits import LECTURE_CHUNK_SEGMENTS_MAX

from app import messages
from app.ai_client import AIClient
from app.events import CardsWritten, FailureReason
from app.models.lecture import Segment
from app.models.question import QuestionCreate
from app.pipelines.ai_stream import relay_ai_stream
from app.pipelines.lecture_analysis.grounding import grounded_cards
from app.pipelines.lecture_analysis.segments import AI_TEXT_BUDGET, segment_input, text_size
from app.pipelines.lecture_analysis.sources import LectureSnapshot
from app.pipelines.registry import Context, JobError

# A flagged segment's neighbours hold the question or the answer that goes with it.
CONTEXT_RADIUS = 1


def card_segments(segments: list[Segment], focus: Iterable[int]) -> list[TranscriptSegmentInput]:
    """Pick the segments a card call reads: focus segments and their neighbours first.

    Developer note: a short lecture is sent whole. A long one fills the budget with the radar
    and summary segments first, then with the rest in time order, so cards stay tied to the
    moments the lecturer stressed.

    Args:
        segments: The lecture's transcript.
        focus: Indices of radar hits and summary sections.

    Returns:
        At most ``LECTURE_CHUNK_SEGMENTS_MAX`` segments within ``AI_TEXT_BUDGET``, in time order.
    """
    last = len(segments) - 1
    near = [
        neighbour
        for index in focus
        for neighbour in range(index - CONTEXT_RADIUS, index + CONTEXT_RADIUS + 1)
        if 0 <= neighbour <= last
    ]
    chosen: dict[int, TranscriptSegmentInput] = {}
    size = 0
    for index in dict.fromkeys([*near, *range(len(segments))]):
        if len(chosen) >= LECTURE_CHUNK_SEGMENTS_MAX:
            break
        item = segment_input(index, segments[index])
        if size + text_size(item) <= AI_TEXT_BUDGET:
            chosen[index] = item
            size += text_size(item)
    return [chosen[index] for index in sorted(chosen)]


def write_cards(
    ctx: Context,
    ai: AIClient,
    lecture: LectureSnapshot,
    sections: list[SummarySection],
    hits: list[RadarHitDraft],
) -> list[QuestionCreate]:
    """Ask for practice cards and keep the valid, grounded ones.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        lecture: The lecture snapshot.
        sections: The summary sections; only their title, gist and segment are sent.
        hits: The grounded radar hits.

    Returns:
        At least one practice question body.

    Raises:
        JobError: No card is valid and grounded (not retryable).
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    focus = [hit.segment_index for hit in hits] + [s.segment_index for s in sections]
    body = PracticeCardsRequest(
        course_name=lecture.course_name,
        lecture_title=lecture.title,
        sections=[
            CardSummarySection(title=s.title, what=s.what, segment_index=s.segment_index)
            for s in sections
        ],
        segments=card_segments(lecture.segments, focus),
        radar_hits=hits,
    )
    stream = ai.stream_practice_cards(body)
    draft = relay_ai_stream(ctx, stream, AnswerMode.LECTURE_CARDS, PracticeCardsResult).cards
    cards = grounded_cards(lecture.lecture_id, lecture.segments, draft.cards)
    if not cards:
        raise JobError(FailureReason.AI_BAD_OUTPUT, messages.CARDS_NOT_GROUNDED, retryable=False)
    ctx.event(CardsWritten(cards=len(cards)))
    return cards
