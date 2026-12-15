"""Shapes of template and generated parts, compared to check that a draft follows its template."""

from kitzur_contracts.questions import PartPublic, PartSpec
from kitzur_contracts.templates import (
    SolverKind,
    TemplatePart,
    TemplateQuestion,
    template_leaf_parts,
)

type PartShape = tuple[str, str, float, str | None, str | None, tuple[PartShape, ...]]
type QuestionShape = tuple[int | None, tuple[PartShape, ...], tuple[tuple[str, SolverKind], ...]]


def part_shape(part: TemplatePart | PartSpec) -> PartShape:
    """Return the structure a generated part must share with its template part.

    Args:
        part: A template part or a generated part.

    Returns:
        Its id, label, points, answer type, final format and sub-part shapes.
    """
    return (
        part.id,
        part.label,
        float(part.points),
        part.answer_type.value if part.answer_type is not None else None,
        part.final_format.value if part.final_format is not None else None,
        tuple(part_shape(sub) for sub in part.sub_parts),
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
