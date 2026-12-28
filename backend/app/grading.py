"""Grade an attempt on the server: every part by code, never by AI (mock exam rule 3).

Rules, per leaf part:
- ``choice``: right when the chosen index is the key's.
- ``final``: right when the typed answer matches the key (``app.final_answers``).
- ``rubric``: self-graded after submitting, once the result reveals the model solution; earned
  points are the ticked items' points, and the part counts as right when they reach
  ``RUBRIC_PASS_RATIO`` of its points. Until the ticks are saved it earns 0.
- A part with no answer earns 0 and is wrong.

Per question: with ``choose_k`` only the k top-level parts that earned most count (ties go to
the earlier part), and the maximum is the sum of the k largest parts. The attempt is right
when every counted leaf is right.
"""

from dataclasses import dataclass

from kitzur_contracts.messages import LIST_SEPARATOR
from kitzur_contracts.questions import POINTS_TOLERANCE, PartSpec, leaf_parts

from app import messages
from app.final_answers import match_final
from app.grading_errors import GradingError, GradingErrorCode
from app.models.attempt import ChoiceAnswer, FinalAnswer, PartAnswer, PartResult, RubricAnswer

# A rubric part is "right" once half its points are reached, like a pass mark on a proof.
RUBRIC_PASS_RATIO = 0.5
# Points are shown with at most two decimals; rounding hides float noise such as 4.000000001.
ROUND_DIGITS = 2


@dataclass(frozen=True)
class Graded:
    """The outcome of grading one attempt."""

    correct: bool
    earned_points: float
    max_points: float
    part_results: list[PartResult]


def question_points(parts: list[PartSpec], choose_k: int | None) -> float:
    """Return the most a question can score.

    Args:
        parts: Top-level parts.
        choose_k: How many parts count, or None when all do.

    Returns:
        The sum of all parts, or of the ``choose_k`` largest.
    """
    points = sorted((part.points for part in parts), reverse=True)
    return sum(points if choose_k is None else points[:choose_k])


def _check_answer(leaf: PartSpec, answer: PartAnswer) -> None:
    """Make sure an answer fits its part before grading it.

    Raises:
        GradingError: The answer is for another answer type, or names an option or rubric
            item the part does not have.
    """
    if answer.answer_type != leaf.answer_type:
        raise GradingError(
            GradingErrorCode.WRONG_ANSWER_TYPE,
            leaf.id,
            messages.WRONG_ANSWER_TYPE.format(
                part_id=leaf.id, expected=leaf.answer_type, got=answer.answer_type
            ),
        )
    if isinstance(answer, ChoiceAnswer) and answer.chosen_index >= len(leaf.options):
        raise GradingError(
            GradingErrorCode.CHOICE_OUT_OF_RANGE,
            leaf.id,
            messages.CHOICE_OUT_OF_RANGE.format(part_id=leaf.id, index=answer.chosen_index),
        )
    if isinstance(answer, RubricAnswer):
        if len(set(answer.ticked)) != len(answer.ticked):
            raise GradingError(
                GradingErrorCode.DUPLICATE_TICKS,
                leaf.id,
                messages.DUPLICATE_TICKS.format(part_id=leaf.id),
            )
        unknown = sorted(set(answer.ticked) - {item.id for item in leaf.rubric})
        if unknown:
            raise GradingError(
                GradingErrorCode.UNKNOWN_RUBRIC_ITEMS,
                leaf.id,
                messages.UNKNOWN_RUBRIC_ITEMS.format(
                    part_id=leaf.id, ids=LIST_SEPARATOR.join(unknown)
                ),
            )


def _score(leaf: PartSpec, answer: PartAnswer | None) -> tuple[bool, float]:
    """Return whether a leaf is right and the points it earned."""
    match answer:
        case ChoiceAnswer():
            right = answer.chosen_index == leaf.correct_index
            return right, leaf.points if right else 0.0
        case FinalAnswer() if leaf.final_key is not None:
            right = match_final(leaf.id, answer.value, leaf.final_key)
            return right, leaf.points if right else 0.0
        case RubricAnswer():
            ticked = set(answer.ticked)
            earned = sum(item.points for item in leaf.rubric if item.id in ticked)
            return earned + POINTS_TOLERANCE >= RUBRIC_PASS_RATIO * leaf.points, earned
        case _:
            return False, 0.0


def _unknown_part(part_id: str) -> GradingError:
    """Build the error for an answer to a part the question does not have."""
    return GradingError(
        GradingErrorCode.UNKNOWN_PART, part_id, messages.UNKNOWN_PART.format(part_id=part_id)
    )


def grade_leaf(leaf: PartSpec, answer: PartAnswer | None) -> PartResult:
    """Grade one leaf part and reveal its key.

    Args:
        leaf: The part, with its key.
        answer: The student's answer, or None when the part was left out.

    Returns:
        The part's result (``counted`` is set by ``grade``).

    Raises:
        GradingError: The answer does not fit the part.
    """
    if leaf.answer_type is None:
        raise _unknown_part(leaf.id)
    if answer is not None:
        _check_answer(leaf, answer)
    correct, earned = _score(leaf, answer)
    return PartResult(
        part_id=leaf.id,
        answer_type=leaf.answer_type,
        answered=answer is not None,
        counted=True,
        correct=correct,
        earned=earned,
        points=leaf.points,
        correct_index=leaf.correct_index,
        final_key=leaf.final_key,
        explanation=leaf.explanation,
        model_solution=leaf.model_solution,
        rubric=leaf.rubric,
        ticked=answer.ticked if isinstance(answer, RubricAnswer) else [],
        grounding=leaf.grounding,
    )


def _counted_parts(parts: list[PartSpec], earned: dict[str, float], k: int | None) -> set[str]:
    """Return the ids of the top-level parts that count.

    Args:
        parts: Top-level parts.
        earned: Earned points per leaf id.
        k: How many parts count, or None when all do.

    Returns:
        Top-level part ids.
    """
    if k is None:
        return {part.id for part in parts}

    def total(part: PartSpec) -> float:
        """Points a top-level part earned over its leaves."""
        return sum(earned[leaf.id] for leaf in leaf_parts([part]))

    ranked = sorted(enumerate(parts), key=lambda pair: (-total(pair[1]), pair[0]))
    return {part.id for _, part in ranked[:k]}


def grade(parts: list[PartSpec], choose_k: int | None, answers: list[PartAnswer]) -> Graded:
    """Grade an attempt against a question's parts.

    Args:
        parts: The question's top-level parts, with keys.
        choose_k: How many parts count, or None when all do.
        answers: The student's answers, at most one per leaf (checked by ``AttemptCreate``).

    Returns:
        The score and the per-part results, in reading order.

    Raises:
        GradingError: An answer names an unknown part or does not fit its part.
    """
    leaves = {leaf.id: leaf for leaf in leaf_parts(parts)}
    by_part: dict[str, PartAnswer] = {}
    for answer in answers:
        if answer.part_id not in leaves:
            raise _unknown_part(answer.part_id)
        by_part[answer.part_id] = answer
    results = {leaf_id: grade_leaf(leaf, by_part.get(leaf_id)) for leaf_id, leaf in leaves.items()}
    counted = _counted_parts(parts, {i: r.earned for i, r in results.items()}, choose_k)
    for part in parts:
        if part.id not in counted:
            for leaf in leaf_parts([part]):
                results[leaf.id] = results[leaf.id].model_copy(update={"counted": False})
    scored = [result for result in results.values() if result.counted]
    earned = sum(result.earned for result in scored)
    return Graded(
        correct=all(result.correct for result in scored),
        earned_points=round(earned, ROUND_DIGITS),
        max_points=question_points(parts, choose_k),
        part_results=list(results.values()),
    )
