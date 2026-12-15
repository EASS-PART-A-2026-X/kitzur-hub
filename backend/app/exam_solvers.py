"""Verify a generated mock exam question's solver parts and draw its solver stimuli (stage 3.8a).

Every part the template marks with a solver is solved again here on the instance the question
shows. The AI's key must agree with the solver's, and the solver's key is the one kept.
"""

from dataclasses import dataclass

from kitzur_contracts.final_keys import FinalKey
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import AnswerType, PartSpec, check_refs, leaf_parts
from kitzur_contracts.stimuli import Stimulus
from kitzur_contracts.templates import (
    SolverKind,
    TemplatePart,
    TemplateQuestion,
    template_leaf_parts,
)

from app import messages
from app.exam_keys import keys_agree, solve_part
from app.exam_stimuli import ExamSolverError, build_stimulus


@dataclass(frozen=True)
class VerifiedQuestionContent:
    """A question's stimuli and parts after verification.

    Attributes:
        stimuli: The draft's own stimuli, then one drawn stimulus per solver bundle.
        parts: The draft's parts, each solver part holding the solver's key.
        solver_parts_verified: How many parts a solver checked.
    """

    stimuli: list[Stimulus]
    parts: list[PartSpec]
    solver_parts_verified: int


def _shown_refs(parts: list[PartSpec]) -> dict[str, set[str]]:
    """Map each leaf part to the stimuli it shows: its own and its parent part's."""
    return {
        sub.id: {*part.stimulus_refs, *sub.stimulus_refs}
        for part in parts
        for sub in (part.sub_parts or [part])
    }


def _verify_part(
    template_leaf: TemplatePart,
    leaf: PartSpec | None,
    draft: GeneratedQuestionDraft,
    shown: dict[str, set[str]],
) -> FinalKey:
    """Check one solver part of the draft and return the solver's key for it.

    Raises:
        ExamSolverError: The part is missing, not a final part, has no bundle, does not show its
            bundle, the solver rejects the bundle, or the keys disagree.
    """
    solver, part_id = template_leaf.solver_kind, template_leaf.id
    if leaf is None:
        raise ExamSolverError(messages.SOLVER_PART_MISSING.format(part_id=part_id, solver=solver))
    if leaf.answer_type != AnswerType.FINAL or leaf.final_key is None:
        raise ExamSolverError(
            messages.SOLVER_PART_NOT_FINAL.format(part_id=part_id, solver=solver), part_id
        )
    bundle_id = draft.part_solvers.get(part_id)
    if bundle_id is None:
        raise ExamSolverError(
            messages.SOLVER_PART_NO_BUNDLE.format(part_id=part_id, solver=solver), part_id
        )
    if bundle_id not in shown[part_id]:
        raise ExamSolverError(
            messages.SOLVER_BUNDLE_NOT_SHOWN.format(part_id=part_id, bundle=bundle_id), part_id
        )
    try:
        expected = solve_part(solver, draft.solver_bundles[bundle_id])
    except ExamSolverError as error:
        reason = messages.SOLVER_PART_FAILED.format(part_id=part_id, reason=error.reason)
        raise ExamSolverError(reason, part_id) from error
    if not keys_agree(expected, leaf.final_key):
        raise ExamSolverError(
            messages.SOLVER_KEY_MISMATCH.format(part_id=part_id, solver=solver, bundle=bundle_id),
            part_id,
        )
    return expected


def _with_keys(part: PartSpec, keys: dict[str, FinalKey]) -> PartSpec:
    """Return a copy of a part with the solver's key on every verified leaf."""
    if part.sub_parts:
        return part.model_copy(update={"sub_parts": [_with_keys(s, keys) for s in part.sub_parts]})
    key = keys.get(part.id)
    return part if key is None else part.model_copy(update={"final_key": key})


def verify_and_build_stimuli(
    template_question: TemplateQuestion,
    draft: GeneratedQuestionDraft,
    parent_stimulus_ids: set[str] | None = None,
) -> VerifiedQuestionContent:
    """Draw a draft's solver bundles, check its references and verify every solver part.

    Args:
        template_question: The template question the draft was written for.
        draft: The generated question.
        parent_stimulus_ids: Stimuli a shared parent question shows, which parts may refer to.

    Returns:
        The stimuli, the parts with the solver's keys and the number of verified parts.

    Raises:
        ExamSolverError: A bundle cannot be drawn, a part refers to an unknown stimulus, or a
            solver part does not verify (``part_id`` names it).
    """
    built = [build_stimulus(key, bundle) for key, bundle in draft.solver_bundles.items()]
    stimuli: list[Stimulus] = [*draft.stimuli, *built]
    try:
        check_refs(draft.parts, {s.id for s in stimuli} | (parent_stimulus_ids or set()))
    except ValueError as error:
        raise ExamSolverError(str(error)) from error
    leaves = {leaf.id: leaf for leaf in leaf_parts(draft.parts)}
    shown = _shown_refs(draft.parts)
    keys = {
        template_leaf.id: _verify_part(template_leaf, leaves.get(template_leaf.id), draft, shown)
        for template_leaf in template_leaf_parts(template_question.parts)
        if template_leaf.solver_kind != SolverKind.NONE
    }
    parts = [_with_keys(part, keys) for part in draft.parts]
    return VerifiedQuestionContent(stimuli=stimuli, parts=parts, solver_parts_verified=len(keys))
