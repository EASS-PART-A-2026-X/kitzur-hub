"""Summarize a lecture in one call, or in time-ordered chunks merged by a last call.

Developer note: a long lecture does not fit one prompt well, so it is split into chunks that
each stay under ``AI_TEXT_BUDGET`` characters and ``LECTURE_CHUNK_SEGMENTS_MAX`` segments.
Each chunk summary keeps only its grounded sections before the merge, so the merge never builds
on an invented quote; the merged result is checked again against the whole transcript.
"""

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.lecture_analysis import LectureSummaryDraft
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    TranscriptSegmentInput,
)
from kitzur_contracts.limits import LECTURE_CHUNK_SEGMENTS_MAX, SUMMARY_CHUNK_MAX

from app import messages
from app.ai_client import AIClient
from app.events import ChunkSummarized, FailureReason, SummaryPlanBuilt
from app.pipelines.ai_stream import relay_ai_stream
from app.pipelines.lecture_analysis.grounding import grounded_draft
from app.pipelines.lecture_analysis.segments import AI_TEXT_BUDGET, segment_input, text_size
from app.pipelines.lecture_analysis.sources import LectureSnapshot
from app.pipelines.registry import Context, JobError


def chunk_segments(items: list[TranscriptSegmentInput]) -> list[list[TranscriptSegmentInput]]:
    """Split a transcript into consecutive chunks within the text and segment budgets.

    Args:
        items: The whole transcript as sent to the AI, in time order.

    Returns:
        One chunk when everything fits, otherwise several in time order.
    """
    chunks: list[list[TranscriptSegmentInput]] = [[]]
    size = 0
    for item in items:
        current = chunks[-1]
        full = len(current) >= LECTURE_CHUNK_SEGMENTS_MAX
        if current and (full or size + text_size(item) > AI_TEXT_BUDGET):
            chunks.append([])
            size = 0
        chunks[-1].append(item)
        size += text_size(item)
    return chunks


def _summary(ctx: Context, ai: AIClient, body: LectureSummaryRequest) -> LectureSummaryDraft:
    """Stream one summary call, recording its progress."""
    stream = ai.stream_lecture_summary(body)
    return relay_ai_stream(ctx, stream, AnswerMode.LECTURE_SUMMARY, LectureSummaryResult).summary


def summarize(ctx: Context, ai: AIClient, lecture: LectureSnapshot) -> LectureSummaryDraft:
    """Summarize the lecture and keep only the sections that quote their segment.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        lecture: The lecture snapshot.

    Returns:
        The grounded summary.

    Raises:
        JobError: The lecture needs too many chunks, or no section is grounded (not retryable).
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    items = [segment_input(index, segment) for index, segment in enumerate(lecture.segments)]
    chunks = chunk_segments(items)
    if len(chunks) > SUMMARY_CHUNK_MAX:
        error = messages.LECTURE_TOO_LONG.format(chunks=len(chunks), limit=SUMMARY_CHUNK_MAX)
        raise JobError(FailureReason.CRASH, error, retryable=False)
    ctx.event(SummaryPlanBuilt(total_chunks=len(chunks), segments=len(items)))
    base = {"course_name": lecture.course_name, "lecture_title": lecture.title}
    if len(chunks) == 1:
        draft = _summary(ctx, ai, LectureSummaryRequest(**base, segments=items))
        ctx.event(ChunkSummarized(index=1, total=1))
    else:
        partial: list[LectureSummaryDraft] = []
        for index, chunk in enumerate(chunks, start=1):
            chunk_draft = _summary(ctx, ai, LectureSummaryRequest(**base, segments=chunk))
            trimmed = grounded_draft(lecture.segments, chunk_draft)
            if trimmed is not None:
                partial.append(trimmed)
            ctx.event(ChunkSummarized(index=index, total=len(chunks)))
        if not partial:
            error = messages.SUMMARY_NOT_GROUNDED
            raise JobError(FailureReason.AI_BAD_OUTPUT, error, retryable=False)
        draft = _summary(ctx, ai, LectureSummaryRequest(**base, chunk_summaries=partial))
    grounded = grounded_draft(lecture.segments, draft)
    if grounded is None:
        raise JobError(FailureReason.AI_BAD_OUTPUT, messages.SUMMARY_NOT_GROUNDED, retryable=False)
    return grounded
