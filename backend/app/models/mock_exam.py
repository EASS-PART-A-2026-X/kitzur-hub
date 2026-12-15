"""Mock exam tables (stage 3.8a): a generated exam, its questions and timed attempts at it.

A mock exam is generated once from a confirmed template and then taken any number of times.
Questions reuse the practice question model (``PartSpec`` and ``Stimulus``) and attempts are
graded by ``app.grading``, so an exam answer is checked exactly like a practice answer.
"""

from datetime import datetime
from enum import StrEnum

from kitzur_contracts.limits import QUESTION_PROMPT_MAX, SHORT_ID_MAX, TOPIC_MAX
from kitzur_contracts.mock_exams import ExamWarning
from kitzur_contracts.questions import PartSpec
from kitzur_contracts.stimuli import FORBID, Stimulus
from pydantic import BaseModel, FiniteFloat, TypeAdapter
from sqlalchemy import Column, UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.attempt import PartAnswer, PartResult
from app.models.common import TypedJson, UTCDateTime
from app.models.question import PARTS, STIMULI

# Long enough for a custom name, short enough for a card title.
MOCK_EXAM_TITLE_MAX = 120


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


RULES = TypeAdapter(list[str])
WARNINGS = TypeAdapter(list[ExamWarning])
ANSWERS_BY_QUESTION = TypeAdapter(dict[int, list[PartAnswer]])
QUESTION_RESULTS = TypeAdapter(list[QuestionGradeResult])
TOPIC_SCORES = TypeAdapter(list[TopicScore])


class MockExam(SQLModel, table=True):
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
    total_points: float
    cap_points: float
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
    points: float = Field(gt=0)
    stimuli: list[Stimulus] = Field(sa_column=Column(TypedJson(STIMULI), nullable=False))
    parts: list[PartSpec] = Field(sa_column=Column(TypedJson(PARTS), nullable=False))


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
    earned_points: float | None = Field(default=None, ge=0)
    capped_points: float | None = Field(default=None, ge=0)
    max_points: float = Field(ge=0)
    topic_scores: list[TopicScore] = Field(
        default_factory=list, sa_column=Column(TypedJson(TOPIC_SCORES), nullable=False)
    )
