"""The keyless offline models' exam data: demo drafts and one checked example per solver.

For the four demo template questions the offline model returns hand-written Algorithms 1 variants
(``offline_exams.json``) whose solver bundles have one right answer each.
"""

from pathlib import Path

from kitzur_contracts.final_keys import FinalFormat, FinalKey
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.questions import leaf_parts
from kitzur_contracts.solver_inputs import SolverInput
from kitzur_contracts.stimuli import FORBID
from kitzur_contracts.templates import ExamTemplateSpec, SolverKind, template_leaf_parts
from pydantic import BaseModel

from app.offline import OFFLINE_TEMPLATE_ARGS

# The offline model keys every choice part on its first option, and the solver picks it back.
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
        leaves = {leaf.id: leaf for leaf in leaf_parts(draft.parts)}
        for leaf in template_leaf_parts(question.parts):
            key = leaves[leaf.id].final_key
            if leaf.solver_kind != SolverKind.NONE and key is not None:
                bundle = draft.solver_bundles[draft.part_solvers[leaf.id]]
                examples[leaf.solver_kind] = SolverExample(bundle=bundle, key=key)
    return examples


SOLVER_EXAMPLES = _demo_examples()
