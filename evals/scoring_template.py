"""Pure scorer for template extraction, against a golden template."""

import math
from enum import StrEnum
from itertools import zip_longest

from kitzur_contracts.questions import POINTS_TOLERANCE
from kitzur_contracts.templates import (
    ExamTemplateSpec,
    SolverKind,
    TemplatePart,
    template_leaf_parts,
    template_total_points,
)

from evals.scoring import FAIL, score, share
from evals.types import Scores

# A shared stimulus that names no question of the template.
UNKNOWN_QUESTION = -1


class TemplateMetric(StrEnum):
    """What the template extraction suite measures."""

    QUESTION_COUNT_MATCH = "question_count_match"
    POINTS_AND_CAP_MATCH = "points_and_cap_match"
    CHOOSE_K_MATCH = "choose_k_match"
    SHARED_STIMULUS_MATCH = "shared_stimulus_match"
    ANSWER_TYPE_ACCURACY = "answer_type_accuracy"
    SOLVER_KIND_RECALL = "solver_kind_recall"


LeafPair = tuple[TemplatePart | None, TemplatePart | None]


def _leaf_pairs(actual: ExamTemplateSpec | None, expected: ExamTemplateSpec) -> list[LeafPair]:
    """Pair golden and extracted leaf parts by question and position, padding the shorter side.

    Developer note: padding both ways means a missing leaf and an invented extra leaf each
    count as a miss, so a template cannot score well by adding parts.
    """
    found = [] if actual is None else actual.questions
    pairs: list[LeafPair] = []
    for gold, got in zip_longest(expected.questions, found):
        gold_leaves = [] if gold is None else template_leaf_parts(gold.parts)
        got_leaves = [] if got is None else template_leaf_parts(got.parts)
        pairs.extend(zip_longest(gold_leaves, got_leaves))
    return pairs


def _sharing(spec: ExamTemplateSpec) -> list[int | None]:
    """Return, per question, the position of the question whose stimulus it shares.

    Positions, not ids, so an extraction that names questions differently ("Q1") is graded
    on structure alone.
    """
    position = {question.id: index for index, question in enumerate(spec.questions)}
    return [
        None
        if question.shares_stimulus_with is None
        else position.get(question.shares_stimulus_with, UNKNOWN_QUESTION)
        for question in spec.questions
    ]


def _points_match(actual: ExamTemplateSpec, expected: ExamTemplateSpec) -> bool:
    """True when the duration, the cap and the total points are the golden ones."""
    return (
        actual.duration_minutes == expected.duration_minutes
        and math.isclose(actual.cap_points, expected.cap_points, abs_tol=POINTS_TOLERANCE)
        and math.isclose(
            template_total_points(actual),
            template_total_points(expected),
            abs_tol=POINTS_TOLERANCE,
        )
    )


def score_template(actual: ExamTemplateSpec | None, expected: ExamTemplateSpec) -> Scores:
    """Score an extracted template against the golden one.

    Args:
        actual: The template the pipeline saved, or None when it saved none.
        expected: The golden template.

    Returns:
        A score per metric; solver recall only when the golden template has solver parts.
    """
    pairs = _leaf_pairs(actual, expected)
    solved = [
        (gold, got)
        for gold, got in pairs
        if gold is not None and gold.solver_kind != SolverKind.NONE
    ]
    scores: Scores = {
        TemplateMetric.ANSWER_TYPE_ACCURACY: share(
            gold is not None and got is not None and got.answer_type == gold.answer_type
            for gold, got in pairs
        )
    }
    if solved:
        scores[TemplateMetric.SOLVER_KIND_RECALL] = share(
            got is not None and got.solver_kind == gold.solver_kind for gold, got in solved
        )
    if actual is None:
        return scores | dict.fromkeys(
            (
                TemplateMetric.QUESTION_COUNT_MATCH,
                TemplateMetric.POINTS_AND_CAP_MATCH,
                TemplateMetric.CHOOSE_K_MATCH,
                TemplateMetric.SHARED_STIMULUS_MATCH,
            ),
            FAIL,
        )
    scores[TemplateMetric.QUESTION_COUNT_MATCH] = score(
        len(actual.questions) == len(expected.questions)
    )
    scores[TemplateMetric.POINTS_AND_CAP_MATCH] = score(_points_match(actual, expected))
    scores[TemplateMetric.CHOOSE_K_MATCH] = score(
        [q.choose_k for q in actual.questions] == [q.choose_k for q in expected.questions]
    )
    scores[TemplateMetric.SHARED_STIMULUS_MATCH] = score(_sharing(actual) == _sharing(expected))
    return scores
