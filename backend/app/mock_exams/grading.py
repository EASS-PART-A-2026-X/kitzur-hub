"""Grade a mock exam attempt question by question with ``app.grading``, then cap the total.

Developer note: the cap applies to the exam, not to a question. A student may earn more than
the cap over all questions (the exam's "105 points, the grade is at most 100"), so the earned
total is kept next to the capped one.
"""

from kitzur_contracts.questions import AnswerType

from app.grading import ROUND_DIGITS, grade
from app.grading_errors import GradingError
from app.models.attempt import PartAnswer
from app.models.common import saved_id
from app.models.mock_exam import (
    ExamAttemptStatus,
    MockExamAttempt,
    MockExamQuestion,
    QuestionGradeResult,
    TopicScore,
)


def grade_question(question: MockExamQuestion, answers: list[PartAnswer]) -> QuestionGradeResult:
    """Grade one question of an attempt, revealing every part's key.

    Args:
        question: Stored question, with keys.
        answers: The student's answers to it.

    Returns:
        The question's score and part results.

    Raises:
        GradingError: An answer names an unknown part or does not fit its part; its problem
            names the question.
    """
    question_id = saved_id(question.id, "mock exam question")
    try:
        graded = grade(question.parts, question.choose_k, answers)
    except GradingError as error:
        error.problem.question_id = question_id
        raise
    return QuestionGradeResult(
        question_id=question_id,
        position=question.position,
        topic=question.topic,
        correct=graded.correct,
        earned_points=graded.earned_points,
        max_points=graded.max_points,
        part_results=graded.part_results,
    )


def topic_scores(results: list[QuestionGradeResult]) -> list[TopicScore]:
    """Sum earned and possible points per topic, topics in first-seen order.

    Args:
        results: Every question's result.

    Returns:
        One score per topic.
    """
    totals: dict[str, tuple[float, float]] = {}
    for result in results:
        earned, possible = totals.get(result.topic, (0.0, 0.0))
        totals[result.topic] = (earned + result.earned_points, possible + result.max_points)
    return [
        TopicScore(
            topic=topic,
            earned_points=round(earned, ROUND_DIGITS),
            max_points=round(possible, ROUND_DIGITS),
        )
        for topic, (earned, possible) in totals.items()
    ]


def _awaits_ticks(result: QuestionGradeResult) -> bool:
    """Whether a question has an unticked rubric part that can still add points.

    Developer note: under ``choose_k`` a question at full marks keeps its skipped rubric part
    unticked forever, and that part can no longer change the score.
    """
    if result.earned_points >= round(result.max_points, ROUND_DIGITS):
        return False
    return any(
        part.answer_type == AnswerType.RUBRIC and not part.answered for part in result.part_results
    )


def is_fully_graded(attempt: MockExamAttempt) -> bool:
    """Whether an attempt's score is final: submitted, with no rubric part left to tick.

    Args:
        attempt: Stored attempt.

    Returns:
        False while the attempt is in progress or its score is still partial.
    """
    return attempt.status == ExamAttemptStatus.SUBMITTED and not any(
        _awaits_ticks(result) for result in attempt.question_results
    )


def apply_results(
    attempt: MockExamAttempt, results: list[QuestionGradeResult], cap_points: float
) -> None:
    """Store question results on an attempt with its earned, capped and per-topic scores.

    Args:
        attempt: The attempt to update (not committed).
        results: Every question's result, in position order.
        cap_points: The exam's cap.
    """
    earned = round(sum(result.earned_points for result in results), ROUND_DIGITS)
    attempt.question_results = results
    attempt.earned_points = earned
    attempt.capped_points = round(min(earned, cap_points), ROUND_DIGITS)
    attempt.topic_scores = topic_scores(results)
