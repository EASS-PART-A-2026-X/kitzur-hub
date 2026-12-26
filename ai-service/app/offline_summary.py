"""The keyless offline models of the summary agents: Kitzur-shaped sections from the real request.

Every section opens at a real ``segment_index`` of its chunk and is written from that chunk's own
text, so ``AI_MODEL=test`` shows the full shape (what, why, how, example, flow, glossary, admin,
class Q&A, lecturer notes and self-check) with no network. The streams set the typed request of
each run in a context variable read here.
"""

import math
from contextvars import ContextVar

from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    SummaryOverviewRequest,
    TranscriptSegmentInput,
)
from kitzur_contracts.lecture_summary import (
    ChunkSectionsDraft,
    ClassQuestion,
    GlossaryTerm,
    LecturerNoteGroup,
    SelfCheckItem,
    SummaryExample,
    SummaryFlow,
    SummaryOverviewDraft,
    SummarySectionDraft,
)
from kitzur_contracts.limits import (
    GLOSSARY_TERM_MAX,
    GLOSSARY_TERMS_MAX,
    NOTE_GROUP_ITEMS_MAX,
    SELF_CHECK_ANSWER_MAX,
    SELF_CHECK_MAX,
    SUMMARY_ADMIN_MAX,
    SUMMARY_FLOW_STEPS_MAX,
    SUMMARY_FLOW_STEPS_MIN,
    SUMMARY_HOW_MAX,
    SUMMARY_WHAT_MAX,
)
from pydantic_ai.messages import ModelMessage

from app import summary_prompts
from app.offline_lecture import running, segment_quote

SUMMARY_REQUEST: ContextVar[LectureSummaryRequest | None] = ContextVar(
    "summary_request", default=None
)
OVERVIEW_REQUEST: ContextVar[SummaryOverviewRequest | None] = ContextVar(
    "overview_request", default=None
)

# A short demo: a few sections per chunk, a few "how" lines each.
OFFLINE_SUMMARY_SECTIONS = 4
OFFLINE_HOW_LINES = 3


def _buckets[T](items: list[T], limit: int) -> list[list[T]]:
    """Split items, in order, into at most ``limit`` consecutive groups of equal size."""
    size = math.ceil(len(items) / limit)
    return [items[start : start + size] for start in range(0, len(items), size)]


def _section(number: int, group: list[TranscriptSegmentInput]) -> SummarySectionDraft:
    """Write one demo section from a group of consecutive segments.

    Args:
        number: The section's position in its chunk, from 1.
        group: The segments the section covers, in order.

    Returns:
        A section opening at the group's first segment: the first section has an example, and
        a group of two or more segments has a flow. The title carries the first segment's
        number, which stays unique across the lecture's chunks.
    """
    first = group[0]
    lines = [segment_quote(s) for s in group]
    example = None
    if number == 1:
        example = SummaryExample(
            problem=lines[0], takeaway=summary_prompts.OFFLINE_EXAMPLE_TAKEAWAY
        )
    flow = None
    if len(group) >= SUMMARY_FLOW_STEPS_MIN:
        steps = [
            summary_prompts.OFFLINE_FLOW_STEP.format(timestamp=s.timestamp)
            for s in group[:SUMMARY_FLOW_STEPS_MAX]
        ]
        flow = SummaryFlow(label=summary_prompts.OFFLINE_FLOW_LABEL, steps=steps)
    return SummarySectionDraft(
        title=summary_prompts.OFFLINE_SECTION_TITLE.format(number=first.segment_index + 1),
        what=lines[0][:SUMMARY_WHAT_MAX],
        why=summary_prompts.OFFLINE_WHY.format(timestamp=first.timestamp),
        how=lines[:OFFLINE_HOW_LINES][:SUMMARY_HOW_MAX],
        example=example,
        flow=flow,
        segment_index=first.segment_index,
    )


def offline_summary(request: LectureSummaryRequest) -> ChunkSectionsDraft:
    """Write a few demo sections for one transcript chunk.

    Args:
        request: The chunk request.

    Returns:
        Sections in chunk order, no more than the chunk's share, each opening at a real
        segment of the chunk.
    """
    groups = _buckets(request.segments, min(OFFLINE_SUMMARY_SECTIONS, request.max_sections))
    sections = [_section(number, group) for number, group in enumerate(groups, start=1)]
    first = request.segments[0]
    question = ClassQuestion(
        question=summary_prompts.OFFLINE_CLASS_QUESTION.format(timestamp=first.timestamp),
        answer=segment_quote(first),
    )
    return ChunkSectionsDraft(
        sections=sections,
        admin=[summary_prompts.OFFLINE_ADMIN.format(timestamp=first.timestamp)],
        class_qa=[question],
        lecturer_notes=[summary_prompts.OFFLINE_NOTE.format(timestamp=first.timestamp)],
    )


def offline_overview(request: SummaryOverviewRequest) -> SummaryOverviewDraft:
    """Write a demo overview, glossary, merged admin, grouped notes and self-check.

    Args:
        request: The overview request.

    Returns:
        An overview naming the lecture, a glossary of the section titles, the chunks' admin
        lines deduplicated in order, their notes under one heading, and one self-check pair
        per section.
    """
    overview = summary_prompts.OFFLINE_OVERVIEW.format(
        title=request.lecture_title, count=len(request.sections)
    )
    glossary = [
        GlossaryTerm(
            term=section.title[:GLOSSARY_TERM_MAX],
            definition=summary_prompts.OFFLINE_GLOSSARY_DEFINITION,
        )
        for section in request.sections[:GLOSSARY_TERMS_MAX]
    ]
    admin = list(dict.fromkeys(request.admin))[:SUMMARY_ADMIN_MAX]
    notes = list(dict.fromkeys(request.lecturer_notes))[:NOTE_GROUP_ITEMS_MAX]
    groups = (
        [LecturerNoteGroup(heading=summary_prompts.OFFLINE_NOTES_HEADING, items=notes)]
        if notes
        else []
    )
    self_check = [
        SelfCheckItem(
            question=summary_prompts.OFFLINE_SELF_CHECK_QUESTION.format(title=section.title),
            answer=section.what[:SELF_CHECK_ANSWER_MAX],
        )
        for section in request.sections[:SELF_CHECK_MAX]
    ]
    return SummaryOverviewDraft(
        overview=overview,
        glossary=glossary,
        admin=admin,
        lecturer_notes=groups,
        self_check=self_check,
    )


def offline_summary_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline sections of the running request as JSON text."""
    return offline_summary(running(SUMMARY_REQUEST)).model_dump_json()


def offline_overview_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline overview of the running request as JSON text."""
    return offline_overview(running(OVERVIEW_REQUEST)).model_dump_json()
