"""The keyless offline model's generic draft, built from any template question's structure.

Any template question that is not a demo question gets this draft, so pipeline tests can use any
template. Its solver parts reuse the checked examples of ``app.offline_exam_data``.
"""

from dataclasses import dataclass, field

from kitzur_contracts.card_quality import OFFLINE_CHOICE_OPTIONS
from kitzur_contracts.final_keys import FinalFormat, FinalKey
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import AnswerType, PartSpec, RubricItem
from kitzur_contracts.solver_inputs import SolverInput
from kitzur_contracts.templates import SolverKind, TemplatePart, TemplateQuestion

from app import exam_prompts
from app.offline_exam_data import CORRECT_OPTION, OFFLINE_EXAMS, SOLVER_EXAMPLES

# Rubric points are split in halves (the finest the demo exam uses), then quarters, then
# hundredths, so even a part worth less than 1.5 points gets one positive share per item.
RUBRIC_POINT_STEPS = (0.5, 0.25, 0.01)
# A generic draft names each solver bundle by its instance kind, so both knapsack parts share one.
OFFLINE_BUNDLE_ID = "b_{kind}"
RUBRIC_ITEM_ID = "r{number}"


def split_points(total: float, count: int = len(exam_prompts.OFFLINE_RUBRIC_TEXTS)) -> list[float]:
    """Split a part's points into rubric item points that add up exactly.

    Args:
        total: The part's points.
        count: How many items to aim for.

    Returns:
        ``count`` positive points (the last one takes the rest), in the coarsest step that
        gives every item a share, or equal shares for a part too small for any step.
    """
    share = total / count
    for step in RUBRIC_POINT_STEPS:
        if (stepped := int(total / step) // count * step) > 0:
            share = stepped
            break
    return [share] * (count - 1) + [total - share * (count - 1)]


@dataclass
class _Bundles:
    """The solver bundles a generic draft collects while its parts are built."""

    solver_bundles: dict[str, SolverInput] = field(default_factory=dict)
    part_solvers: dict[str, str] = field(default_factory=dict)


def _rubric(points: float) -> list[RubricItem]:
    """Build the generic rubric items of a part worth ``points``."""
    pairs = zip(exam_prompts.OFFLINE_RUBRIC_TEXTS, split_points(points), strict=True)
    return [
        RubricItem(id=RUBRIC_ITEM_ID.format(number=number), text=text, points=item_points)
        for number, (text, item_points) in enumerate(pairs, start=1)
    ]


def _final_key(part: TemplatePart, bundles: _Bundles) -> FinalKey:
    """Return a final leaf's key, registering the solver example it is solved on."""
    if part.solver_kind == SolverKind.NONE:
        return OFFLINE_EXAMS.final_keys[part.final_format or FinalFormat.NUMBER]
    example = SOLVER_EXAMPLES[part.solver_kind]
    bundle_id = OFFLINE_BUNDLE_ID.format(kind=example.bundle.kind)
    bundles.solver_bundles[bundle_id] = example.bundle
    bundles.part_solvers[part.id] = bundle_id
    return example.key


def _generic_part(part: TemplatePart, bundles: _Bundles) -> PartSpec:
    """Build one generic part (and its sub-parts) matching the template part's structure."""
    prompt = exam_prompts.OFFLINE_PART_PROMPT.format(label=part.label)
    match part.answer_type:
        case AnswerType.CHOICE:
            return PartSpec(
                id=part.id,
                label=part.label,
                points=part.points,
                prompt=prompt,
                answer_type=AnswerType.CHOICE,
                options=list(OFFLINE_CHOICE_OPTIONS),
                correct_index=CORRECT_OPTION,
            )
        case AnswerType.RUBRIC:
            return PartSpec(
                id=part.id,
                label=part.label,
                points=part.points,
                prompt=prompt,
                answer_type=AnswerType.RUBRIC,
                model_solution=exam_prompts.OFFLINE_MODEL_SOLUTION,
                rubric=_rubric(part.points),
            )
        case AnswerType.FINAL:
            key = _final_key(part, bundles)
            bundle_id = bundles.part_solvers.get(part.id)
            return PartSpec(
                id=part.id,
                label=part.label,
                points=part.points,
                prompt=prompt,
                answer_type=AnswerType.FINAL,
                final_format=part.final_format,
                final_key=key,
                explanation=exam_prompts.OFFLINE_EXPLANATION,
                stimulus_refs=[bundle_id] if bundle_id is not None else [],
            )
        case None:
            return PartSpec(
                id=part.id,
                label=part.label,
                points=part.points,
                prompt=prompt,
                sub_parts=[_generic_part(sub, bundles) for sub in part.sub_parts],
            )


def generic_draft(question: TemplateQuestion) -> GeneratedQuestionDraft:
    """Build a valid draft for any template question from its structure alone.

    Args:
        question: The template question.

    Returns:
        A draft with the template's parts, tie-free solver bundles and matching keys.
    """
    bundles = _Bundles()
    parts = [_generic_part(part, bundles) for part in question.parts]
    return GeneratedQuestionDraft(
        prompt=exam_prompts.OFFLINE_QUESTION_PROMPT.format(topic=question.topic),
        topic=question.topic,
        choose_k=question.choose_k,
        solver_bundles=bundles.solver_bundles,
        part_solvers=bundles.part_solvers,
        parts=parts,
    )
