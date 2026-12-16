"""The backend to AI service HTTP contract of the lecture analysis pipeline (stage 3.10a)."""

from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.ai_stream import Failed, Progress, Started, ValidatorRetry
from kitzur_contracts.enums import SpeakerRole
from kitzur_contracts.lecture_analysis import (
    LectureSummaryDraft,
    LectureTasksDraft,
    PracticeCardsDraft,
    RadarClassifyDraft,
    RadarHitDraft,
)
from kitzur_contracts.limits import (
    COURSE_NAME_MAX,
    LECTURE_CHUNK_SEGMENTS_MAX,
    LECTURE_TITLE_MAX,
    RADAR_CANDIDATES_MAX,
    RADAR_HITS_MAX,
    RADAR_WINDOW_SEGMENTS_MAX,
    SEGMENT_TEXT_MAX,
    SEGMENT_TIME_MAX,
    SUMMARY_CHUNK_MAX,
)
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
    """Either transcript segments to summarize, or chunk summaries to merge into one summary."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    segments: list[TranscriptSegmentInput] = Field(
        default_factory=list, max_length=LECTURE_CHUNK_SEGMENTS_MAX
    )
    chunk_summaries: list[LectureSummaryDraft] = Field(
        default_factory=list, max_length=SUMMARY_CHUNK_MAX
    )

    @model_validator(mode="after")
    def check_one_mode(self) -> Self:
        """Require exactly one of ``segments`` or ``chunk_summaries``.

        Returns:
            The validated request.

        Raises:
            ValueError: Both fields are empty or both are populated.
        """
        if bool(self.segments) == bool(self.chunk_summaries):
            raise ValueError(messages.SUMMARY_REQUEST_MODE)
        return self


class LectureSummaryResult(BaseModel):
    """The validated lecture summary draft. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    summary: LectureSummaryDraft


LectureSummaryStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | LectureSummaryResult | Failed,
    Field(discriminator="type"),
]


class PracticeCardsRequest(BaseModel):
    """Lecture summary, excerpts, and radar hits used to generate 3 to 5 grounded practice cards."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    summary: LectureSummaryDraft
    segments: list[TranscriptSegmentInput] = Field(
        min_length=1, max_length=LECTURE_CHUNK_SEGMENTS_MAX
    )
    radar_hits: list[RadarHitDraft] = Field(default_factory=list, max_length=RADAR_HITS_MAX)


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
