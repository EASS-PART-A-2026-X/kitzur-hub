"""Attempt table and the per-part answer and result schemas."""

from collections.abc import Iterable
from datetime import datetime
from typing import Annotated, Literal, Self

from kitzur_contracts.final_keys import FinalKey
from kitzur_contracts.limits import (
    CHOICE_OPTIONS_MAX,
    FINAL_ANSWER_MAX,
    MAX_ANSWERS,
    RUBRIC_ITEMS_MAX,
)
from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.questions import AnswerType, PartGrounding, RubricItem
from kitzur_contracts.stimuli import FORBID, ShortId, duplicates
from pydantic import BaseModel, FiniteFloat, TypeAdapter, model_validator
from sqlalchemy import Column
from sqlmodel import Field, SQLModel

from app import messages
from app.models.common import STRICT, TypedJson, UTCDateTime


class ChoiceAnswer(BaseModel):
    """The option the student picked."""

    model_config = FORBID

    answer_type: Literal[AnswerType.CHOICE]
    part_id: ShortId
    chosen_index: int = Field(ge=0, lt=CHOICE_OPTIONS_MAX)


class FinalAnswer(BaseModel):
    """The result the student typed, parsed by the part's final format when graded."""

    model_config = FORBID

    answer_type: Literal[AnswerType.FINAL]
    part_id: ShortId
    value: str = Field(min_length=1, max_length=FINAL_ANSWER_MAX)


class RubricAnswer(BaseModel):
    """The rubric items the student ticked after reading the model solution."""

    model_config = FORBID

    answer_type: Literal[AnswerType.RUBRIC]
    part_id: ShortId
    ticked: list[ShortId] = Field(default_factory=list, max_length=RUBRIC_ITEMS_MAX)


PartAnswer = Annotated[
    ChoiceAnswer | FinalAnswer | RubricAnswer, Field(discriminator="answer_type")
]
# What a student sends before submitting: rubric ticks come later, once the solution is shown.
SubmitAnswer = Annotated[ChoiceAnswer | FinalAnswer, Field(discriminator="answer_type")]


class PartResult(BaseModel):
    """How one leaf part was graded, revealing its key.

    ``counted`` is False for a part left out by the question's ``choose_k`` rule. A rubric part
    reveals its model solution and rubric here, so the student reads them only after submitting.
    """

    model_config = FORBID

    part_id: str
    answer_type: AnswerType
    answered: bool
    counted: bool
    correct: bool
    earned: FiniteFloat
    points: FiniteFloat
    correct_index: int | None = None
    final_key: FinalKey | None = None
    explanation: str | None = None
    model_solution: str | None = None
    rubric: list[RubricItem] = Field(default_factory=list)
    ticked: list[str] = Field(default_factory=list)
    grounding: PartGrounding | None = None


ANSWERS = TypeAdapter(list[PartAnswer])
RESULTS = TypeAdapter(list[PartResult])


class Attempt(SQLModel, table=True):
    """One graded answer to one question: what was sent, and the score per part."""

    id: int | None = Field(default=None, primary_key=True)
    question_id: int = Field(foreign_key="question.id", index=True, ondelete="CASCADE")
    correct: bool
    earned_points: FiniteFloat = Field(ge=0)
    max_points: FiniteFloat = Field(ge=0)
    answers: list[PartAnswer] = Field(sa_column=Column(TypedJson(ANSWERS), nullable=False))
    part_results: list[PartResult] = Field(sa_column=Column(TypedJson(RESULTS), nullable=False))
    answered_at: datetime = Field(sa_type=UTCDateTime)


def require_answered_once(answers: Iterable[ChoiceAnswer | FinalAnswer | RubricAnswer]) -> None:
    """Reject two answers to the same part.

    Args:
        answers: One question's answers or rubric ticks.

    Raises:
        ValueError: A part id repeats.
    """
    repeated = duplicates(answer.part_id for answer in answers)
    if repeated:
        raise ValueError(messages.DUPLICATE_ANSWERS.format(ids=LIST_SEPARATOR.join(repeated)))


class AttemptCreate(SQLModel):
    """POST /questions/{id}/attempts body: one answer per choice or final part answered.

    A part left out scores 0; under ``choose_k`` the student answers only the parts they chose.
    Rubric parts are not answered here: their ticks follow with ``AttemptRubricUpdate`` once the
    result has shown the model solution, so a question of rubric parts only sends no answers.
    """

    model_config = STRICT

    answers: list[SubmitAnswer] = Field(default_factory=list, max_length=MAX_ANSWERS)

    @model_validator(mode="after")
    def parts_answered_once(self) -> Self:
        """Reject two answers to the same part.

        Returns:
            The validated body.
        """
        require_answered_once(self.answers)
        return self


class AttemptRubricUpdate(SQLModel):
    """PATCH /attempts/{id}/rubric body: the items ticked per rubric part, after reading.

    Each listed part's ticks replace any saved before; parts not listed keep theirs.
    """

    model_config = STRICT

    rubric: list[RubricAnswer] = Field(min_length=1, max_length=MAX_ANSWERS)

    @model_validator(mode="after")
    def parts_ticked_once(self) -> Self:
        """Reject two tick lists for the same part.

        Returns:
            The validated body.
        """
        require_answered_once(self.rubric)
        return self


def with_ticks(answers: list[PartAnswer], rubric: list[RubricAnswer]) -> list[PartAnswer]:
    """Merge new rubric ticks into an attempt's stored answers.

    Args:
        answers: The answers stored so far.
        rubric: The ticks to save, one entry per rubric part.

    Returns:
        The answers, with each listed rubric part's ticks replaced.
    """
    updated = {answer.part_id for answer in rubric}
    return [*(a for a in answers if a.part_id not in updated), *rubric]


class AttemptResult(SQLModel):
    """Graded attempt: the score, and every part's result with its key revealed."""

    id: int
    question_id: int
    correct: bool
    earned_points: FiniteFloat
    max_points: FiniteFloat
    part_results: list[PartResult]
