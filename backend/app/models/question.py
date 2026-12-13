"""Practice question and attempt tables and schemas."""

from datetime import datetime
from enum import StrEnum
from typing import Self

from pydantic import model_validator
from sqlalchemy import JSON, Column
from sqlmodel import Field, Relationship, SQLModel

from app.models.common import STRICT

# Field limits, shared by Base and Update: a prompt fits on a card, an answer in a short paragraph.
PROMPT_MAX = 500
ANSWER_MAX = 1500
SOURCE_QUOTE_MAX = 300
OPTION_MAX = 300


class QuestionType(StrEnum):
    """Practice question format."""

    MCQ = "mcq"
    FLASHCARD = "flashcard"


MCQ_OPTIONS = 4


class QuestionBase(SQLModel):
    """Fields every question has."""

    type: QuestionType
    prompt: str = Field(min_length=1, max_length=PROMPT_MAX)
    lecture_id: int | None = None


class Question(QuestionBase, table=True):
    """A practice question: multiple choice (4 options) or a flashcard.

    ``lecture_id`` is optional because EX3 also creates course-level questions
    (for example from past exams) that belong to no single lecture.
    """

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    lecture_id: int | None = Field(
        default=None, foreign_key="lecture.id", index=True, ondelete="CASCADE"
    )
    options: list[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    correct_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    answer: str | None = Field(default=None, max_length=ANSWER_MAX)
    explanation: str | None = Field(default=None, max_length=ANSWER_MAX)
    source_quote: str | None = Field(default=None, max_length=SOURCE_QUOTE_MAX)
    attempts: list["Attempt"] = Relationship(cascade_delete=True)


class QuestionCreate(QuestionBase):
    """POST /courses/{id}/questions body.

    Multiple choice needs exactly 4 distinct options and ``correct_index``;
    a flashcard needs ``answer`` and no options.
    """

    model_config = STRICT

    options: list[str] = Field(default_factory=list, max_length=MCQ_OPTIONS)
    correct_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    answer: str | None = Field(default=None, min_length=1, max_length=ANSWER_MAX)
    explanation: str | None = Field(default=None, min_length=1, max_length=ANSWER_MAX)
    source_quote: str | None = Field(default=None, min_length=1, max_length=SOURCE_QUOTE_MAX)

    @model_validator(mode="after")
    def check_shape(self) -> Self:
        """Enforce the fields each question type needs.

        Returns:
            The validated model.

        Raises:
            ValueError: If the fields do not match the question type.
        """
        if self.type is QuestionType.MCQ:
            cleaned = [option.strip() for option in self.options]
            if len(cleaned) != MCQ_OPTIONS or not all(cleaned):
                raise ValueError(f"multiple choice needs exactly {MCQ_OPTIONS} non-empty options")
            if any(len(option) > OPTION_MAX for option in cleaned):
                raise ValueError(f"options are limited to {OPTION_MAX} characters")
            if len(set(cleaned)) != MCQ_OPTIONS:
                raise ValueError("options must be distinct")
            if self.correct_index is None:
                raise ValueError("multiple choice needs correct_index")
            self.options = cleaned
        else:
            if self.options or self.correct_index is not None:
                raise ValueError("a flashcard has no options or correct_index")
            if self.answer is None:
                raise ValueError("a flashcard needs an answer")
        return self


class QuestionPublic(QuestionBase):
    """Question as shown while practising.

    The correct option and explanation of a multiple choice question are left
    out: the server grades the attempt and reveals them in the result. A
    flashcard's answer is included because the student flips the card and
    grades themselves.
    """

    id: int
    course_id: int
    options: list[str]
    answer: str | None
    attempt_count: int = 0


class QuestionDetail(QuestionPublic):
    """Question with everything, for review and editing."""

    correct_index: int | None
    explanation: str | None
    source_quote: str | None


class Attempt(SQLModel, table=True):
    """One answer to one question."""

    id: int | None = Field(default=None, primary_key=True)
    question_id: int = Field(foreign_key="question.id", index=True, ondelete="CASCADE")
    correct: bool
    chosen_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    answered_at: datetime


class AttemptCreate(SQLModel):
    """POST /questions/{id}/attempts body.

    Send ``chosen_index`` for multiple choice, or ``knew`` (self-graded) for a
    flashcard. The endpoint checks that the right one was sent.
    """

    model_config = STRICT

    chosen_index: int | None = Field(default=None, ge=0, lt=MCQ_OPTIONS)
    knew: bool | None = None


class AttemptResult(SQLModel):
    """Graded attempt, revealing the solution."""

    id: int
    question_id: int
    correct: bool
    correct_index: int | None
    explanation: str | None
    answer: str | None


class PracticeSummary(SQLModel):
    """Practice totals for a course."""

    questions: int
    attempted_questions: int
    attempts: int
    correct_attempts: int
    accuracy: float | None
