"""Shapes of template and generated parts, compared to check that a draft follows its template."""

import math
from collections.abc import Sequence
from typing import NamedTuple

from kitzur_contracts.questions import POINTS_TOLERANCE, PartPublic, PartSpec
from kitzur_contracts.templates import (
    SolverKind,
    TemplatePart,
    TemplateQuestion,
    template_leaf_parts,
)


class PartShape(NamedTuple):
    """The structure a generated part shares with its template part, without the free text."""

    id: str
    label: str
    points: float
    answer_type: str | None
    final_format: str | None
    sub_parts: tuple[PartShape, ...]


type QuestionShape = tuple[int | None, tuple[PartShape, ...], tuple[tuple[str, SolverKind], ...]]


def part_shape(part: TemplatePart | PartSpec) -> PartShape:
    """Return the structure a generated part must share with its template part.

    Args:
        part: A template part or a generated part.

    Returns:
        Its id, label, points, answer type, final format and sub-part shapes.
    """
    return PartShape(
        id=part.id,
        label=part.label,
        points=float(part.points),
        answer_type=part.answer_type.value if part.answer_type is not None else None,
        final_format=part.final_format.value if part.final_format is not None else None,
        sub_parts=tuple(part_shape(sub) for sub in part.sub_parts),
    )


def shapes_match(expected: Sequence[PartShape], got: Sequence[PartShape]) -> bool:
    """Compare part shapes, with points equal within the contract's tolerance.

    Developer note: points are floats, and a model may write 7.5 as 7.499999 or a sum of
    quarters, so exact equality would reject a draft the contract accepts.

    Args:
        expected: The template's part shapes.
        got: The draft's part shapes.

    Returns:
        True when every part matches its template part.
    """
    return len(expected) == len(got) and all(
        (want.id, want.label, want.answer_type, want.final_format)
        == (have.id, have.label, have.answer_type, have.final_format)
        and math.isclose(want.points, have.points, abs_tol=POINTS_TOLERANCE)
        and shapes_match(want.sub_parts, have.sub_parts)
        for want, have in zip(expected, got, strict=False)
    )


def question_shape(question: TemplateQuestion) -> QuestionShape:
    """Return a template question's structure: counting rule, part shapes and solver parts.

    Args:
        question: The template question.

    Returns:
        Everything a generated question must match, without the free text.
    """
    return (
        question.choose_k,
        tuple(part_shape(part) for part in question.parts),
        tuple((leaf.id, leaf.solver_kind) for leaf in template_leaf_parts(question.parts)),
    )


def public_leaves(parts: list[PartPublic]) -> dict[str, PartPublic]:
    """Map every answerable part's id to the part: parts without sub-parts, and sub-parts.

    Args:
        parts: A question's top-level parts.

    Returns:
        The leaves by id.
    """
    return {leaf.id: leaf for part in parts for leaf in (part.sub_parts or [part])}
