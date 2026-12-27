"""Grade a mock exam attempt question by question with ``app.grading``, then cap the total.

Developer note: the cap applies to the exam, not to a question. A student may earn more than
the cap over all questions (the exam's "105 points, the grade is at most 100"), so the earned
total is kept next to the capped one.
"""

from typing import TYPE_CHECKING

from kitzur_contracts.questions import POINTS_TOLERANCE, AnswerType

from app.grading import ROUND_DIGITS, grade
from app.grading_errors import GradingError, GradingProblem
from app.models.attempt import PartAnswer
from app.models.common import saved_id
from app.models.mock_exam import (
    ExamAttemptStatus,
    MockExamAttempt,
    MockExamQuestion,
    QuestionGradeResult,
    TopicScore,
)

if TYPE_CHECKING:
    from app.models.mock_exam_schemas import MockExamQuestionPublic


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


def answer_problems(question: MockExamQuestion, answers: list[PartAnswer]) -> list[GradingProblem]:
    """Say which answers the grader could not read, all of them at once.

    Developer note: grading stops at the first bad answer. Each answer is graded alone here, so
    the check and the submit can never disagree about what is readable.

    Args:
        question: Stored question, with keys.
        answers: The student's answers to it.

    Returns:
        One problem per unreadable answer, empty when the question can be graded.
    """
    problems: list[GradingProblem] = []
    for answer in answers:
        try:
            grade_question(question, [answer])
        except GradingError as error:
            problems.append(error.problem)
    return problems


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


def _awaits_ticks(result: QuestionGradeResult, question: MockExamQuestionPublic) -> bool:
    """Whether a question has an unticked rubric part that can still change its points.

    Developer note: under ``choose_k`` only the k parts that earned most count, so an unticked
    part matters only when its best outcome beats the lowest counted part. One the student
    skipped may stay unticked forever, and must not keep the score partial.
    """
    results = {part.part_id: part for part in result.part_results}
    outlooks: list[tuple[float, float]] = []
    for part in question.parts:
        leaves = [results[leaf.id] for leaf in (part.sub_parts or [part])]
        earned = sum(leaf.earned for leaf in leaves)
        rubric = [leaf for leaf in leaves if leaf.answer_type == AnswerType.RUBRIC]
        open_points = sum(leaf.points for leaf in rubric if not leaf.answered)
        outlooks.append((earned, open_points))
    counted = sorted((earned for earned, _ in outlooks), reverse=True)[: question.choose_k]
    return any(
        open_points > 0 and earned + open_points > counted[-1] + POINTS_TOLERANCE
        for earned, open_points in outlooks
    )


def is_fully_graded(attempt: MockExamAttempt, questions: list[MockExamQuestionPublic]) -> bool:
    """Whether an attempt's score is final: submitted, with no rubric part left that can change it.

    Developer note: an attempt's ``max_points`` is the exam's cap. A score already at the cap
    cannot rise, whatever is still unticked. ``ungradedSummary`` in
    frontend/src/lib/examOpenPoints.ts follows the same rule.

    Args:
        attempt: Stored attempt.
        questions: The exam's questions, which group the graded leaves into parts.

    Returns:
        False while the attempt is in progress or its score is still partial.
    """
    if attempt.status != ExamAttemptStatus.SUBMITTED:
        return False
    if attempt.max_points - (attempt.capped_points or 0) <= POINTS_TOLERANCE:
        return True
    by_id = {question.id: question for question in questions}
    return not any(
        _awaits_ticks(result, by_id[result.question_id]) for result in attempt.question_results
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
