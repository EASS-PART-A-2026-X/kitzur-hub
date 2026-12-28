"""Mock exam tables (stage 3.8a): a generated exam, its questions and timed attempts at it.

A mock exam is generated once from a confirmed template and then taken any number of times.
Questions reuse the practice question model (``PartSpec`` and ``Stimulus``) and attempts are
graded by ``app.grading``, so an exam answer is checked exactly like a practice answer.
"""

from datetime import datetime
from enum import StrEnum
from typing import Annotated

from kitzur_contracts.limits import QUESTION_PROMPT_MAX, SHORT_ID_MAX, TOPIC_MAX
from kitzur_contracts.mock_exams import ExamWarning
from kitzur_contracts.questions import PartSpec
from kitzur_contracts.stimuli import FORBID, Stimulus
from pydantic import BaseModel, BeforeValidator, FiniteFloat, TypeAdapter
from sqlalchemy import Column, UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.attempt import PartAnswer, PartResult
from app.models.common import DemoFlag, JsonObject, TypedJson, UTCDateTime
from app.models.question import STIMULI

# Long enough for a custom name, short enough for a card title.
MOCK_EXAM_TITLE_MAX = 120
# Until 2026-12-24 a container that lost a sub-part stored its points rounded to this many digits.
OLD_POINTS_DIGITS = 2


class ExamAttemptStatus(StrEnum):
    """An attempt is taken, then submitted once; only a submitted attempt has a score."""

    IN_PROGRESS = "in_progress"
    SUBMITTED = "submitted"


class TopicScore(BaseModel):
    """Points earned and possible on one topic, over the questions that teach it."""

    model_config = FORBID

    topic: str
    earned_points: FiniteFloat
    max_points: FiniteFloat


class QuestionGradeResult(BaseModel):
    """How one question of a submitted attempt was graded, revealing every part's key."""

    model_config = FORBID

    question_id: int
    position: int
    topic: str
    correct: bool
    earned_points: FiniteFloat
    max_points: FiniteFloat
    part_results: list[PartResult]


class _StoredPoints(BaseModel):
    """The points of a stored part and its sub-parts; every other field is ignored."""

    points: FiniteFloat
    sub_parts: list[_StoredPoints] = Field(default_factory=list)


def _restore_container_points(stored: list[JsonObject]) -> list[JsonObject]:
    """Give a container saved with rounded points the exact sum of its sub-parts.

    Developer note: ``PartSpec`` rejects a container whose points are not that sum, so an old
    exam with sub-parts of 3.333 points could not be read at all. Only the exact old rounding is
    repaired; any other mismatch still fails, and new requests never pass through here.
    """
    restored: list[JsonObject] = []
    for part in stored:
        points = _StoredPoints.model_validate(part)
        total = sum(sub.points for sub in points.sub_parts)
        rounded = bool(points.sub_parts) and points.points == round(total, OLD_POINTS_DIGITS)
        restored.append({**part, "points": total} if rounded else part)
    return restored


EXAM_PARTS = TypeAdapter(Annotated[list[PartSpec], BeforeValidator(_restore_container_points)])
RULES = TypeAdapter(list[str])
WARNINGS = TypeAdapter(list[ExamWarning])
ANSWERS_BY_QUESTION = TypeAdapter(dict[int, list[PartAnswer]])
QUESTION_RESULTS = TypeAdapter(list[QuestionGradeResult])
TOPIC_SCORES = TypeAdapter(list[TopicScore])


class MockExam(DemoFlag, table=True):
    """A generated exam: the template's frame (duration, cap, rules) and what changed from it.

    ``total_points`` and ``cap_points`` are recomputed from the questions that survived
    verification, so a partial exam never promises points it cannot give.
    """

    id: int | None = Field(default=None, primary_key=True)
    course_id: int = Field(foreign_key="course.id", index=True, ondelete="CASCADE")
    template_id: int | None = Field(
        default=None, foreign_key="examtemplate.id", ondelete="SET NULL"
    )
    title: str = Field(max_length=MOCK_EXAM_TITLE_MAX)
    duration_minutes: int
    total_points: FiniteFloat
    cap_points: FiniteFloat
    rules: list[str] = Field(sa_column=Column(TypedJson(RULES), nullable=False))
    warnings: list[ExamWarning] = Field(sa_column=Column(TypedJson(WARNINGS), nullable=False))
    created_at: datetime = Field(sa_type=UTCDateTime)


class MockExamQuestion(SQLModel, table=True):
    """One verified question of a mock exam, numbered from 1 in template order.

    ``shared_stimulus_from_id`` points at the earlier question of the same exam whose stimuli
    this one reuses. Parts hold their keys; the API strips them until an attempt is submitted.
    """

    __table_args__ = (UniqueConstraint("mock_exam_id", "position"),)

    id: int | None = Field(default=None, primary_key=True)
    mock_exam_id: int = Field(foreign_key="mockexam.id", index=True, ondelete="CASCADE")
    position: int = Field(ge=1)
    template_question_id: str = Field(min_length=1, max_length=SHORT_ID_MAX)
    prompt: str = Field(max_length=QUESTION_PROMPT_MAX)
    topic: str = Field(max_length=TOPIC_MAX)
    choose_k: int | None = Field(default=None, ge=1)
    shared_stimulus_from_id: int | None = Field(
        default=None, foreign_key="mockexamquestion.id", ondelete="SET NULL"
    )
    points: FiniteFloat = Field(gt=0)
    stimuli: list[Stimulus] = Field(sa_column=Column(TypedJson(STIMULI), nullable=False))
    parts: list[PartSpec] = Field(sa_column=Column(TypedJson(EXAM_PARTS), nullable=False))


class MockExamAttempt(SQLModel, table=True):
    """One sitting of a mock exam: started on the server, then submitted and graded once.

    ``answers`` and ``question_results`` are keyed by and name ``MockExamQuestion`` ids.
    ``max_points`` is the exam's cap, the most the capped score can reach.
    """

    id: int | None = Field(default=None, primary_key=True)
    mock_exam_id: int = Field(foreign_key="mockexam.id", index=True, ondelete="CASCADE")
    status: ExamAttemptStatus = ExamAttemptStatus.IN_PROGRESS
    started_at: datetime = Field(sa_type=UTCDateTime)
    submitted_at: datetime | None = Field(default=None, sa_type=UTCDateTime)
    answers: dict[int, list[PartAnswer]] = Field(
        default_factory=dict, sa_column=Column(TypedJson(ANSWERS_BY_QUESTION), nullable=False)
    )
    question_results: list[QuestionGradeResult] = Field(
        default_factory=list, sa_column=Column(TypedJson(QUESTION_RESULTS), nullable=False)
    )
    earned_points: FiniteFloat | None = Field(default=None, ge=0)
    capped_points: FiniteFloat | None = Field(default=None, ge=0)
    max_points: FiniteFloat = Field(ge=0)
    topic_scores: list[TopicScore] = Field(
        default_factory=list, sa_column=Column(TypedJson(TOPIC_SCORES), nullable=False)
    )
