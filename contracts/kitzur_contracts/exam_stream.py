"""The backend to AI service contract of mock exam generation: request bodies and stream events."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts.ai_stream import Failed, Progress, Started, ValidatorRetry
from kitzur_contracts.limits import (
    LECTURE_TITLE_MAX,
    MAX_ANSWERS,
    MAX_PARTS,
    MAX_SEGMENTS,
    MAX_STIMULI,
    PAST_EXAM_EXCERPT_MAX,
    QUESTION_PROMPT_MAX,
    RETRY_FEEDBACK_MAX,
    SEGMENT_TEXT_MAX,
    SEGMENT_TIME_MAX,
    SOLVE_STIMULI_MAX,
)
from kitzur_contracts.mock_exams import GeneratedQuestionDraft, SolvePartsDraft
from kitzur_contracts.questions import PartPublic
from kitzur_contracts.stimuli import FORBID, ShortId, Stimulus, require_unique
from kitzur_contracts.templates import TemplateQuestion


class ExamExcerpt(BaseModel):
    """One retrieved lecture excerpt a generated part may ground its quote in."""

    model_config = FORBID

    lecture_id: int = Field(ge=1)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    segment_index: int = Field(ge=0)
    timestamp: str = Field(min_length=1, max_length=SEGMENT_TIME_MAX)
    text: str = Field(min_length=1, max_length=SEGMENT_TEXT_MAX)


class ParentQuestionContext(BaseModel):
    """The verified question a shared question builds on: its scenario and stimuli."""

    model_config = FORBID

    template_question_id: ShortId
    prompt: str = Field(min_length=1, max_length=QUESTION_PROMPT_MAX)
    stimuli: list[Stimulus] = Field(default_factory=list, max_length=MAX_STIMULI)


class GenerateQuestionRequest(BaseModel):
    """Everything the AI needs to write one question of a mock exam."""

    model_config = FORBID

    course_name: str = Field(min_length=1)
    template_question: TemplateQuestion
    parent_context: ParentQuestionContext | None = None
    excerpts: list[ExamExcerpt] = Field(default_factory=list, max_length=MAX_SEGMENTS)
    past_exam_excerpt: str | None = Field(
        default=None, min_length=1, max_length=PAST_EXAM_EXCERPT_MAX
    )
    retry_feedback: str | None = Field(default=None, min_length=1, max_length=RETRY_FEEDBACK_MAX)


class GenerateQuestionResult(BaseModel):
    """The validated question draft. Always the last event of a successful stream."""

    type: Literal["result"] = "result"
    draft: GeneratedQuestionDraft


GenerateQuestionStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | GenerateQuestionResult | Failed,
    Field(discriminator="type"),
]


class SolvePartsRequest(BaseModel):
    """A question without its keys, and the parts an independent solver must answer."""

    model_config = FORBID

    course_name: str = Field(min_length=1)
    prompt: str = Field(min_length=1, max_length=QUESTION_PROMPT_MAX)
    stimuli: list[Stimulus] = Field(default_factory=list, max_length=SOLVE_STIMULI_MAX)
    parts: list[PartPublic] = Field(min_length=1, max_length=MAX_PARTS)
    target_part_ids: list[ShortId] = Field(min_length=1, max_length=MAX_ANSWERS)

    @model_validator(mode="after")
    def targets_once(self) -> Self:
        """Each target part is named once (``ValueError`` otherwise)."""
        require_unique(self.target_part_ids, "Target part")
        return self


class SolvePartsResult(BaseModel):
    """The independent solver's answers. Always the last event of a successful stream."""

    type: Literal["result"] = "result"
    solution: SolvePartsDraft


SolvePartsStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | SolvePartsResult | Failed, Field(discriminator="type")
]
