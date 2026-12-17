"""The keyless offline models of the lecture analysis agents, grounded in the real request.

Every hit, section and card cites a real ``segment_index`` of the request with a verbatim slice of
that segment's text, so the offline outputs pass the same grounding validators as a live model.
The streams set the typed request of each run in a context variable that the models read here.
"""

import math
from contextvars import ContextVar

from kitzur_contracts.card_quality import is_small_talk
from kitzur_contracts.enums import RadarSignalKind, SpeakerRole
from kitzur_contracts.lecture_analysis import (
    LectureSummaryDraft,
    LectureTaskDraft,
    LectureTasksDraft,
    PracticeCardDraft,
    PracticeCardsDraft,
    RadarClassifyDraft,
    RadarHitDraft,
    SummarySectionDraft,
)
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureTasksRequest,
    PracticeCardsRequest,
    RadarClassifyRequest,
    TranscriptSegmentInput,
)
from kitzur_contracts.limits import (
    LECTURE_CARDS_MIN,
    LECTURE_TASKS_MAX,
    RADAR_HITS_MAX,
    SUMMARY_BULLETS_MAX,
    SUMMARY_SECTIONS_MAX,
    TOPIC_MAX,
)
from kitzur_contracts.questions import AnswerType, PartSpec
from kitzur_contracts.quotes import clip_quote
from pydantic_ai.messages import ModelMessage

from app import lecture_prompts, messages

RADAR_REQUEST: ContextVar[RadarClassifyRequest | None] = ContextVar("radar_request", default=None)
SUMMARY_REQUEST: ContextVar[LectureSummaryRequest | None] = ContextVar(
    "summary_request", default=None
)
CARDS_REQUEST: ContextVar[PracticeCardsRequest | None] = ContextVar("cards_request", default=None)
TASKS_REQUEST: ContextVar[LectureTasksRequest | None] = ContextVar("tasks_request", default=None)

# A short demo timeline: a few sections of a few bullets each.
OFFLINE_SUMMARY_SECTIONS = 4
OFFLINE_SECTION_BULLETS = 3


def _quote(segment: TranscriptSegmentInput) -> str:
    """Return a verbatim prefix of a segment's text, short enough for a grounding quote."""
    return clip_quote(" ".join(segment.text.split()))


def _topic(text: str) -> str:
    """Cut a title to a valid topic."""
    return text[:TOPIC_MAX].strip()


def _buckets[T](items: list[T], limit: int) -> list[list[T]]:
    """Split items, in order, into at most ``limit`` consecutive groups of equal size."""
    size = math.ceil(len(items) / limit)
    return [items[start : start + size] for start in range(0, len(items), size)]


def offline_radar(request: RadarClassifyRequest) -> RadarClassifyDraft:
    """Keep the matched segments that contain a radar cue, one hit per segment.

    Args:
        request: The radar request.

    Returns:
        The hits on real matched segments, empty when no window has an exam cue.
    """
    hits: dict[int, RadarHitDraft] = {}
    for window in request.candidates:
        segments = {s.segment_index: s for s in window.segments}
        for index in window.matched_indices:
            segment = segments.get(index)
            if segment is None or index in hits:
                continue
            cue = next((c for c in lecture_prompts.OFFLINE_RADAR_CUES if c in segment.text), None)
            if cue is None:
                continue
            kind = lecture_prompts.OFFLINE_RADAR_CUES[cue]
            if segment.speaker == SpeakerRole.STUDENT:
                kind = RadarSignalKind.STUDENT_QA
            hits[index] = RadarHitDraft(
                segment_index=index,
                topic=_topic(request.lecture_title),
                signal_kind=kind,
                reason=lecture_prompts.OFFLINE_RADAR_REASON.format(cue=cue),
                quote=_quote(segment),
            )
    return RadarClassifyDraft(hits=list(hits.values())[:RADAR_HITS_MAX])


def _segments_summary(request: LectureSummaryRequest) -> LectureSummaryDraft:
    """Summarize segments as a few sections, each opening at its first segment."""
    groups = _buckets(request.segments, OFFLINE_SUMMARY_SECTIONS)
    sections = [
        SummarySectionDraft(
            title=lecture_prompts.OFFLINE_SECTION_TITLE.format(number=number),
            bullets=[_quote(s) for s in group[:OFFLINE_SECTION_BULLETS]],
            segment_index=group[0].segment_index,
            quote=_quote(group[0]),
        )
        for number, group in enumerate(groups, start=1)
    ]
    overview = lecture_prompts.OFFLINE_SUMMARY_OVERVIEW.format(
        title=request.lecture_title, count=len(sections)
    )
    return LectureSummaryDraft(overview=overview, sections=sections)


def _merged_summary(request: LectureSummaryRequest) -> LectureSummaryDraft:
    """Merge chunk summaries in order, folding neighbors together past the section cap."""
    chunk_sections = [s for chunk in request.chunk_summaries for s in chunk.sections]
    sections = [
        group[0].model_copy(
            update={"bullets": [b for s in group for b in s.bullets][:SUMMARY_BULLETS_MAX]}
        )
        for group in _buckets(chunk_sections, SUMMARY_SECTIONS_MAX)
    ]
    overview = lecture_prompts.OFFLINE_MERGED_OVERVIEW.format(
        title=request.lecture_title, count=len(request.chunk_summaries)
    )
    return LectureSummaryDraft(overview=overview, sections=sections)


def offline_summary(request: LectureSummaryRequest) -> LectureSummaryDraft:
    """Build the summary of either request mode.

    Args:
        request: The summary request.

    Returns:
        A summary of the segments, or the chunk summaries merged into one.
    """
    return _segments_summary(request) if request.segments else _merged_summary(request)


def _card_sources(request: PracticeCardsRequest) -> list[TranscriptSegmentInput]:
    """Pick the card segments: radar hits first, then summary sections, then the transcript.

    Developer note: small talk is skipped. A lecture that is all small talk still gets cards
    on it, so the quality gate rejects them as it would a live model's.
    """
    content = [s for s in request.segments if not is_small_talk(s.text)]
    by_index = {s.segment_index: s for s in content or request.segments}
    preferred = [
        *(hit.segment_index for hit in request.radar_hits),
        *(section.segment_index for section in request.summary.sections),
        *by_index,
    ]
    unique = [by_index[i] for i in dict.fromkeys(preferred) if i in by_index]
    return [unique[n % len(unique)] for n in range(LECTURE_CARDS_MIN)]


def _choice_part(segment: TranscriptSegmentInput, quotes: list[str], number: int) -> PartSpec:
    """Build a demo choice part: which quote was said at this segment's time.

    Args:
        segment: The segment the card asks about.
        quotes: Distinct quotes of the lecture, content first; the others become distractors.
        number: The card's position, which rotates where the correct option sits.

    Returns:
        A choice part whose options are all real quotes of the lecture.
    """
    quote = _quote(segment)
    distractors = [q for q in quotes if q != quote][: lecture_prompts.FLASHCARD_OPTIONS - 1]
    correct = number % (len(distractors) + 1)
    options = [*distractors[:correct], quote, *distractors[correct:]]
    return PartSpec(
        id=lecture_prompts.CARD_PART_ID,
        label=lecture_prompts.CARD_PART_LABEL,
        points=lecture_prompts.CARD_POINTS,
        answer_type=AnswerType.CHOICE,
        options=options,
        correct_index=correct,
        explanation=lecture_prompts.OFFLINE_CHOICE_EXPLANATION.format(timestamp=segment.timestamp),
    )


def offline_cards(request: PracticeCardsRequest) -> PracticeCardsDraft:
    """Write three multiple-choice flashcards on the most exam-flagged content segments.

    Args:
        request: The cards request.

    Returns:
        Grounded choice cards on real segments of the request, each asking which real quote
        was said at its segment's time.
    """
    hit_topics = {hit.segment_index: hit.topic for hit in request.radar_hits}
    ordered = sorted(request.segments, key=lambda s: is_small_talk(s.text))
    quotes = list(dict.fromkeys(_quote(s) for s in ordered))
    cards = [
        PracticeCardDraft(
            prompt=lecture_prompts.OFFLINE_CHOICE_PROMPT.format(timestamp=segment.timestamp),
            topic=hit_topics.get(segment.segment_index, _topic(request.lecture_title)),
            segment_index=segment.segment_index,
            quote=_quote(segment),
            part=_choice_part(segment, quotes, number),
        )
        for number, segment in enumerate(_card_sources(request))
    ]
    return PracticeCardsDraft(cards=cards)


def offline_tasks(request: LectureTasksRequest) -> LectureTasksDraft:
    """Extract one demo task per segment that mentions a known task cue.

    Args:
        request: The lecture tasks request.

    Returns:
        Grounded demo tasks, empty when no cue appears.
    """
    tasks: list[LectureTaskDraft] = []
    for segment in request.segments:
        cue = next((c for c in lecture_prompts.OFFLINE_TASK_CUES if c in segment.text), None)
        if cue is None:
            continue
        tasks.append(
            LectureTaskDraft(
                title=lecture_prompts.OFFLINE_TASK_TITLE.format(cue=cue),
                kind=lecture_prompts.OFFLINE_TASK_CUES[cue],
                segment_index=segment.segment_index,
                quote=_quote(segment),
            )
        )
        if len(tasks) >= LECTURE_TASKS_MAX:
            break
    return LectureTasksDraft(tasks=tasks)


def _running[R](var: ContextVar[R | None]) -> R:
    """Return the request of the running stream.

    Raises:
        RuntimeError: No request is running in this context.
    """
    request = var.get()
    if request is None:
        raise RuntimeError(messages.NO_REQUEST)
    return request


def offline_radar_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline radar hits of the running request as JSON text."""
    return offline_radar(_running(RADAR_REQUEST)).model_dump_json()


def offline_summary_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline summary of the running request as JSON text."""
    return offline_summary(_running(SUMMARY_REQUEST)).model_dump_json()


def offline_cards_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline practice cards of the running request as JSON text."""
    return offline_cards(_running(CARDS_REQUEST)).model_dump_json()


def offline_tasks_args(_messages: list[ModelMessage]) -> str:
    """Serialize the offline extracted tasks of the running request as JSON text."""
    return offline_tasks(_running(TASKS_REQUEST)).model_dump_json()
