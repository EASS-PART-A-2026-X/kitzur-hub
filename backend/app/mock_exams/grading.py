"""Grade a mock exam attempt question by question with ``app.grading``, then cap the total.

Developer note: the cap applies to the exam, not to a question. A student may earn more than
the cap over all questions (the exam's "105 points, the grade is at most 100"), so the earned
total is kept next to the capped one.
"""

from app.grading import ROUND_DIGITS, grade
from app.models.attempt import PartAnswer
from app.models.common import saved_id
from app.models.mock_exam import (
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
        GradingError: An answer names an unknown part or does not fit its part.
    """
    graded = grade(question.parts, question.choose_k, answers)
    return QuestionGradeResult(
        question_id=saved_id(question.id, "mock exam question"),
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
