"""Timed attempts at a mock exam: start, list, read, submit once, then tick rubric items.

Like a practice attempt (mock exam rule 3), an exam attempt is graded in two steps: the submit
grades the choice and final answers and reveals every key, then the student ticks the rubric
items their own answer reached, one question at a time.
"""

from fastapi import APIRouter, HTTPException
from fastapi import status as http_status
from sqlmodel import col, select

from app import messages
from app.deps import ItemId, SessionDep, get_or_404
from app.grading_errors import GradingProblem
from app.mock_exams.grading import answer_problems, apply_results, grade_question
from app.models.attempt import PartAnswer, with_ticks
from app.models.common import saved_id
from app.models.mock_exam import ExamAttemptStatus, MockExam, MockExamAttempt, MockExamQuestion
from app.models.mock_exam_schemas import (
    MockExamAttemptDetail,
    MockExamAttemptSummary,
    MockExamRubricBody,
    MockExamSubmitBody,
    attempt_detail,
    attempt_summary,
    exam_public,
)
from app.routers.attempts import GRADING_RESPONSES
from app.routers.mock_exams import exam_questions, read_exam
from app.state import ClockDep
from app.write_lock import begin_write

router = APIRouter(tags=["mock exams"])


def _detail(session: SessionDep, attempt: MockExamAttempt) -> MockExamAttemptDetail:
    """Build an attempt's full view with its exam, read from the database."""
    exam = get_or_404(session, MockExam, attempt.mock_exam_id)
    submitted = attempt.status == ExamAttemptStatus.SUBMITTED
    questions = exam_questions(session, attempt.mock_exam_id)
    return attempt_detail(attempt, exam_public(exam, questions, reveal_quotes=submitted))


def _unknown_question(exam_id: int, question_id: int) -> HTTPException:
    """Build the 422 for an answer to a question the exam does not have."""
    return HTTPException(
        http_status.HTTP_422_UNPROCESSABLE_CONTENT,
        messages.MOCK_EXAM_UNKNOWN_QUESTION.format(exam_id=exam_id, question_id=question_id),
    )


def _open_attempt(session: SessionDep, attempt_id: int) -> MockExamAttempt:
    """Load an attempt that still takes answers.

    Raises:
        HTTPException: 404 unknown attempt, 409 already submitted.
    """
    attempt = get_or_404(session, MockExamAttempt, attempt_id)
    if attempt.status == ExamAttemptStatus.SUBMITTED:
        raise HTTPException(http_status.HTTP_409_CONFLICT, messages.MOCK_EXAM_ATTEMPT_SUBMITTED)
    return attempt


def _questions_answered(
    ordered: list[MockExamQuestion], exam_id: int, body: MockExamSubmitBody
) -> dict[int, MockExamQuestion]:
    """Return an exam's questions by id, once every answered one is known to be among them.

    Raises:
        HTTPException: 422 an answer to a question the exam does not have.
    """
    questions = {saved_id(q.id, "mock exam question"): q for q in ordered}
    unknown = [question_id for question_id in body.answers if question_id not in questions]
    if unknown:
        raise _unknown_question(exam_id, unknown[0])
    return questions


@router.post(
    "/mock-exams/{exam_id}/attempts",
    status_code=http_status.HTTP_201_CREATED,
    response_model=MockExamAttemptDetail,
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def start_attempt(exam_id: ItemId, session: SessionDep, clock: ClockDep) -> MockExamAttemptDetail:
    """Start an attempt, or return the one already in progress; the exam comes without keys.

    The server records when the attempt began. Starting from two tabs opens one attempt.
    """
    begin_write(session.connection())
    exam, public = read_exam(session, exam_id)
    active = session.exec(
        select(MockExamAttempt)
        .where(
            MockExamAttempt.mock_exam_id == exam_id,
            MockExamAttempt.status == ExamAttemptStatus.IN_PROGRESS,
        )
        .order_by(col(MockExamAttempt.id).desc())
    ).first()
    if active is not None:
        resumed = attempt_detail(active, public)
        # Nothing to save: free the write lock now, not after the response is sent.
        session.rollback()
        return resumed
    attempt = MockExamAttempt(mock_exam_id=exam_id, started_at=clock(), max_points=exam.cap_points)
    session.add(attempt)
    session.commit()
    session.refresh(attempt)
    return attempt_detail(attempt, public)


@router.get(
    "/mock-exams/{exam_id}/attempts",
    response_model=list[MockExamAttemptSummary],
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def list_attempts(exam_id: ItemId, session: SessionDep) -> list[MockExamAttemptSummary]:
    """List a mock exam's attempts newest first."""
    public = read_exam(session, exam_id)[1]
    attempts = session.exec(
        select(MockExamAttempt)
        .where(MockExamAttempt.mock_exam_id == exam_id)
        .order_by(col(MockExamAttempt.started_at).desc(), col(MockExamAttempt.id).desc())
    ).all()
    return [attempt_summary(attempt, public) for attempt in attempts]


@router.get(
    "/mock-exam-attempts/{attempt_id}",
    response_model=MockExamAttemptDetail,
    responses={http_status.HTTP_404_NOT_FOUND: {}},
)
def read_attempt(attempt_id: ItemId, session: SessionDep) -> MockExamAttemptDetail:
    """Return an attempt; its results, with every key, only once it is submitted."""
    return _detail(session, get_or_404(session, MockExamAttempt, attempt_id))


@router.post(
    "/mock-exam-attempts/{attempt_id}/check",
    response_model=list[GradingProblem],
    responses={http_status.HTTP_404_NOT_FOUND: {}, http_status.HTTP_409_CONFLICT: {}},
)
def check_answers(
    attempt_id: ItemId, body: MockExamSubmitBody, session: SessionDep
) -> list[GradingProblem]:
    """List every answer the grader could not read, without grading or saving anything.

    The runner calls it when the student leaves an answer field, so a typo shows during the
    exam. Whether a readable answer is right is never said here.

    Raises:
        HTTPException: 404 unknown attempt, 409 already submitted, 422 unknown question.
    """
    attempt = _open_attempt(session, attempt_id)
    ordered = exam_questions(session, attempt.mock_exam_id)
    questions = _questions_answered(ordered, attempt.mock_exam_id, body)
    return [
        problem
        for question_id, question in questions.items()
        for problem in answer_problems(question, [*body.answers.get(question_id, [])])
    ]


@router.post(
    "/mock-exam-attempts/{attempt_id}/submit",
    response_model=MockExamAttemptDetail,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        **GRADING_RESPONSES,
    },
)
def submit_attempt(
    attempt_id: ItemId, body: MockExamSubmitBody, session: SessionDep, clock: ClockDep
) -> MockExamAttemptDetail:
    """Grade every question, cap the total, and reveal every key.

    Rubric parts earn 0 until their ticks are saved with ``PATCH .../rubric``.

    Raises:
        HTTPException: 404 unknown attempt, 409 already submitted, 422 unknown question.
        GradingError: 422 when an answer names an unknown part or does not fit its part.
    """
    begin_write(session.connection())
    attempt = _open_attempt(session, attempt_id)
    exam = get_or_404(session, MockExam, attempt.mock_exam_id)
    ordered = exam_questions(session, attempt.mock_exam_id)
    questions = _questions_answered(ordered, attempt.mock_exam_id, body)
    answers: dict[int, list[PartAnswer]] = {
        question_id: [*body.answers.get(question_id, [])] for question_id in questions
    }
    results = [grade_question(q, answers[question_id]) for question_id, q in questions.items()]
    apply_results(attempt, results, exam.cap_points)
    attempt.answers = answers
    attempt.status = ExamAttemptStatus.SUBMITTED
    attempt.submitted_at = clock()
    # Built before the commit, which would expire the loaded exam and questions.
    public = exam_public(exam, ordered, reveal_quotes=True)
    session.add(attempt)
    session.commit()
    session.refresh(attempt)
    return attempt_detail(attempt, public)


@router.patch(
    "/mock-exam-attempts/{attempt_id}/rubric",
    response_model=MockExamAttemptDetail,
    responses={
        http_status.HTTP_404_NOT_FOUND: {},
        http_status.HTTP_409_CONFLICT: {},
        **GRADING_RESPONSES,
    },
)
def tick_rubric(
    attempt_id: ItemId, body: MockExamRubricBody, session: SessionDep
) -> MockExamAttemptDetail:
    """Save one question's ticked rubric items, regrade it and recompute the scores.

    Raises:
        HTTPException: 404 unknown attempt, 409 not yet submitted, 422 unknown question.
        GradingError: 422 when a part is unknown or not a rubric part, or an item is unknown.
    """
    begin_write(session.connection())
    attempt = get_or_404(session, MockExamAttempt, attempt_id)
    if attempt.status != ExamAttemptStatus.SUBMITTED:
        raise HTTPException(http_status.HTTP_409_CONFLICT, messages.MOCK_EXAM_ATTEMPT_IN_PROGRESS)
    exam = get_or_404(session, MockExam, attempt.mock_exam_id)
    question_id = body.question_id
    ordered = exam_questions(session, attempt.mock_exam_id)
    question = next((q for q in ordered if q.id == question_id), None)
    if question is None:
        raise _unknown_question(attempt.mock_exam_id, question_id)
    answers = with_ticks(attempt.answers.get(question_id, []), body.rubric)
    graded = grade_question(question, answers)
    results = [
        graded if result.question_id == question_id else result
        for result in attempt.question_results
    ]
    apply_results(attempt, results, exam.cap_points)
    attempt.answers = {**attempt.answers, question_id: answers}
    # Built before the commit, which would expire the loaded exam and questions.
    public = exam_public(exam, ordered, reveal_quotes=True)
    session.add(attempt)
    session.commit()
    session.refresh(attempt)
    return attempt_detail(attempt, public)
