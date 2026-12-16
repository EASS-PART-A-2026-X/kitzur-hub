"""Lecture analysis data shapes shared across backend, AI service, and evals (stage 3.10a).

Draft models carry what the AI service outputs; the backend verifies quotes against the stored
transcript and resolves ``start_sec`` before persisting ``SummarySection`` and radar rows.
"""

from typing import Annotated, Self

from pydantic import BaseModel, Field, NaiveDatetime, model_validator

from kitzur_contracts import messages
from kitzur_contracts.enums import RadarSignalKind, TaskKind
from kitzur_contracts.limits import (
    GROUNDING_QUOTE_MAX,
    LECTURE_CARDS_MAX,
    LECTURE_TASKS_MAX,
    QUESTION_PROMPT_MAX,
    RADAR_HITS_MAX,
    RADAR_REASON_MAX,
    RADAR_TOPIC_QUOTES_MAX,
    SUMMARY_BULLET_MAX,
    SUMMARY_BULLETS_MAX,
    SUMMARY_OVERVIEW_MAX,
    SUMMARY_SECTION_TITLE_MAX,
    SUMMARY_SECTIONS_MAX,
    TASK_TITLE_MAX,
    TASK_WEIGHT_PCT_MAX,
    TOPIC_MAX,
)
from kitzur_contracts.questions import AnswerType, PartSpec
from kitzur_contracts.stimuli import FORBID

# Lecture practice cards are crisp flashcard-style multiple-choice questions only.
LECTURE_CARD_ANSWER_TYPES = frozenset({AnswerType.CHOICE})

SummaryBullet = Annotated[str, Field(min_length=1, max_length=SUMMARY_BULLET_MAX)]
RadarQuote = Annotated[str, Field(min_length=1, max_length=GROUNDING_QUOTE_MAX)]


class SummarySectionDraft(BaseModel):
    """One timestamped topic section of a lecture summary as produced by the AI service."""

    model_config = FORBID

    title: str = Field(min_length=1, max_length=SUMMARY_SECTION_TITLE_MAX)
    bullets: list[SummaryBullet] = Field(min_length=1, max_length=SUMMARY_BULLETS_MAX)
    segment_index: int = Field(ge=0)
    quote: str = Field(min_length=1, max_length=GROUNDING_QUOTE_MAX)


class SummarySection(SummarySectionDraft):
    """A persisted summary section with the segment's resolved timestamp in seconds."""

    start_sec: float = Field(ge=0, allow_inf_nan=False)


class LectureSummaryDraft(BaseModel):
    """Structured lecture overview plus grounded timeline sections."""

    model_config = FORBID

    overview: str = Field(min_length=1, max_length=SUMMARY_OVERVIEW_MAX)
    sections: list[SummarySectionDraft] = Field(min_length=1, max_length=SUMMARY_SECTIONS_MAX)


class RadarHitDraft(BaseModel):
    """One confirmed exam-hint moment classified by the radar AI agent."""

    model_config = FORBID

    segment_index: int = Field(ge=0)
    topic: str = Field(min_length=1, max_length=TOPIC_MAX)
    signal_kind: RadarSignalKind
    reason: str = Field(min_length=1, max_length=RADAR_REASON_MAX)
    quote: str = Field(min_length=1, max_length=GROUNDING_QUOTE_MAX)


class RadarClassifyDraft(BaseModel):
    """All confirmed exam-hint hits from one lecture's regex candidate windows."""

    model_config = FORBID

    hits: list[RadarHitDraft] = Field(default_factory=list, max_length=RADAR_HITS_MAX)


class PracticeCardDraft(BaseModel):
    """One grounded single-part practice card generated from a lecture."""

    model_config = FORBID

    prompt: str = Field(min_length=1, max_length=QUESTION_PROMPT_MAX)
    topic: str = Field(min_length=1, max_length=TOPIC_MAX)
    segment_index: int = Field(ge=0)
    quote: str = Field(min_length=1, max_length=GROUNDING_QUOTE_MAX)
    part: PartSpec

    @model_validator(mode="after")
    def check_single_leaf_part(self) -> Self:
        """Require one leaf choice part without sub-parts.

        Returns:
            The validated card draft.

        Raises:
            ValueError: The part has sub-parts or uses an unsupported answer type.
        """
        if self.part.sub_parts or self.part.answer_type not in LECTURE_CARD_ANSWER_TYPES:
            raise ValueError(messages.LECTURE_CARD_PART_SHAPE)
        return self


class PracticeCardsDraft(BaseModel):
    """The set of grounded practice cards generated for one lecture."""

    model_config = FORBID

    cards: list[PracticeCardDraft] = Field(min_length=1, max_length=LECTURE_CARDS_MAX)


class LectureTaskDraft(BaseModel):
    """One actionable task or deadline extracted from a lecture transcript."""

    model_config = FORBID

    title: str = Field(min_length=1, max_length=TASK_TITLE_MAX)
    kind: TaskKind = TaskKind.OTHER
    due_at: NaiveDatetime | None = None
    weight_pct: int | None = Field(default=None, ge=0, le=TASK_WEIGHT_PCT_MAX)
    segment_index: int = Field(ge=0)
    quote: str = Field(min_length=1, max_length=GROUNDING_QUOTE_MAX)


class LectureTasksDraft(BaseModel):
    """All grounded tasks and deadlines extracted from one lecture."""

    model_config = FORBID

    tasks: list[LectureTaskDraft] = Field(default_factory=list, max_length=LECTURE_TASKS_MAX)


class RadarTopicHint(BaseModel):
    """Course-level exam emphasis aggregated from radar hits, fed into mock exam generation."""

    model_config = FORBID

    topic: str = Field(min_length=1, max_length=TOPIC_MAX)
    hit_count: int = Field(ge=1)
    weight: float = Field(gt=0, le=1.0, allow_inf_nan=False)
    quotes: list[RadarQuote] = Field(default_factory=list, max_length=RADAR_TOPIC_QUOTES_MAX)
