"""Summarize a lecture as Kitzur-style sections, chunk by chunk in parallel, then one overview.

Developer note: a long lecture does not fit one prompt well, so it is split into chunks that
each stay under ``AI_TEXT_BUDGET`` characters and ``LECTURE_CHUNK_SEGMENTS_MAX`` segments. The
chunks do not depend on each other, so up to ``SUMMARY_PARALLEL_CALLS`` run at once; their
sections are joined in lecture order, and one last call writes the overview and glossary from
them. A section is not quoted, so it cannot be invented the way a quote can: it is only placed
inside its own chunk.
"""

import threading
from collections.abc import Callable

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    SummaryOverviewRequest,
    SummaryOverviewResult,
    TranscriptSegmentInput,
)
from kitzur_contracts.lecture_summary import (
    SummaryOverviewDraft,
    SummarySection,
    SummarySectionDraft,
)
from kitzur_contracts.limits import (
    LECTURE_CHUNK_SEGMENTS_MAX,
    SUMMARY_CHUNK_MAX,
    SUMMARY_SECTIONS_MAX,
)

from app import messages
from app.ai_client import AIClient
from app.events import (
    ChunkStarted,
    ChunkSummarized,
    FailureReason,
    SummaryPlanBuilt,
    SummaryWritten,
)
from app.models.lecture import Segment
from app.pipelines.ai_stream import relay_ai_stream
from app.pipelines.lecture_analysis.segments import AI_TEXT_BUDGET, segment_input, text_size
from app.pipelines.lecture_analysis.sources import LectureSnapshot
from app.pipelines.parallel import run_all, with_client
from app.pipelines.registry import Context, JobError

# Chunk calls that run at once: enough to cut a 12-chunk lecture to three rounds, few enough to
# stay inside the model provider's per-key rate limit alongside the radar and tasks calls.
SUMMARY_PARALLEL_CALLS = 4

type SummaryCall = Callable[[AIClient], list[SummarySection]]
type Chunk = list[TranscriptSegmentInput]


class SummaryStopped(Exception):
    """A chunk did not start because a call beside the summary already failed."""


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


def place_sections(
    segments: list[Segment], chunk: list[TranscriptSegmentInput], drafts: list[SummarySectionDraft]
) -> list[SummarySection]:
    """Give each section the start time of its segment, kept inside its own chunk.

    Developer note: a section naming a segment outside the chunk it was written from points at
    a moment the model never read, so it is moved to the chunk's first segment rather than
    dropped: its text is still a faithful summary of that chunk.

    Args:
        segments: The lecture's transcript.
        chunk: The segments the sections were written from.
        drafts: The model's sections for that chunk.

    Returns:
        The sections with ``start_sec``, in the model's order.
    """
    known = {item.segment_index for item in chunk}
    first = chunk[0].segment_index
    placed = []
    for draft in drafts:
        index = draft.segment_index if draft.segment_index in known else first
        update = {"segment_index": index, "start_sec": segments[index].start_sec}
        placed.append(SummarySection.model_validate({**draft.model_dump(), **update}))
    return placed


def section_share(chunks: int) -> int:
    """Return how many sections one chunk may write.

    Developer note: chunks run in parallel and cannot see each other, so each gets an equal share
    of the lecture's cap. Cutting the joined list instead would drop the end of a long lecture.

    Args:
        chunks: How many chunks the lecture splits into.

    Returns:
        The share, at least one.
    """
    return max(1, SUMMARY_SECTIONS_MAX // chunks)


def _chunk_sections(
    ctx: Context, lecture: LectureSnapshot, chunks: list[Chunk], index: int, stop: threading.Event
) -> SummaryCall:
    """Build the call that summarizes chunk ``index`` (1-based), reporting its start and end."""
    chunk = chunks[index - 1]
    total = len(chunks)
    share = section_share(total)

    def call(ai: AIClient) -> list[SummarySection]:
        """Stream one chunk's sections and place them, unless the job is already failing."""
        if stop.is_set():
            raise SummaryStopped
        ctx.event(ChunkStarted(index=index, total=total))
        body = LectureSummaryRequest(
            course_name=lecture.course_name,
            lecture_title=lecture.title,
            segments=chunk,
            max_sections=share,
        )
        stream = ai.stream_lecture_summary(body)
        result = relay_ai_stream(ctx, stream, AnswerMode.LECTURE_SUMMARY, LectureSummaryResult)
        ctx.event(ChunkSummarized(index=index, total=total))
        return place_sections(lecture.segments, chunk, result.sections.sections[:share])

    return call


def plan_chunks(lecture: LectureSnapshot) -> list[Chunk]:
    """Split the lecture into summary chunks, refusing a lecture that needs too many.

    Args:
        lecture: The lecture snapshot.

    Returns:
        The chunks, in time order.

    Raises:
        JobError: The lecture needs more than ``SUMMARY_CHUNK_MAX`` chunks (not retryable).
    """
    items = [segment_input(index, segment) for index, segment in enumerate(lecture.segments)]
    chunks = chunk_segments(items)
    if len(chunks) > SUMMARY_CHUNK_MAX:
        error = messages.LECTURE_TOO_LONG.format(chunks=len(chunks), limit=SUMMARY_CHUNK_MAX)
        raise JobError(FailureReason.CRASH, error, retryable=False)
    return chunks


def summarize_sections(
    ctx: Context, lecture: LectureSnapshot, chunks: list[Chunk], stop: threading.Event
) -> list[SummarySection]:
    """Summarize every chunk of the lecture in parallel and join the sections in time order.

    Args:
        ctx: Pipeline execution context.
        lecture: The lecture snapshot.
        chunks: The lecture's chunks from ``plan_chunks``.
        stop: Set when a call beside the summary failed; chunks not started yet are skipped.

    Returns:
        At most ``SUMMARY_SECTIONS_MAX`` sections (each chunk keeps its share), sorted by
        start time.

    Raises:
        SummaryStopped: ``stop`` was set before a chunk started.
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    starts = [lecture.segments[chunk[0].segment_index].start_sec for chunk in chunks]
    segments = sum(len(chunk) for chunk in chunks)
    ctx.event(SummaryPlanBuilt(total_chunks=len(chunks), segments=segments, chunk_starts=starts))
    calls = [
        with_client(ctx, _chunk_sections(ctx, lecture, chunks, index, stop))
        for index in range(1, len(chunks) + 1)
    ]
    per_chunk = run_all(calls, SUMMARY_PARALLEL_CALLS)
    joined = [section for sections in per_chunk for section in sections]
    return sorted(joined, key=lambda section: section.start_sec)


def write_overview(
    ctx: Context, ai: AIClient, lecture: LectureSnapshot, sections: list[SummarySection]
) -> SummaryOverviewDraft:
    """Ask for one overview paragraph and a glossary over the lecture's sections.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        lecture: The lecture snapshot.
        sections: Every section, in lecture order.

    Returns:
        The overview and glossary.

    Raises:
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    body = SummaryOverviewRequest(
        course_name=lecture.course_name,
        lecture_title=lecture.title,
        sections=[
            SummarySectionDraft.model_validate(s.model_dump(exclude={"start_sec"}))
            for s in sections
        ],
    )
    stream = ai.stream_summary_overview(body)
    mode = AnswerMode.LECTURE_SUMMARY_OVERVIEW
    overview = relay_ai_stream(ctx, stream, mode, SummaryOverviewResult).overview
    ctx.event(SummaryWritten(sections=len(sections), terms=len(overview.glossary)))
    return overview
