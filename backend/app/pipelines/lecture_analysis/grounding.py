"""Checks that every AI item quotes its transcript segment word for word.

Developer note: the AI names a segment by index and repeats a quote from it. An index outside
the lecture, or a quote the segment does not contain, means the item is invented, so it is
dropped; the kept quote is the normalized one, never the model's paraphrase.
"""

from kitzur_contracts.card_quality import card_flaws
from kitzur_contracts.lecture_analysis import (
    LectureSummaryDraft,
    LectureTaskDraft,
    PracticeCardDraft,
    RadarHitDraft,
    SummarySection,
    SummarySectionDraft,
)
from kitzur_contracts.limits import GROUNDING_QUOTE_MAX, QUOTE_MAX
from kitzur_contracts.questions import PartGrounding
from kitzur_contracts.quotes import grounded_quote
from pydantic import ValidationError

from app.models.lecture import Segment
from app.models.question import QuestionCreate
from app.search.excerpt import format_time


def quote_at(segments: list[Segment], index: int, quote: str, limit: int = QUOTE_MAX) -> str | None:
    """Return the normalized quote when segment ``index`` exists and contains it.

    Args:
        segments: The lecture's transcript.
        index: The segment the AI named.
        quote: The quote the AI gave.
        limit: Longest quote kept.

    Returns:
        The normalized quote, or None.
    """
    if index >= len(segments):
        return None
    return grounded_quote(quote, segments[index].text, limit)


def grounded_hits(
    segments: list[Segment], hits: list[RadarHitDraft], sent: set[int]
) -> list[RadarHitDraft]:
    """Keep radar hits on a segment the classifier was shown, quoted word for word.

    Args:
        segments: The lecture's transcript.
        hits: The classifier's hits.
        sent: Indices of the segments in the candidate windows.

    Returns:
        At most one hit per segment, in the classifier's order, with normalized quotes.
    """
    kept: dict[int, RadarHitDraft] = {}
    for hit in hits:
        quote = (
            quote_at(segments, hit.segment_index, hit.quote) if hit.segment_index in sent else None
        )
        if quote is not None and hit.segment_index not in kept:
            kept[hit.segment_index] = hit.model_copy(update={"quote": quote})
    return list(kept.values())


def grounded_sections(segments: list[Segment], draft: LectureSummaryDraft) -> list[SummarySection]:
    """Keep the summary sections that quote their segment, with the segment's start time.

    Args:
        segments: The lecture's transcript.
        draft: The AI's summary.

    Returns:
        The grounded sections in the draft's order.
    """
    sections: list[SummarySection] = []
    for section in draft.sections:
        quote = quote_at(segments, section.segment_index, section.quote)
        if quote is not None:
            start_sec = segments[section.segment_index].start_sec
            update = {"quote": quote, "start_sec": start_sec}
            sections.append(SummarySection.model_validate({**section.model_dump(), **update}))
    return sections


def grounded_draft(
    segments: list[Segment], draft: LectureSummaryDraft
) -> LectureSummaryDraft | None:
    """Return a chunk summary with only its grounded sections, or None when none is grounded.

    Args:
        segments: The lecture's transcript.
        draft: One chunk's summary.

    Returns:
        The trimmed draft, or None.
    """
    sections = grounded_sections(segments, draft)
    if not sections:
        return None
    return LectureSummaryDraft(
        overview=draft.overview,
        sections=[
            SummarySectionDraft.model_validate(section.model_dump(exclude={"start_sec"}))
            for section in sections
        ],
    )


def grounded_cards(
    lecture_id: int, segments: list[Segment], cards: list[PracticeCardDraft]
) -> list[QuestionCreate]:
    """Turn the grounded, valid cards into practice question bodies.

    Each card's single part gets a ``PartGrounding`` for its "rewatch" link. A card that quotes
    nothing real, quotes small talk, offers template options or breaks a question rule is dropped.

    Args:
        lecture_id: The analyzed lecture.
        segments: Its transcript.
        cards: The AI's cards.

    Returns:
        The question bodies, linked to the lecture.
    """
    bodies: list[QuestionCreate] = []
    for card in cards:
        quote = quote_at(segments, card.segment_index, card.quote)
        if quote is None:
            continue
        text = segments[card.segment_index].text
        if card_flaws(card.prompt, card.part.options, quote, text):
            continue
        grounding = PartGrounding(
            lecture_id=lecture_id,
            segment_index=card.segment_index,
            timestamp=format_time(segments[card.segment_index].start_sec),
            quote=quote,
        )
        try:
            body = QuestionCreate(
                prompt=card.prompt,
                topic=card.topic,
                lecture_id=lecture_id,
                parts=[card.part.model_copy(update={"grounding": grounding})],
                source_quote=quote,
            )
        except ValidationError:
            continue
        bodies.append(body)
    return bodies


def grounded_tasks(
    segments: list[Segment], tasks: list[LectureTaskDraft], sent: set[int]
) -> list[LectureTaskDraft]:
    """Keep extracted tasks quoting a sent segment word for word, deduplicated by title.

    Args:
        segments: The lecture's transcript.
        tasks: The AI's extracted tasks.
        sent: Indices of the candidate segments sent to the task extractor.

    Returns:
        Grounded tasks in order, with normalized quotes and unique case-folded titles.
    """
    kept: list[LectureTaskDraft] = []
    seen_titles: set[str] = set()
    for task in tasks:
        quote = (
            quote_at(segments, task.segment_index, task.quote, GROUNDING_QUOTE_MAX)
            if task.segment_index in sent
            else None
        )
        key = " ".join(task.title.casefold().split())
        if quote is not None and key not in seen_titles:
            seen_titles.add(key)
            kept.append(task.model_copy(update={"quote": quote}))
    return kept
