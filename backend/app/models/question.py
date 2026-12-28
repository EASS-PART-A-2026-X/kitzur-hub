"""Practice question table and schemas (question model v2: stimuli, parts and sub-parts)."""

from typing import Self

from kitzur_contracts.enums import QuestionSource
from kitzur_contracts.limits import (
    MAX_PARTS,
    MAX_STIMULI,
    PRACTICE_GENERATE_MAX,
    QUESTION_PROMPT_MAX,
    SOURCE_QUOTE_MAX,
    TOPIC_MAX,
)
from kitzur_contracts.questions import (
    AnswerType,
    ChoiceMode,
    PartPublic,
    PartSpec,
    check_refs,
    check_structure,
    choice_mode,
    public_part,
)
from kitzur_contracts.stimuli import Stimulus
from pydantic import FiniteFloat, TypeAdapter, model_validator
from sqlalchemy import Column
from sqlmodel import AutoString, Field, Relationship, SQLModel

from app.models.attempt import Attempt
from app.models.common import STRICT, DemoFlag, RowId, TypedJson

STIMULI = TypeAdapter(list[Stimulus])
PARTS = TypeAdapter(list[PartSpec])
# Longest QuestionSource value plus room to grow without a migration.
QUESTION_SOURCE_LENGTH = 40


class QuestionBase(SQLModel):
    """Fields every question has.

    ``prompt`` is the stem shown above the parts. ``choose_k`` set means only the best k
    top-level parts count (the exam's "choose 2 of 3"). ``shared_stimulus_from_id`` points at
    an earlier question of the same course whose stimuli this one reuses.
    """

    prompt: str = Field(min_length=1, max_length=QUESTION_PROMPT_MAX)
    lecture_id: RowId | None = None
    topic: str | None = Field(default=None, min_length=1, max_length=TOPIC_MAX)
    choose_k: int | None = Field(default=None, ge=1)
    shared_stimulus_from_id: RowId | None = None


class Question(QuestionBase, DemoFlag, table=True):
    """A practice question with its stimuli, parts and answer keys.

    ``lecture_id`` is optional because course-level questions (for example from past exams)
    belong to no single lecture. ``points`` is computed from the parts when the row is made.
    """

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    lecture_id: int | None = Field(
        default=None, foreign_key="lecture.id", index=True, ondelete="CASCADE"
    )
    shared_stimulus_from_id: int | None = Field(
        default=None, foreign_key="question.id", ondelete="SET NULL"
    )
    points: FiniteFloat = Field(gt=0)
    stimuli: list[Stimulus] = Field(sa_column=Column(TypedJson(STIMULI), nullable=False))
    parts: list[PartSpec] = Field(sa_column=Column(TypedJson(PARTS), nullable=False))
    source_quote: str | None = Field(default=None, max_length=SOURCE_QUOTE_MAX)
    # Set by the server only: a lecture re-run replaces its own cards and nothing else.
    source: QuestionSource = Field(
        default=QuestionSource.MANUAL, sa_type=AutoString(length=QUESTION_SOURCE_LENGTH)
    )
    attempts: list[Attempt] = Relationship(cascade_delete=True)


class QuestionCreate(QuestionBase):
    """POST /courses/{id}/questions body.

    Parts carry their keys; the server checks the shape of every part and that stimulus
    references resolve (shared stimuli are checked by the route, which can read the database).
    """

    model_config = STRICT

    stimuli: list[Stimulus] = Field(default_factory=list, max_length=MAX_STIMULI)
    parts: list[PartSpec] = Field(min_length=1, max_length=MAX_PARTS)
    source_quote: str | None = Field(default=None, min_length=1, max_length=SOURCE_QUOTE_MAX)

    @model_validator(mode="after")
    def check_question(self) -> Self:
        """Enforce the question-wide rules.

        Returns:
            The validated body.

        Raises:
            ValueError: Ids repeat, ``choose_k`` is out of range, or a reference is unknown.
        """
        check_structure(self.parts, [stimulus.id for stimulus in self.stimuli], self.choose_k)
        if self.shared_stimulus_from_id is None:
            check_refs(self.parts, {stimulus.id for stimulus in self.stimuli})
        return self


class GeneratePracticeCreate(SQLModel):
    """POST /courses/{id}/practice/generate body: no lecture means the newest with a transcript."""

    model_config = STRICT

    lecture_id: RowId | None = None
    count: int = Field(ge=1, le=PRACTICE_GENERATE_MAX)


class QuestionOut(QuestionBase):
    """Fields both responses share."""

    id: int
    course_id: int
    points: FiniteFloat
    choice_mode: ChoiceMode
    source: QuestionSource
    attempt_count: int = 0


class QuestionPublic(QuestionOut):
    """Question as shown while practising.

    Choice and final keys and explanations are left out of every part: the server grades the
    attempt and reveals them in the result. ``stimuli`` already includes any shared stimuli.
    """

    stimuli: list[Stimulus]
    parts: list[PartPublic]


class QuestionDetail(QuestionOut):
    """Question with its keys, for review and editing. ``stimuli`` are its own only."""

    stimuli: list[Stimulus]
    parts: list[PartSpec]
    source_quote: str | None


def _common(question: Question, attempt_count: int) -> dict[str, object]:
    """Fields both responses copy from the row."""
    return {
        "id": question.id,
        "course_id": question.course_id,
        "lecture_id": question.lecture_id,
        "prompt": question.prompt,
        "topic": question.topic,
        "choose_k": question.choose_k,
        "shared_stimulus_from_id": question.shared_stimulus_from_id,
        "points": question.points,
        "choice_mode": choice_mode(question.choose_k),
        "source": question.source,
        "attempt_count": attempt_count,
    }


def to_detail(question: Question, attempt_count: int) -> QuestionDetail:
    """Build the full response, keys included.

    Args:
        question: Stored question.
        attempt_count: How many attempts it has.

    Returns:
        The detail response.
    """
    return QuestionDetail(
        **_common(question, attempt_count),
        stimuli=question.stimuli,
        parts=question.parts,
        source_quote=question.source_quote,
    )


def to_public(question: Question, attempt_count: int, shared: list[Stimulus]) -> QuestionPublic:
    """Build the practice response: shared stimuli first, then the question's own, no keys.

    Args:
        question: Stored question.
        attempt_count: How many attempts it has.
        shared: Stimuli of the question this one shares from (empty when none).

    Returns:
        The public response.
    """
    return QuestionPublic(
        **_common(question, attempt_count),
        stimuli=[*shared, *question.stimuli],
        parts=[public_part(part) for part in question.parts],
    )


class PracticeSummary(SQLModel):
    """Practice totals for a course."""

    questions: int
    attempted_questions: int
    attempts: int
    correct_attempts: int
    accuracy: FiniteFloat | None


class PracticeLectureCount(SQLModel):
    """How many practice questions one lecture has (``lecture_id`` null: linked to no lecture)."""

    lecture_id: int | None
    questions: int
    # A question with parts of two types counts under both, as the practice filter does.
    answer_types: dict[AnswerType, int]
