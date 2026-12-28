"""Mock exam request and response schemas, and the builders that strip keys before an answer.

Developer note: every question part leaves the API through ``public_part`` until its attempt is
submitted. The keys, model solutions and rubrics reach the student only inside
``QuestionGradeResult.part_results``, after the answers are stored. A part's lecture quote may
state its answer, so it is hidden until then too.
"""

from datetime import datetime
from typing import Annotated, Self

from kitzur_contracts.limits import MAX_ANSWERS, TEMPLATE_QUESTIONS_MAX
from kitzur_contracts.mock_exams import ExamWarning
from kitzur_contracts.questions import ChoiceMode, PartPublic, choice_mode
from kitzur_contracts.stimuli import Stimulus
from pydantic import Field, FiniteFloat, model_validator
from sqlmodel import SQLModel

from app.mock_exams.grading import is_fully_graded
from app.mock_exams.visibility import shared_stimuli, visible_part
from app.models.attempt import PartAnswer, RubricAnswer, SubmitAnswer, require_answered_once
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
    total_points: FiniteFloat
    cap_points: FiniteFloat
    question_count: int
    warning_count: int
    attempt_count: int
    best_capped_points: FiniteFloat | None
    active_attempt_id: int | None
    created_at: datetime


class MockExamQuestionPublic(SQLModel):
    """A question as shown while taking the exam: no key, explanation, solution or rubric.

    ``stimuli`` are the question's own; ``shared_stimuli`` are those of the earlier question it
    builds on, with the ones that question shares itself (empty when it builds on none).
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
    points: FiniteFloat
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
    total_points: FiniteFloat
    cap_points: FiniteFloat
    rules: list[str]
    warnings: list[ExamWarning]
    created_at: datetime
    questions: list[MockExamQuestionPublic]


class MockExamAttemptSummary(SQLModel):
    """An attempt in its exam's list; ``fully_graded`` is False while its score may still rise."""

    id: int
    mock_exam_id: int
    status: ExamAttemptStatus
    started_at: datetime
    submitted_at: datetime | None
    earned_points: FiniteFloat | None
    capped_points: FiniteFloat | None
    max_points: FiniteFloat
    fully_graded: bool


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

    answers: dict[
        Annotated[int, Field(ge=1)],
        Annotated[list[SubmitAnswer], Field(max_length=MAX_ANSWERS)],
    ] = Field(default_factory=dict, max_length=TEMPLATE_QUESTIONS_MAX)

    @model_validator(mode="after")
    def parts_answered_once(self) -> Self:
        """Reject two answers to the same part of one question.

        Returns:
            The validated body.
        """
        for answers in self.answers.values():
            require_answered_once(answers)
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
        """
        require_answered_once(self.rubric)
        return self


def question_public(
    question: MockExamQuestion, by_id: dict[int, MockExamQuestion], *, reveal_quotes: bool
) -> MockExamQuestionPublic:
    """Build a question's public view, resolving the stimuli it shares.

    Args:
        question: Stored question, with keys.
        by_id: Every question of the same exam, by id.
        reveal_quotes: Whether the student has submitted and may read the lecture quotes.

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
        shared_stimuli=shared_stimuli(question, by_id),
        parts=[visible_part(part, reveal_quotes=reveal_quotes) for part in question.parts],
    )


def exam_public(
    exam: MockExam, questions: list[MockExamQuestion], *, reveal_quotes: bool = False
) -> MockExamPublic:
    """Build a whole exam's public view.

    Args:
        exam: Stored exam.
        questions: Its questions, in position order.
        reveal_quotes: Whether to keep the lecture quotes, for a submitted attempt.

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
        questions=[question_public(q, by_id, reveal_quotes=reveal_quotes) for q in questions],
    )


def attempt_summary(attempt: MockExamAttempt, exam: MockExamPublic) -> MockExamAttemptSummary:
    """Build an attempt's list entry.

    Args:
        attempt: Stored attempt.
        exam: Its exam's public view.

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
        fully_graded=is_fully_graded(attempt, exam.questions),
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
        **attempt_summary(attempt, exam).model_dump(),
        exam=exam,
        answers=attempt.answers if submitted else {},
        question_results=attempt.question_results if submitted else [],
        topic_scores=attempt.topic_scores if submitted else [],
    )
