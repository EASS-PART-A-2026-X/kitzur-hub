"""The backend to AI service contract of mock exam generation: request bodies and stream events."""

from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from kitzur_contracts import messages
from kitzur_contracts.ai_stream import Failed, Progress, Started, ValidatorRetry
from kitzur_contracts.lecture_analysis import RadarTopicHint
from kitzur_contracts.limits import (
    COURSE_NAME_MAX,
    LECTURE_TITLE_MAX,
    MAX_ANSWERS,
    MAX_PARTS,
    MAX_SEGMENTS,
    PAST_EXAM_EXCERPT_MAX,
    QUESTION_PROMPT_MAX,
    RADAR_TOPIC_HINTS_MAX,
    RETRY_FEEDBACK_MAX,
    SEGMENT_TEXT_MAX,
    SEGMENT_TIME_MAX,
    SOLVE_STIMULI_MAX,
)
from kitzur_contracts.mock_exams import GeneratedQuestionDraft, SolvePartsDraft
from kitzur_contracts.questions import AnswerType, PartPublic
from kitzur_contracts.stimuli import FORBID, ShortId, Stimulus, require_unique
from kitzur_contracts.templates import TemplateQuestion

# The answer types an independent solver answers; rubric parts are graded by the student.
SOLVABLE_TYPES = frozenset({AnswerType.CHOICE, AnswerType.FINAL})


class ExamExcerpt(BaseModel):
    """One retrieved lecture excerpt a generated part may ground its quote in."""

    model_config = FORBID

    lecture_id: int = Field(ge=1)
    lecture_title: str = Field(min_length=1, max_length=LECTURE_TITLE_MAX)
    segment_index: int = Field(ge=0)
    timestamp: str = Field(min_length=1, max_length=SEGMENT_TIME_MAX)
    text: str = Field(min_length=1, max_length=SEGMENT_TEXT_MAX)


class ParentQuestionContext(BaseModel):
    """The verified question a shared question builds on: its scenario and stimuli.

    ``stimuli`` include the ones that question shares itself, so they follow the solver's limit.
    """

    model_config = FORBID

    template_question_id: ShortId
    prompt: str = Field(min_length=1, max_length=QUESTION_PROMPT_MAX)
    stimuli: list[Stimulus] = Field(default_factory=list, max_length=SOLVE_STIMULI_MAX)


class GenerateQuestionRequest(BaseModel):
    """Everything the AI needs to write one question of a mock exam."""

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    template_question: TemplateQuestion
    parent_context: ParentQuestionContext | None = None
    excerpts: list[ExamExcerpt] = Field(default_factory=list, max_length=MAX_SEGMENTS)
    past_exam_excerpt: str | None = Field(
        default=None, min_length=1, max_length=PAST_EXAM_EXCERPT_MAX
    )
    radar_hints: list[RadarTopicHint] = Field(
        default_factory=list, max_length=RADAR_TOPIC_HINTS_MAX
    )
    retry_feedback: str | None = Field(default=None, min_length=1, max_length=RETRY_FEEDBACK_MAX)


class GenerateQuestionResult(BaseModel):
    """The validated question draft. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    draft: GeneratedQuestionDraft


GenerateQuestionStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | GenerateQuestionResult | Failed,
    Field(discriminator="type"),
]


class SolvePartsRequest(BaseModel):
    """A question without its keys, and the parts an independent solver must answer.

    ``parent_prompt`` is the stem of the question this one builds on: its scenario may hold data.
    """

    model_config = FORBID

    course_name: str = Field(min_length=1, max_length=COURSE_NAME_MAX)
    parent_prompt: str | None = Field(default=None, min_length=1, max_length=QUESTION_PROMPT_MAX)
    prompt: str = Field(min_length=1, max_length=QUESTION_PROMPT_MAX)
    stimuli: list[Stimulus] = Field(default_factory=list, max_length=SOLVE_STIMULI_MAX)
    parts: list[PartPublic] = Field(min_length=1, max_length=MAX_PARTS)
    target_part_ids: list[ShortId] = Field(min_length=1, max_length=MAX_ANSWERS)

    @model_validator(mode="after")
    def check_targets(self) -> Self:
        """Check the part tree and that every target is a choice or final leaf part.

        Developer note: ``PartPublic`` carries no answer-shape checks of its own, so a request
        built by hand could name a container or a rubric part the solver has no answer type for.

        Returns:
            The validated request.

        Raises:
            ValueError: Parts nest too deep or repeat an id, or a target is not solvable.
        """
        if any(sub.sub_parts for part in self.parts for sub in part.sub_parts):
            raise ValueError(messages.SUB_PART_DEPTH)
        tree = [item for part in self.parts for item in (part, *part.sub_parts)]
        require_unique((item.id for item in tree), "Part")
        require_unique(self.target_part_ids, "Target part")
        unknown = sorted(set(self.target_part_ids) - {item.id for item in tree})
        if unknown:
            raise ValueError(
                messages.TARGET_PARTS_UNKNOWN.format(ids=messages.LIST_SEPARATOR.join(unknown))
            )
        solvable = {
            leaf.id
            for part in self.parts
            for leaf in (part.sub_parts or [part])
            if leaf.answer_type in SOLVABLE_TYPES
        }
        unsolvable = sorted(set(self.target_part_ids) - solvable)
        if unsolvable:
            raise ValueError(
                messages.TARGET_PARTS_NOT_SOLVABLE.format(
                    ids=messages.LIST_SEPARATOR.join(unsolvable)
                )
            )
        return self


class SolvePartsResult(BaseModel):
    """The independent solver's answers. Always the last event of a successful stream."""

    model_config = FORBID

    type: Literal["result"] = "result"
    solution: SolvePartsDraft


SolvePartsStreamEvent = Annotated[
    Started | Progress | ValidatorRetry | SolvePartsResult | Failed, Field(discriminator="type")
]
