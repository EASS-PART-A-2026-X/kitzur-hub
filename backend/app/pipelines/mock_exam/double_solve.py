"""The independent second solve of a mock exam question's choice and final parts (stage 3.8a).

Parts no backend solver checks are answered again by a separate AI call that never sees the
keys. A part whose key that solver does not reach is retried, or dropped on the last attempt.
"""

from kitzur_contracts.mock_exams import SolvedPartAnswer
from kitzur_contracts.questions import AnswerType, PartSpec, leaf_parts
from kitzur_contracts.templates import SolverKind, TemplateQuestion, template_leaf_parts

from app.mock_exams.keys import keys_agree

# Parts an independent second solve checks when no backend solver does.
DOUBLE_SOLVED_TYPES = frozenset({AnswerType.CHOICE, AnswerType.FINAL})


def double_solve_targets(template: TemplateQuestion) -> list[str]:
    """Return the choice and final leaves no backend solver checks.

    Args:
        template: The template question.

    Returns:
        Their part ids, in reading order.
    """
    return [
        leaf.id
        for leaf in template_leaf_parts(template.parts)
        if leaf.solver_kind == SolverKind.NONE and leaf.answer_type in DOUBLE_SOLVED_TYPES
    ]


def _agrees(leaf: PartSpec, answer: SolvedPartAnswer | None) -> bool:
    """Return whether the independent answer matches the part's key."""
    if answer is None or answer.answer_type != leaf.answer_type:
        return False
    if leaf.answer_type == AnswerType.CHOICE:
        return answer.chosen_index == leaf.correct_index
    if leaf.final_key is None or answer.final_key is None:
        return False
    return keys_agree(leaf.final_key, answer.final_key)


def mismatched_parts(
    parts: list[PartSpec], targets: list[str], answers: list[SolvedPartAnswer]
) -> list[str]:
    """Return the target parts whose key the independent solver did not reach.

    Args:
        parts: The question's parts, with keys.
        targets: Parts that were solved independently.
        answers: The independent answers.

    Returns:
        The disagreeing part ids (a missing answer disagrees), in reading order.
    """
    leaves = {leaf.id: leaf for leaf in leaf_parts(parts)}
    by_part = {answer.part_id: answer for answer in answers}
    return [part_id for part_id in targets if not _agrees(leaves[part_id], by_part.get(part_id))]


def drop_parts(
    parts: list[PartSpec], choose_k: int | None, dropped: set[str]
) -> tuple[list[PartSpec], int | None] | None:
    """Remove leaves from a question and keep it valid.

    A container keeps its remaining sub-parts and their points; with none left it goes too.
    ``choose_k`` is cleared once it would no longer leave a part out.

    Args:
        parts: Top-level parts.
        choose_k: How many parts count, or None when all do.
        dropped: Leaf ids to remove.

    Returns:
        The remaining parts and counting rule, or None when no part remains.
    """
    kept: list[PartSpec] = []
    for part in parts:
        if not part.sub_parts:
            if part.id not in dropped:
                kept.append(part)
            continue
        subs = [sub for sub in part.sub_parts if sub.id not in dropped]
        if subs:
            # Never rounded: every read checks it against the exact sum of the sub-parts.
            points = sum(sub.points for sub in subs)
            kept.append(part.model_copy(update={"sub_parts": subs, "points": points}))
    if not kept:
        return None
    return kept, None if choose_k is not None and choose_k >= len(kept) else choose_k
