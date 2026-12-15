"""The keyless offline models of the mock exam agents: demo questions and agreeing solutions.

For the four demo template questions the offline model returns hand-written Algorithms 1 variants
(``offline_exams.json``) whose solver bundles have one right answer each. Any other template
question gets a generic draft built from its structure, so pipeline tests can use any template.
"""

from dataclasses import dataclass, field
from pathlib import Path

from kitzur_contracts.exam_stream import (
    ExamExcerpt,
    GenerateQuestionRequest,
    ParentQuestionContext,
    SolvePartsRequest,
)
from kitzur_contracts.final_keys import FinalFormat, FinalKey
from kitzur_contracts.limits import MAX_STIMULI
from kitzur_contracts.mock_exams import GeneratedQuestionDraft, SolvedPartAnswer, SolvePartsDraft
from kitzur_contracts.questions import AnswerType, PartGrounding, PartSpec, RubricItem
from kitzur_contracts.solver_inputs import SolverInput
from kitzur_contracts.stimuli import FORBID
from kitzur_contracts.templates import (
    ExamTemplateSpec,
    SolverKind,
    TemplatePart,
    TemplateQuestion,
    template_leaf_parts,
)
from pydantic import BaseModel

from app import exam_prompts
from app.exam_shapes import public_leaves, question_shape
from app.offline import OFFLINE_TEMPLATE_ARGS

# A rubric's points are split in steps of half a point, the finest the demo exam uses.
RUBRIC_POINT_STEP = 0.5
# A grounding quote short enough to read in a "rewatch" link, cut at a word boundary.
OFFLINE_QUOTE_CHARS = 80
WORD_BREAK = " "
# A generic draft names each solver bundle by its instance kind, so both knapsack parts share one.
OFFLINE_BUNDLE_ID = "b_{kind}"
RUBRIC_ITEM_ID = "r{number}"
CORRECT_OPTION = 0


class SolverExample(BaseModel):
    """A solver instance with one right answer, and that answer."""

    model_config = FORBID

    bundle: SolverInput
    key: FinalKey


class OfflineExamData(BaseModel):
    """The offline model's data: demo drafts, traversal examples and generic final keys."""

    model_config = FORBID

    drafts: dict[str, GeneratedQuestionDraft]
    traversals: dict[SolverKind, SolverExample]
    final_keys: dict[FinalFormat, FinalKey]


# Validated once at import, so a broken file fails the service at startup, not mid-stream.
OFFLINE_EXAMS = OfflineExamData.model_validate_json(
    Path(__file__).with_name("offline_exams.json").read_text(encoding="utf-8")
)
DEMO_QUESTIONS = {
    question.id: question
    for question in ExamTemplateSpec.model_validate_json(OFFLINE_TEMPLATE_ARGS).questions
}


def _demo_examples() -> dict[SolverKind, SolverExample]:
    """Collect one checked example per solver kind from the demo drafts and the traversals.

    Returns:
        The example each generic solver part reuses.
    """
    examples = dict(OFFLINE_EXAMS.traversals)
    for question_id, question in DEMO_QUESTIONS.items():
        draft = OFFLINE_EXAMS.drafts[question_id]
        leaves = {leaf.id: leaf for part in draft.parts for leaf in (part.sub_parts or [part])}
        for leaf in template_leaf_parts(question.parts):
            key = leaves[leaf.id].final_key
            if leaf.solver_kind != SolverKind.NONE and key is not None:
                bundle = draft.solver_bundles[draft.part_solvers[leaf.id]]
                examples[leaf.solver_kind] = SolverExample(bundle=bundle, key=key)
    return examples


SOLVER_EXAMPLES = _demo_examples()


def split_points(total: float, count: int = len(exam_prompts.OFFLINE_RUBRIC_TEXTS)) -> list[float]:
    """Split a part's points into rubric item points that add up exactly.

    Args:
        total: The part's points.
        count: How many items to aim for.

    Returns:
        ``count`` positive points (the last one takes the rest), or one item when too small.
    """
    step = int(total / RUBRIC_POINT_STEP) // count * RUBRIC_POINT_STEP
    if step <= 0:
        return [total]
    return [step] * (count - 1) + [total - step * (count - 1)]


@dataclass
class _Bundles:
    """The solver bundles a generic draft collects while its parts are built."""

    solver_bundles: dict[str, SolverInput] = field(default_factory=dict)
    part_solvers: dict[str, str] = field(default_factory=dict)


def _rubric(points: float) -> list[RubricItem]:
    """Build the generic rubric items of a part worth ``points``."""
    # A part too small to split gets one item, so the texts may outnumber the points.
    pairs = zip(exam_prompts.OFFLINE_RUBRIC_TEXTS, split_points(points), strict=False)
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
    fields: dict[str, object] = {
        "id": part.id,
        "label": part.label,
        "points": part.points,
        "prompt": exam_prompts.OFFLINE_PART_PROMPT.format(label=part.label),
        "answer_type": part.answer_type,
    }
    match part.answer_type:
        case AnswerType.CHOICE:
            fields["options"] = list(exam_prompts.OFFLINE_CHOICE_OPTIONS)
            fields["correct_index"] = CORRECT_OPTION
        case AnswerType.RUBRIC:
            fields["model_solution"] = exam_prompts.OFFLINE_MODEL_SOLUTION
            fields["rubric"] = _rubric(part.points)
        case AnswerType.FINAL:
            fields["final_format"] = part.final_format
            fields["final_key"] = _final_key(part, bundles)
            fields["explanation"] = exam_prompts.OFFLINE_EXPLANATION
            if part.id in bundles.part_solvers:
                fields["stimulus_refs"] = [bundles.part_solvers[part.id]]
        case None:
            fields["sub_parts"] = [_generic_part(sub, bundles) for sub in part.sub_parts]
    return PartSpec.model_validate(fields)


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


def grounding_quote(text: str) -> str | None:
    """Cut a verbatim quote of at most ``OFFLINE_QUOTE_CHARS`` from the start of an excerpt.

    Args:
        text: The excerpt text.

    Returns:
        A non-empty prefix of the text ending at a word boundary, or None for a blank text.
    """
    text = text.strip()
    if len(text) <= OFFLINE_QUOTE_CHARS:
        return text or None
    head = text[:OFFLINE_QUOTE_CHARS]
    cut = head.rfind(WORD_BREAK)
    return (head[:cut] if cut > 0 else head).rstrip()


def _grounded(part: PartSpec, grounding: PartGrounding) -> PartSpec:
    """Attach the grounding to a part's leaves."""
    if part.sub_parts:
        return part.model_copy(
            update={"sub_parts": [_grounded(s, grounding) for s in part.sub_parts]}
        )
    return part.model_copy(update={"grounding": grounding})


def _with_parent(part: PartSpec, parent: ParentQuestionContext) -> PartSpec:
    """Make a part show the shared parent question's stimuli too."""
    refs = list(dict.fromkeys([*part.stimulus_refs, *(s.id for s in parent.stimuli)]))
    return part.model_copy(update={"stimulus_refs": refs[:MAX_STIMULI]})


def finish_draft(
    draft: GeneratedQuestionDraft, request: GenerateQuestionRequest
) -> GeneratedQuestionDraft:
    """Ground a draft in the first excerpt and point it at a shared parent's stimuli.

    Args:
        draft: The demo or generic draft.
        request: The generation request.

    Returns:
        The draft, validated again.
    """
    parts = list(draft.parts)
    parent = request.parent_context
    if parent is not None and parent.stimuli:
        parts[0] = _with_parent(parts[0], parent)
    first: ExamExcerpt | None = request.excerpts[0] if request.excerpts else None
    quote = grounding_quote(first.text) if first is not None else None
    if first is not None and quote is not None:
        grounding = PartGrounding(
            lecture_id=first.lecture_id,
            segment_index=first.segment_index,
            timestamp=first.timestamp,
            quote=quote,
        )
        parts = [_grounded(part, grounding) for part in parts]
    return GeneratedQuestionDraft.model_validate(
        draft.model_copy(update={"parts": parts}).model_dump()
    )


def offline_draft(request: GenerateQuestionRequest) -> GeneratedQuestionDraft:
    """Return the offline draft for a request: the demo variant when the template matches.

    Args:
        request: The generation request.

    Returns:
        The finished draft.
    """
    question = request.template_question
    demo = DEMO_QUESTIONS.get(question.id)
    if demo is not None and question_shape(demo) == question_shape(question):
        return finish_draft(OFFLINE_EXAMS.drafts[question.id], request)
    return finish_draft(generic_draft(question), request)


def offline_solution(request: SolvePartsRequest) -> SolvePartsDraft:
    """Answer the target parts the way the generic draft keys them.

    Args:
        request: The solve request.

    Returns:
        The first option for a choice part, the generic key of its format for a final part.
    """
    leaves = public_leaves(request.parts)
    answers = []
    for part_id in request.target_part_ids:
        leaf = leaves[part_id]
        if leaf.answer_type == AnswerType.CHOICE:
            answers.append(
                SolvedPartAnswer(
                    part_id=part_id, answer_type=AnswerType.CHOICE, chosen_index=CORRECT_OPTION
                )
            )
        elif leaf.answer_type == AnswerType.FINAL and leaf.final_format is not None:
            key = OFFLINE_EXAMS.final_keys[leaf.final_format]
            answers.append(
                SolvedPartAnswer(part_id=part_id, answer_type=AnswerType.FINAL, final_key=key)
            )
    return SolvePartsDraft(answers=answers)
