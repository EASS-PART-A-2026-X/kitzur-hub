"""The backend to AI service HTTP contract of the lecture analysis pipeline (stage 3.10a)."""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from kitzur_contracts.ai_stream import Failed, Progress, Started, ValidatorRetry
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.lecture_analysis import (
    LectureTasksDraft,
    PracticeCardsDraft,
    RadarClassifyDraft,
    RadarHitDraft,
)
from kitzur_contracts.lecture_summary import (
    AdminItem,
    CardSummarySection,
    ChunkSectionsDraft,
    NoteItem,
    SummaryOverviewDraft,
    SummarySectionDraft,
)
from kitzur_contracts.limits import (
    CHUNK_ADMIN_MAX,
    CHUNK_NOTES_MAX,
    COURSE_NAME_MAX,
    LECTURE_CHUNK_SEGMENTS_MAX,
    LECTURE_TITLE_MAX,
    PRACTICE_GENERATE_MAX,
    RADAR_CANDIDATES_MAX,
    RADAR_HITS_MAX,
    RADAR_WINDOW_SEGMENTS_MAX,
    SEGMENT_TEXT_MAX,
    SEGMENT_TIME_MAX,
    SUMMARY_CHUNK_MAX,
    SUMMARY_SECTIONS_MAX,
)
from kitzur_contracts.questions import AnswerType
from kitzur_contracts.stimuli import FORBID

SegmentIndex = Annotated[int, Field(ge=0)]


class TranscriptSegmentInput(BaseModel):
    """One transcript segment sent to an analysis endpoint, keyed by its real ``segment_index``."""

    model_config = FORBID

    segment_index: int = Field(ge=0)
    timestamp: str = Field(min_length=1, max_length=SEGMENT_TIME_MAX)
    speaker: SpeakerRole
    text: str = Field(min_length=1, max_length=SEGMENT_TEXT_MAX)


class RadarCandidateWindow(BaseModel):
    """A regex-matched candidate window with its matched segment(s) and context."""

    model_config = FORBID

    matched_indices: list[SegmentIndex] = Field(min_length=1, max_length=RADAR_WINDOW_SEGMENTS_MAX)
    segments: list[TranscriptSegmentInput] = Field(
        min_length=1, max_length=RADAR_WINDOW_SEGMENTS_MAX
    )


class RadarClassifyRequest(BaseModel):
    """Regex-filtered candidate windows from one lecture for AI exam-hint classification."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    candidates: list[RadarCandidateWindow] = Field(min_length=1, max_length=RADAR_CANDIDATES_MAX)


class RadarClassifyResult(BaseModel):
    """The classified radar hits. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    radar: RadarClassifyDraft


RadarStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | RadarClassifyResult | Failed,
    Field(discriminator="type"),
]


class LectureSummaryRequest(BaseModel):
    """One transcript chunk to turn into summary sections."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    segments: list[TranscriptSegmentInput] = Field(
        min_length=1, max_length=LECTURE_CHUNK_SEGMENTS_MAX
    )
    # The chunk's share of the lecture's sections, so every part of a long lecture keeps its topics.
    max_sections: int = Field(ge=1, le=SUMMARY_SECTIONS_MAX)


class LectureSummaryResult(BaseModel):
    """The chunk's validated sections. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    sections: ChunkSectionsDraft


LectureSummaryStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | LectureSummaryResult | Failed,
    Field(discriminator="type"),
]


class SummaryOverviewRequest(BaseModel):
    """All of a lecture's sections, for one overview paragraph and glossary."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    sections: list[SummarySectionDraft] = Field(min_length=1, max_length=SUMMARY_SECTIONS_MAX)
    # Raw per-chunk lists; the overview call merges, dedupes and groups them.
    admin: list[AdminItem] = Field(
        default_factory=list, max_length=CHUNK_ADMIN_MAX * SUMMARY_CHUNK_MAX
    )
    lecturer_notes: list[NoteItem] = Field(
        default_factory=list, max_length=CHUNK_NOTES_MAX * SUMMARY_CHUNK_MAX
    )


class SummaryOverviewResult(BaseModel):
    """The validated overview and glossary. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    overview: SummaryOverviewDraft


SummaryOverviewStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | SummaryOverviewResult | Failed,
    Field(discriminator="type"),
]


class PracticeCardsRequest(BaseModel):
    """Section gists, excerpts and radar hits used to write grounded practice cards."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    sections: list[CardSummarySection] = Field(
        default_factory=list, max_length=SUMMARY_SECTIONS_MAX
    )
    segments: list[TranscriptSegmentInput] = Field(
        min_length=1, max_length=LECTURE_CHUNK_SEGMENTS_MAX
    )
    radar_hits: list[RadarHitDraft] = Field(default_factory=list, max_length=RADAR_HITS_MAX)
    count: int | None = Field(default=None, ge=1, le=PRACTICE_GENERATE_MAX)
    answer_types: list[AnswerType] = Field(default_factory=lambda: [AnswerType.CHOICE])


class PracticeCardsResult(BaseModel):
    """The validated practice cards draft. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    cards: PracticeCardsDraft


PracticeCardsStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | PracticeCardsResult | Failed,
    Field(discriminator="type"),
]


class LectureTasksRequest(BaseModel):
    """Candidate transcript windows from one lecture for extracting student tasks and deadlines."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    held_on: date | None = None
    segments: list[TranscriptSegmentInput] = Field(
        min_length=1, max_length=LECTURE_CHUNK_SEGMENTS_MAX
    )


class LectureTasksResult(BaseModel):
    """The extracted lecture tasks draft. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    tasks: LectureTasksDraft


LectureTasksStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | LectureTasksResult | Failed,
    Field(discriminator="type"),
]
