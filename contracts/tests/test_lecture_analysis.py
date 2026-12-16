"""Tests for the stage 3.10a lecture analysis and radar contracts."""

import math

import pytest
from pydantic import TypeAdapter, ValidationError

from kitzur_contracts.enums import (
    AnswerMode,
    QuestionSource,
    RadarSignalKind,
    SpeakerRole,
    TaskKind,
)
from kitzur_contracts.exam_stream import GenerateQuestionRequest
from kitzur_contracts.final_keys import FinalFormat, NumberFinalKey
from kitzur_contracts.lecture_analysis import (
    LectureSummaryDraft,
    LectureTaskDraft,
    LectureTasksDraft,
    PracticeCardDraft,
    PracticeCardsDraft,
    RadarClassifyDraft,
    RadarHitDraft,
    RadarTopicHint,
    SummarySection,
    SummarySectionDraft,
)
from kitzur_contracts.lecture_stream import (
    LectureSummaryRequest,
    LectureSummaryResult,
    LectureSummaryStreamEvent,
    LectureTasksRequest,
    LectureTasksResult,
    LectureTasksStreamEvent,
    PracticeCardsRequest,
    PracticeCardsResult,
    PracticeCardsStreamEvent,
    RadarCandidateWindow,
    RadarClassifyRequest,
    RadarClassifyResult,
    RadarStreamEvent,
    TranscriptSegmentInput,
)
from kitzur_contracts.questions import AnswerType, PartSpec, RubricItem
from kitzur_contracts.templates import TemplatePart, TemplateQuestion


def _segment(index: int = 0) -> TranscriptSegmentInput:
    """Build one valid transcript segment input."""
    return TranscriptSegmentInput(
        segment_index=index,
        timestamp="04:10",
        speaker=SpeakerRole.LECTURER,
        text="במבחן שואלים על מקרי הבסיס של התכנות הדינמי.",
    )


def _summary_draft() -> LectureSummaryDraft:
    """Build one valid summary draft."""
    return LectureSummaryDraft(
        overview="ההרצאה עוסקת בתכנות דינמי ובבעיית התרמיל.",
        sections=[
            SummarySectionDraft(
                title="מקרי בסיס בתרמיל",
                bullets=["OPT(0, c) שווה אפס.", "OPT(i, 0) שווה אפס."],
                segment_index=0,
                quote="במבחן שואלים על מקרי הבסיס",
            )
        ],
    )


def _choice_part() -> PartSpec:
    """Build one valid single-leaf choice part."""
    return PartSpec(
        id="p1",
        label="א",
        points=1.0,
        answer_type=AnswerType.CHOICE,
        options=["O(nW)", "O(n log n)"],
        correct_index=0,
    )


def _rubric_part() -> PartSpec:
    """Build one valid single-leaf rubric part."""
    return PartSpec(
        id="p1",
        label="א",
        points=2.0,
        answer_type=AnswerType.RUBRIC,
        model_solution="מגדירים מקרי בסיס לכל קיבולת אפס וללא פריטים.",
        rubric=[
            RubricItem(id="r1", text="OPT(0, c) = 0", points=1.0),
            RubricItem(id="r2", text="OPT(i, 0) = 0", points=1.0),
        ],
    )


def test_new_enums_cover_lecture_pipeline() -> None:
    """Lecture pipeline enums expose every expected wire value."""
    assert AnswerMode.LECTURE_RADAR == "lecture_radar"
    assert AnswerMode.LECTURE_SUMMARY == "lecture_summary"
    assert AnswerMode.LECTURE_CARDS == "lecture_cards"
    assert AnswerMode.LECTURE_TASKS == "lecture_tasks"
    assert QuestionSource.MANUAL == "manual"
    assert QuestionSource.LECTURE_PIPELINE == "lecture_pipeline"
    assert QuestionSource.MOCK_EXAM == "mock_exam"
    assert RadarSignalKind.EXPLICIT_EXAM == "explicit_exam"
    assert RadarSignalKind.STUDENT_QA == "student_qa"
    assert TaskKind.HOMEWORK == "hw"
    assert TaskKind.PROJECT == "project"


def test_summary_section_rejects_non_finite_timestamp() -> None:
    """SummarySection rejects NaN and Inf on start_sec."""
    with pytest.raises(ValidationError):
        SummarySection(
            title="מבוא",
            bullets=["נקודה ראשונה"],
            segment_index=0,
            start_sec=math.nan,
            quote="ציטוט קצר",
        )


def test_practice_card_allows_choice_only() -> None:
    """PracticeCardDraft accepts leaf choice parts and rejects rubric, final or container parts."""
    choice_card = PracticeCardDraft(
        prompt="מה הסיבוכיות של תרמיל 0/1?",
        topic="תכנות דינמי",
        segment_index=0,
        quote="מקרי הבסיס",
        part=_choice_part(),
    )
    assert PracticeCardsDraft(cards=[choice_card]).cards[0].part.answer_type == AnswerType.CHOICE

    with pytest.raises(ValidationError, match="leaf choice part"):
        PracticeCardDraft(
            prompt="הסבירו את מקרי הבסיס של OPT.",
            topic="תכנות דינמי",
            segment_index=0,
            quote="מקרי הבסיס",
            part=_rubric_part(),
        )

    final_part = PartSpec(
        id="p1",
        label="א",
        points=1.0,
        answer_type=AnswerType.FINAL,
        final_format=FinalFormat.NUMBER,
        final_key=NumberFinalKey(format=FinalFormat.NUMBER, value=0.0),
    )
    with pytest.raises(ValidationError, match="leaf choice part"):
        PracticeCardDraft(
            prompt="שאלה עם מפתח חישובי",
            topic="תכנות דינמי",
            segment_index=0,
            quote="מקרי הבסיס",
            part=final_part,
        )

    container_part = PartSpec(
        id="p1",
        label="א",
        points=1.0,
        sub_parts=[_choice_part()],
    )
    with pytest.raises(ValidationError, match="leaf choice part"):
        PracticeCardDraft(
            prompt="שאלה מקוננת",
            topic="תכנות דינמי",
            segment_index=0,
            quote="מקרי הבסיס",
            part=container_part,
        )


def test_summary_request_requires_exactly_one_mode() -> None:
    """LectureSummaryRequest accepts segments OR chunk_summaries, never both or neither."""
    seg_req = LectureSummaryRequest(
        course_name="אלגוריתמים 1",
        lecture_title="הרצאה 1",
        segments=[_segment()],
    )
    assert len(seg_req.segments) == 1

    merge_req = LectureSummaryRequest(
        course_name="אלגוריתמים 1",
        lecture_title="הרצאה 1",
        chunk_summaries=[_summary_draft()],
    )
    assert len(merge_req.chunk_summaries) == 1

    with pytest.raises(ValidationError, match="either segments or chunk_summaries"):
        LectureSummaryRequest(course_name="אלגוריתמים 1", lecture_title="הרצאה 1")

    with pytest.raises(ValidationError, match="either segments or chunk_summaries"):
        LectureSummaryRequest(
            course_name="אלגוריתמים 1",
            lecture_title="הרצאה 1",
            segments=[_segment()],
            chunk_summaries=[_summary_draft()],
        )


def test_stream_event_unions_round_trip() -> None:
    """All three lecture analysis stream unions validate their result event."""
    radar_hit = RadarHitDraft(
        segment_index=0,
        topic="תכנות דינמי",
        signal_kind=RadarSignalKind.EXPLICIT_EXAM,
        reason="המרצה ציין שבמבחן בודקים את מקרי הבסיס.",
        quote="במבחן שואלים על מקרי הבסיס",
    )
    radar_req = RadarClassifyRequest(
        course_name="אלגוריתמים 1",
        lecture_title="הרצאה 1",
        candidates=[RadarCandidateWindow(matched_indices=[0], segments=[_segment()])],
    )
    assert len(radar_req.candidates) == 1

    radar_event = TypeAdapter(RadarStreamEvent).validate_python(
        RadarClassifyResult(radar=RadarClassifyDraft(hits=[radar_hit])).model_dump()
    )
    assert isinstance(radar_event, RadarClassifyResult)

    summary_event = TypeAdapter(LectureSummaryStreamEvent).validate_python(
        LectureSummaryResult(summary=_summary_draft()).model_dump()
    )
    assert isinstance(summary_event, LectureSummaryResult)

    cards_req = PracticeCardsRequest(
        course_name="אלגוריתמים 1",
        lecture_title="הרצאה 1",
        summary=_summary_draft(),
        segments=[_segment()],
        radar_hits=[radar_hit],
    )
    assert len(cards_req.radar_hits) == 1

    card = PracticeCardDraft(
        prompt="שאלה לדוגמה",
        topic="תכנות דינמי",
        segment_index=0,
        quote="מקרי הבסיס",
        part=_choice_part(),
    )
    cards_event = TypeAdapter(PracticeCardsStreamEvent).validate_python(
        PracticeCardsResult(cards=PracticeCardsDraft(cards=[card])).model_dump()
    )
    assert isinstance(cards_event, PracticeCardsResult)

    tasks_req = LectureTasksRequest(
        course_name="אלגוריתמים 1",
        lecture_title="הרצאה 1",
        segments=[_segment()],
    )
    assert len(tasks_req.segments) == 1
    task = LectureTaskDraft(
        title="תרגיל בית 1",
        kind=TaskKind.HOMEWORK,
        segment_index=0,
        quote="מקרי הבסיס",
    )
    tasks_event = TypeAdapter(LectureTasksStreamEvent).validate_python(
        LectureTasksResult(tasks=LectureTasksDraft(tasks=[task])).model_dump()
    )
    assert isinstance(tasks_event, LectureTasksResult)


def test_generate_question_request_accepts_optional_radar_hints() -> None:
    """GenerateQuestionRequest defaults radar_hints to empty and accepts weighted hints."""
    template_q = TemplateQuestion(
        id="q1",
        topic="תכנות דינמי",
        parts=[
            TemplatePart(
                id="a",
                label="א",
                points=20.0,
                answer_type=AnswerType.RUBRIC,
                pattern="הגדרת מקרי בסיס",
            )
        ],
    )
    plain = GenerateQuestionRequest(course_name="אלגוריתמים 1", template_question=template_q)
    assert plain.radar_hints == []

    weighted = GenerateQuestionRequest(
        course_name="אלגוריתמים 1",
        template_question=template_q,
        radar_hints=[
            RadarTopicHint(
                topic="תכנות דינמי",
                hit_count=2,
                weight=0.75,
                quotes=["במבחן זו נקודה שבודקים"],
            )
        ],
    )
    assert weighted.radar_hints[0].weight == 0.75
