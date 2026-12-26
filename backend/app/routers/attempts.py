"""Graded attempts in two steps (mock exam rule 3).

First the student submits the choice and final answers; the result grades them and reveals
every key, including the model solution and rubric of rubric parts. Then the student ticks the
rubric items their own answer reached, and the attempt is graded again with them.
"""

from datetime import UTC, datetime

from fastapi import APIRouter
from fastapi import status as http_status

from app.deps import ItemId, SessionDep, get_or_404
from app.grading import Graded, grade
from app.grading_errors import GradingProblemBody
from app.models.attempt import (
    Attempt,
    AttemptCreate,
    AttemptResult,
    AttemptRubricUpdate,
    with_ticks,
)
from app.models.common import saved_id
from app.models.question import Question
from app.write_lock import begin_write

router = APIRouter(tags=["questions"])

# A 422 from grading names the part and a code, so the screen can show it on that part.
GRADING_RESPONSES: dict[int | str, dict[str, object]] = {
    http_status.HTTP_422_UNPROCESSABLE_CONTENT: {"model": GradingProblemBody}
}


def to_result(attempt: Attempt) -> AttemptResult:
    """Build the response of a saved attempt."""
    return AttemptResult(
        id=saved_id(attempt.id, "Attempt"),
        question_id=attempt.question_id,
        correct=attempt.correct,
        earned_points=attempt.earned_points,
        max_points=attempt.max_points,
        part_results=attempt.part_results,
    )


def store(session: SessionDep, attempt: Attempt, graded: Graded) -> AttemptResult:
    """Write a grading onto an attempt, save it and return its response."""
    attempt.correct = graded.correct
    attempt.earned_points = graded.earned_points
    attempt.max_points = graded.max_points
    attempt.part_results = graded.part_results
    session.add(attempt)
    session.commit()
    session.refresh(attempt)
    return to_result(attempt)


@router.post(
    "/questions/{question_id}/attempts",
    response_model=AttemptResult,
    status_code=http_status.HTTP_201_CREATED,
    responses=GRADING_RESPONSES,
)
def answer_question(question_id: ItemId, body: AttemptCreate, session: SessionDep) -> AttemptResult:
    """Grade and store the choice and final answers, then reveal every part's key.

    Rubric parts earn 0 until their ticks are saved with ``PATCH /attempts/{id}/rubric``.

    Raises:
        HTTPException: 404 unknown question.
        GradingError: 422 when an answer names an unknown part or does not fit its part.
    """
    question = get_or_404(session, Question, question_id)
    answers = list(body.answers)
    graded = grade(question.parts, question.choose_k, answers)
    attempt = Attempt(
        question_id=question_id,
        correct=graded.correct,
        earned_points=graded.earned_points,
        max_points=graded.max_points,
        answers=answers,
        part_results=graded.part_results,
        answered_at=datetime.now(UTC),
    )
    return store(session, attempt, graded)


@router.patch(
    "/attempts/{attempt_id}/rubric",
    response_model=AttemptResult,
    responses=GRADING_RESPONSES,
)
def tick_rubric(
    attempt_id: ItemId, body: AttemptRubricUpdate, session: SessionDep
) -> AttemptResult:
    """Save the rubric items the student ticked after reading the solution, and regrade.

    Raises:
        HTTPException: 404 unknown attempt.
        GradingError: 422 when a part is unknown or not a rubric part, or an item is unknown.
    """
    # Locked before reading, so two saves at once cannot drop each other's ticks.
    begin_write(session.connection())
    attempt = get_or_404(session, Attempt, attempt_id)
    question = get_or_404(session, Question, attempt.question_id)
    answers = with_ticks(attempt.answers, body.rubric)
    graded = grade(question.parts, question.choose_k, answers)
    attempt.answers = answers
    return store(session, attempt, graded)
