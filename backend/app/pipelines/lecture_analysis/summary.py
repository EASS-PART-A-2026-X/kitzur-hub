"""Summarize a lecture as Kitzur-style sections, chunk by chunk in parallel, then one overview.

Developer note: a long lecture does not fit one prompt well, so it is split into chunks that
each stay under ``AI_TEXT_BUDGET`` characters and ``LECTURE_CHUNK_SEGMENTS_MAX`` segments. The
chunks do not depend on each other, so up to ``SUMMARY_PARALLEL_CALLS`` run at once; their
sections are joined in lecture order, and one last call writes the overview and glossary from
them. Each chunk also returns its admin lines, class questions and lecturer notes: questions
are joined in lecture order and saved as they are, while admin lines and notes go to the overview
call, which dedupes and groups them. A section is not quoted, so it cannot be invented the
way a quote can: it is only placed inside its own chunk.
"""

from collections.abc import Callable
from dataclasses import dataclass

from kitzur_contracts.enums import AnswerMode
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    SummaryOverviewRequest,
    SummaryOverviewResult,
    TranscriptSegmentInput,
)
from kitzur_contracts.lecture_summary import (
    ClassQuestion,
    SummaryOverviewDraft,
    SummarySection,
    SummarySectionDraft,
)
from kitzur_contracts.limits import (
    CLASS_QA_MAX,
    LECTURE_CHUNK_SEGMENTS_MAX,
    SUMMARY_SECTIONS_MAX,
)

from app.ai_client import AIClient
from app.events import (
    ChunkStarted,
    ChunkSummarized,
    SummaryPlanBuilt,
    SummaryWritten,
)
from app.models.lecture import Segment
from app.pipelines.ai_stream import relay_with_outage_retries
from app.pipelines.lecture_analysis.segments import AI_TEXT_BUDGET, segment_input, text_size
from app.pipelines.lecture_analysis.sources import LectureSnapshot
from app.pipelines.parallel import run_all, with_client
from app.pipelines.registry import Context

# Chunk calls that run at once: enough to cut a 12-chunk lecture to three rounds, few enough to
# stay inside the model provider's per-key rate limit alongside the radar and tasks calls.
SUMMARY_PARALLEL_CALLS = 4


@dataclass(frozen=True)
class SummaryParts:
    """What the chunk calls produced, for one chunk or the whole lecture.

    Attributes:
        sections: The placed sections.
        admin: Raw admin lines (dates, tasks, logistics), not yet deduped.
        class_qa: Student questions with the lecturer's answers, in lecture order.
        lecturer_notes: Raw lecturer notes, not yet grouped.
    """

    sections: list[SummarySection]
    admin: list[str]
    class_qa: list[ClassQuestion]
    lecturer_notes: list[str]


type SummaryCall = Callable[[AIClient], SummaryParts]
type Chunk = list[TranscriptSegmentInput]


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


def summary_chunks(segments: list[Segment]) -> list[list[TranscriptSegmentInput]]:
    """Split a lecture's transcript into the chunks its summary is written from.

    Args:
        segments: The lecture's transcript, in time order.

    Returns:
        The chunks; more than ``SUMMARY_CHUNK_MAX`` of them are too many for one analysis.
    """
    return chunk_segments([segment_input(index, seg) for index, seg in enumerate(segments)])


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


def share_questions(per_chunk: list[list[ClassQuestion]]) -> list[ClassQuestion]:
    """Keep at most ``CLASS_QA_MAX`` class questions, taking from every chunk in turn.

    Args:
        per_chunk: Each chunk's questions, in lecture order.

    Returns:
        The kept questions, in lecture order.
    """
    turns = sorted(
        (turn, chunk) for chunk, asked in enumerate(per_chunk) for turn in range(len(asked))
    )
    kept = sorted((chunk, turn) for turn, chunk in turns[:CLASS_QA_MAX])
    return [per_chunk[chunk][turn] for chunk, turn in kept]


def _chunk_sections(
    ctx: Context, lecture: LectureSnapshot, chunks: list[Chunk], index: int
) -> SummaryCall:
    """Build the call that summarizes chunk ``index`` (1-based), reporting its start and end."""
    chunk = chunks[index - 1]
    total = len(chunks)
    share = section_share(total)

    def call(ai: AIClient) -> SummaryParts:
        """Stream one chunk's sections and extras, unless the job is already failing."""
        ctx.event(ChunkStarted(index=index, total=total))
        body = LectureSummaryRequest(
            course_name=lecture.course_name,
            lecture_title=lecture.title,
            segments=chunk,
            max_sections=share,
        )
        result = relay_with_outage_retries(
            ctx,
            lambda: ai.stream_lecture_summary(body),
            AnswerMode.LECTURE_SUMMARY,
            LectureSummaryResult,
        )
        ctx.event(ChunkSummarized(index=index, total=total))
        draft = result.sections
        return SummaryParts(
            sections=place_sections(lecture.segments, chunk, draft.sections[:share]),
            admin=draft.admin,
            class_qa=draft.class_qa,
            lecturer_notes=draft.lecturer_notes,
        )

    return call


def summarize_sections(ctx: Context, lecture: LectureSnapshot, chunks: list[Chunk]) -> SummaryParts:
    """Summarize every chunk of the lecture in parallel and join the parts in lecture order.

    Args:
        ctx: Pipeline execution context.
        lecture: The lecture snapshot.
        chunks: The lecture's chunks from ``summary_chunks``.

    Returns:
        At most ``SUMMARY_SECTIONS_MAX`` sections (each chunk keeps its share), sorted by
        start time; the chunks' extras in chunk order, with at most ``CLASS_QA_MAX`` questions.

    Raises:
        CallStopped: A call beside the summary failed (``ctx.stop``).
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    starts = [lecture.segments[chunk[0].segment_index].start_sec for chunk in chunks]
    segments = sum(len(chunk) for chunk in chunks)
    ctx.event(SummaryPlanBuilt(total_chunks=len(chunks), segments=segments, chunk_starts=starts))
    calls = [
        with_client(ctx, _chunk_sections(ctx, lecture, chunks, index))
        for index in range(1, len(chunks) + 1)
    ]
    per_chunk = run_all(calls, SUMMARY_PARALLEL_CALLS)
    joined = [section for part in per_chunk for section in part.sections]
    return SummaryParts(
        sections=sorted(joined, key=lambda section: section.start_sec),
        admin=[line for part in per_chunk for line in part.admin],
        class_qa=share_questions([part.class_qa for part in per_chunk]),
        lecturer_notes=[note for part in per_chunk for note in part.lecturer_notes],
    )


def write_overview(
    ctx: Context, ai: AIClient, lecture: LectureSnapshot, parts: SummaryParts
) -> SummaryOverviewDraft:
    """Ask for the overview, glossary, merged admin and notes, and self-check questions.

    Args:
        ctx: Pipeline execution context.
        ai: Open AI client.
        lecture: The lecture snapshot.
        parts: Every section, in lecture order, with the chunks' admin lines and notes.

    Returns:
        The overview, glossary, admin, grouped notes and self-check.

    Raises:
        AIServiceUnavailable: The AI service is down.
        AIServiceBadOutput: The AI broke the contract.
    """
    body = SummaryOverviewRequest(
        course_name=lecture.course_name,
        lecture_title=lecture.title,
        sections=[
            SummarySectionDraft.model_validate(s.model_dump(exclude={"start_sec"}))
            for s in parts.sections
        ],
        admin=parts.admin,
        lecturer_notes=parts.lecturer_notes,
    )
    overview = relay_with_outage_retries(
        ctx,
        lambda: ai.stream_summary_overview(body),
        AnswerMode.LECTURE_SUMMARY_OVERVIEW,
        SummaryOverviewResult,
    ).overview
    ctx.event(SummaryWritten(sections=len(parts.sections), terms=len(overview.glossary)))
    return overview
