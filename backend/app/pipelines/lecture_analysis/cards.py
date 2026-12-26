"""Write grounded practice cards from a lecture's transcript, on demand."""

from collections.abc import Iterable

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.lecture_stream import (
    PracticeCardsRequest,
    PracticeCardsResult,
    TranscriptSegmentInput,
)

from app import messages
from app.ai_client import AIClient
from app.events import CardsWritten, FailureReason
from app.job_payloads import GeneratePracticeInput
from app.models.lecture import Segment
from app.models.question import QuestionCreate
from app.pipelines.ai_stream import relay_ai_stream
from app.pipelines.lecture_analysis.grounding import grounded_cards
from app.pipelines.lecture_analysis.segments import fill_budget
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
    return fill_budget(segments, [*near, *range(len(segments))])


def write_cards(
    ctx: Context,
    ai: AIClient,
    lecture: LectureSnapshot,
    practice: GeneratePracticeInput,
    focus: list[int],
) -> list[QuestionCreate]:
    """Ask for practice cards and keep the valid, grounded ones.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        lecture: The lecture snapshot.
        practice: How many cards to ask for.
        focus: Segments to send first: the lecture's saved radar hits and summary sections.

    Returns:
        At least one practice question body.

    Raises:
        JobError: No card is valid and grounded (not retryable).
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    body = PracticeCardsRequest(
        course_name=lecture.course_name,
        lecture_title=lecture.title,
        segments=card_segments(lecture.segments, focus),
        count=practice.count,
    )
    stream = ai.stream_practice_cards(body)
    draft = relay_ai_stream(ctx, stream, AnswerMode.LECTURE_CARDS, PracticeCardsResult).cards
    cards = grounded_cards(lecture.lecture_id, lecture.segments, draft.cards)
    if not cards:
        raise JobError(FailureReason.AI_BAD_OUTPUT, messages.CARDS_NOT_GROUNDED, retryable=False)
    ctx.event(CardsWritten(cards=len(cards)))
    return cards
