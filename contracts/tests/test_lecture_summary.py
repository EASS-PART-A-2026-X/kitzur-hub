"""Tests for the Kitzur-style lecture summary contract (stage 3.10d)."""

import pytest
from pydantic import TypeAdapter, ValidationError

from kitzur_contracts.enums import AnswerMode, SpeakerRole
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    LectureSummaryStreamEvent,
    PracticeCardsRequest,
    SummaryOverviewRequest,
    SummaryOverviewResult,
    SummaryOverviewStreamEvent,
    TranscriptSegmentInput,
)
from kitzur_contracts.lecture_summary import (
    CardSummarySection,
    ChunkSectionsDraft,
    GlossaryTerm,
    LecturerNoteGroup,
    LectureSummaryDraft,
    SummaryExample,
    SummaryFlow,
    SummaryOverviewDraft,
    SummarySectionDraft,
)
from kitzur_contracts.limits import (
    LECTURE_CARDS_MAX,
    LECTURE_CARDS_MIN,
    SUMMARY_FLOW_STEPS_MAX,
    SUMMARY_SECTIONS_MAX,
    SUMMARY_WHAT_MAX,
)

COURSE = "אלגוריתמים 1"
LECTURE = "הרצאה 1"


def _segment(index: int = 0) -> TranscriptSegmentInput:
    """Build one valid transcript segment input."""
    return TranscriptSegmentInput(
        segment_index=index,
        timestamp="04:10",
        speaker=SpeakerRole.LECTURER,
        text="תרמיל 0/1: כל פריט נלקח פעם אחת או לא נלקח בכלל.",
    )


def _section(**changes: object) -> SummarySectionDraft:
    """Build one valid Kitzur section, with optional field overrides."""
    fields: dict[str, object] = {
        "title": "בעיית התרמיל 0/1",
        "what": "בוחרים פריטים שמשקלם לא עובר את הקיבולת וערכם מקסימלי.",
        "why": "חמדנות נכשלת כאן, ולכן צריך תכנון דינמי.",
        "how": ["מגדירים OPT(i, w).", "ממלאים טבלה בגודל (n+1) על (W+1)."],
        "segment_index": 0,
    }
    fields.update(changes)
    return SummarySectionDraft.model_validate(fields)


def test_section_requires_what_why_how() -> None:
    """A section without what, why or how is rejected; bullets and quote are gone."""
    section = _section()
    assert section.example is None
    assert section.flow is None
    for missing in ("what", "why", "how"):
        data = section.model_dump()
        del data[missing]
        with pytest.raises(ValidationError):
            SummarySectionDraft.model_validate(data)
    with pytest.raises(ValidationError):
        _section(how=[])
    with pytest.raises(ValidationError):
        _section(quote="ציטוט")


def test_example_needs_one_field() -> None:
    """An example with no problem, solution or takeaway is rejected."""
    assert SummaryExample(takeaway="O(nW) הוא פסאודו-פולינומי.").problem == ""
    with pytest.raises(ValidationError):
        SummaryExample()


def test_flow_needs_two_steps() -> None:
    """A flow has between 2 and SUMMARY_FLOW_STEPS_MAX steps."""
    assert len(SummaryFlow(steps=["הגדרה", "נסיגה"]).steps) == 2
    with pytest.raises(ValidationError):
        SummaryFlow(steps=["הגדרה"])
    with pytest.raises(ValidationError):
        SummaryFlow(steps=["צעד"] * (SUMMARY_FLOW_STEPS_MAX + 1))


@pytest.mark.parametrize("share", [0, SUMMARY_SECTIONS_MAX + 1])
def test_summary_request_share_stays_within_the_lecture_cap(share: int) -> None:
    """A chunk's share of sections is at least one and never more than the lecture's cap."""
    with pytest.raises(ValidationError):
        LectureSummaryRequest(
            course_name=COURSE, lecture_title=LECTURE, segments=[_segment()], max_sections=share
        )


def test_summary_has_glossary_default_empty() -> None:
    """A summary carries an overview, sections and a glossary that defaults to empty."""
    summary = LectureSummaryDraft(overview="סקירה.", sections=[_section()])
    assert summary.glossary == []
    term = GlossaryTerm(term="Memoization", definition="שמירת תוצאות של קריאות.")
    assert LectureSummaryDraft(
        overview="סקירה.", sections=[_section()], glossary=[term]
    ).glossary == [term]


def test_summary_request_requires_segments() -> None:
    """A chunk summary request needs segments and no longer accepts chunk summaries."""
    request = LectureSummaryRequest(
        course_name=COURSE, lecture_title=LECTURE, segments=[_segment()], max_sections=1
    )
    assert len(request.segments) == 1
    with pytest.raises(ValidationError):
        LectureSummaryRequest(
            course_name=COURSE, lecture_title=LECTURE, segments=[], max_sections=1
        )
    with pytest.raises(ValidationError):
        LectureSummaryRequest.model_validate(
            {"course_name": COURSE, "lecture_title": LECTURE, "chunk_summaries": []}
        )


def test_cards_request_takes_compact_sections() -> None:
    """The cards call reads each section's title, what and segment index only."""
    compact = CardSummarySection(title="תרמיל", what="בוחרים פריטים.", segment_index=0)
    request = PracticeCardsRequest(
        course_name=COURSE, lecture_title=LECTURE, sections=[compact], segments=[_segment()]
    )
    assert request.sections == [compact]
    with pytest.raises(ValidationError):
        PracticeCardsRequest.model_validate(
            {
                "course_name": COURSE,
                "lecture_title": LECTURE,
                "summary": {"overview": "x", "sections": []},
                "segments": [_segment().model_dump()],
            }
        )


def test_stream_results_round_trip() -> None:
    """Chunk and overview results survive their stream unions."""
    chunk = LectureSummaryResult(sections=ChunkSectionsDraft(sections=[_section()]))
    event = TypeAdapter(LectureSummaryStreamEvent).validate_python(chunk.model_dump())
    assert event == chunk
    overview = SummaryOverviewResult(overview=SummaryOverviewDraft(overview="סקירה."))
    parsed = TypeAdapter(SummaryOverviewStreamEvent).validate_python(overview.model_dump())
    assert parsed == overview
    request = SummaryOverviewRequest(
        course_name=COURSE, lecture_title=LECTURE, sections=[_section()]
    )
    assert request.sections[0].title == "בעיית התרמיל 0/1"


def test_overview_mode_and_card_limits() -> None:
    """The overview call has its own answer mode, and a lecture gets 6 to 10 cards."""
    assert AnswerMode.LECTURE_SUMMARY_OVERVIEW == "lecture_summary_overview"
    assert (LECTURE_CARDS_MIN, LECTURE_CARDS_MAX) == (6, 10)


def test_chunk_study_extras_default_empty() -> None:
    """A chunk with only sections is valid; admin, class Q&A and notes default to empty."""
    chunk = ChunkSectionsDraft(sections=[_section()])
    assert (chunk.admin, chunk.class_qa, chunk.lecturer_notes) == ([], [], [])


def test_what_is_one_lead_sentence() -> None:
    """A "what" longer than the lead limit is rejected, so detail moves to "how"."""
    with pytest.raises(ValidationError):
        _section(what="א" * (SUMMARY_WHAT_MAX + 1))


def test_note_group_needs_items() -> None:
    """A lecturer note heading with no items is rejected."""
    with pytest.raises(ValidationError):
        LecturerNoteGroup(heading="כלים", items=[])
