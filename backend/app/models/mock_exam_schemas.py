"""Mock exam request and response schemas, and the builders that strip keys before an answer.

Developer note: every question part leaves the API through ``public_part`` until its attempt is
submitted. The keys, model solutions and rubrics reach the student only inside
``QuestionGradeResult.part_results``, after the answers are stored.
"""

from datetime import datetime
from typing import Self

from kitzur_contracts.limits import MAX_ANSWERS
from kitzur_contracts.mock_exams import ExamWarning
from kitzur_contracts.questions import ChoiceMode, PartPublic, choice_mode, public_part
from kitzur_contracts.stimuli import Stimulus, duplicates
from pydantic import Field, model_validator
from sqlmodel import SQLModel

from app import messages
from app.models.attempt import PartAnswer, RubricAnswer, SubmitAnswer
from app.models.common import STRICT, saved_id
from app.models.mock_exam import (
    MOCK_EXAM_TITLE_MAX,
    ExamAttemptStatus,
    MockExam,
    MockExamAttempt,
    MockExamQuestion,
    QuestionGradeResult,
    TopicScore,
)


class MockExamGenerate(SQLModel):
    """POST /courses/{id}/mock-exams/generate body: an optional custom title."""

    model_config = STRICT

    title: str | None = Field(default=None, min_length=1, max_length=MOCK_EXAM_TITLE_MAX)


class MockExamSummary(SQLModel):
    """A mock exam in its course's list, with its attempt history in numbers."""

    id: int
    course_id: int
    title: str
    duration_minutes: int
    total_points: float
    cap_points: float
    question_count: int
    warning_count: int
    attempt_count: int
    best_capped_points: float | None
    active_attempt_id: int | None
    created_at: datetime


class MockExamQuestionPublic(SQLModel):
    """A question as shown while taking the exam: no key, explanation, solution or rubric.

    ``stimuli`` are the question's own; ``shared_stimuli`` are those of the earlier question it
    builds on (empty when it builds on none).
    """

    id: int
    position: int
    template_question_id: str
    prompt: str
    topic: str
    choose_k: int | None
    choice_mode: ChoiceMode
    shared_stimulus_from_id: int | None
    shared_stimulus_from_position: int | None
    points: float
    stimuli: list[Stimulus]
    shared_stimuli: list[Stimulus]
    parts: list[PartPublic]


class MockExamPublic(SQLModel):
    """A whole mock exam as shown while taking it, keys stripped."""

    id: int
    course_id: int
    template_id: int | None
    title: str
    duration_minutes: int
    total_points: float
    cap_points: float
    rules: list[str]
    warnings: list[ExamWarning]
    created_at: datetime
    questions: list[MockExamQuestionPublic]


class MockExamAttemptSummary(SQLModel):
    """An attempt in its exam's list."""

    id: int
    mock_exam_id: int
    status: ExamAttemptStatus
    started_at: datetime
    submitted_at: datetime | None
    earned_points: float | None
    capped_points: float | None
    max_points: float


class MockExamAttemptDetail(MockExamAttemptSummary):
    """An attempt with its exam; answers, results and topic scores appear once submitted."""

    exam: MockExamPublic
    answers: dict[int, list[PartAnswer]]
    question_results: list[QuestionGradeResult]
    topic_scores: list[TopicScore]


class MockExamSubmitBody(SQLModel):
    """POST /mock-exam-attempts/{id}/submit body: choice and final answers per question id.

    A question or part left out scores 0. Rubric parts are ticked after the result is shown.
    """

    model_config = STRICT

    answers: dict[int, list[SubmitAnswer]] = Field(default_factory=dict, max_length=MAX_ANSWERS)

    @model_validator(mode="after")
    def parts_answered_once(self) -> Self:
        """Reject two answers to the same part of one question.

        Returns:
            The validated body.

        Raises:
            ValueError: A part id repeats within a question.
        """
        for answers in self.answers.values():
            repeated = duplicates(answer.part_id for answer in answers)
            if repeated:
                raise ValueError(messages.DUPLICATE_ANSWERS.format(ids=", ".join(repeated)))
        return self


class MockExamRubricBody(SQLModel):
    """PATCH /mock-exam-attempts/{id}/rubric body: one question's ticked rubric items."""

    model_config = STRICT

    question_id: int = Field(ge=1)
    rubric: list[RubricAnswer] = Field(min_length=1, max_length=MAX_ANSWERS)

    @model_validator(mode="after")
    def parts_ticked_once(self) -> Self:
        """Reject two tick lists for the same part.

        Returns:
            The validated body.

        Raises:
            ValueError: A part id repeats.
        """
        repeated = duplicates(answer.part_id for answer in self.rubric)
        if repeated:
            raise ValueError(messages.DUPLICATE_ANSWERS.format(ids=", ".join(repeated)))
        return self


def question_public(
    question: MockExamQuestion, by_id: dict[int, MockExamQuestion]
) -> MockExamQuestionPublic:
    """Build a question's public view, resolving the stimuli it shares.

    Args:
        question: Stored question, with keys.
        by_id: Every question of the same exam, by id.

    Returns:
        The question without any key.
    """
    source = question.shared_stimulus_from_id
    parent = None if source is None else by_id.get(source)
    return MockExamQuestionPublic(
        id=saved_id(question.id, "mock exam question"),
        position=question.position,
        template_question_id=question.template_question_id,
        prompt=question.prompt,
        topic=question.topic,
        choose_k=question.choose_k,
        choice_mode=choice_mode(question.choose_k),
        shared_stimulus_from_id=question.shared_stimulus_from_id,
        shared_stimulus_from_position=None if parent is None else parent.position,
        points=question.points,
        stimuli=question.stimuli,
        shared_stimuli=[] if parent is None else parent.stimuli,
        parts=[public_part(part) for part in question.parts],
    )


def exam_public(exam: MockExam, questions: list[MockExamQuestion]) -> MockExamPublic:
    """Build a whole exam's public view.

    Args:
        exam: Stored exam.
        questions: Its questions, in position order.

    Returns:
        The exam with every key stripped.
    """
    by_id = {saved_id(q.id, "mock exam question"): q for q in questions}
    return MockExamPublic(
        id=saved_id(exam.id, "mock exam"),
        course_id=exam.course_id,
        template_id=exam.template_id,
        title=exam.title,
        duration_minutes=exam.duration_minutes,
        total_points=exam.total_points,
        cap_points=exam.cap_points,
        rules=exam.rules,
        warnings=exam.warnings,
        created_at=exam.created_at,
        questions=[question_public(q, by_id) for q in questions],
    )


def attempt_summary(attempt: MockExamAttempt) -> MockExamAttemptSummary:
    """Build an attempt's list entry.

    Args:
        attempt: Stored attempt.

    Returns:
        Its status and score.
    """
    return MockExamAttemptSummary(
        id=saved_id(attempt.id, "mock exam attempt"),
        mock_exam_id=attempt.mock_exam_id,
        status=attempt.status,
        started_at=attempt.started_at,
        submitted_at=attempt.submitted_at,
        earned_points=attempt.earned_points,
        capped_points=attempt.capped_points,
        max_points=attempt.max_points,
    )


def attempt_detail(attempt: MockExamAttempt, exam: MockExamPublic) -> MockExamAttemptDetail:
    """Build an attempt's full view: results only once it is submitted.

    Args:
        attempt: Stored attempt.
        exam: Its exam's public view.

    Returns:
        The attempt; while in progress its answers, results and topic scores are empty.
    """
    submitted = attempt.status == ExamAttemptStatus.SUBMITTED
    return MockExamAttemptDetail(
        **attempt_summary(attempt).model_dump(),
        exam=exam,
        answers=attempt.answers if submitted else {},
        question_results=attempt.question_results if submitted else [],
        topic_scores=attempt.topic_scores if submitted else [],
    )
