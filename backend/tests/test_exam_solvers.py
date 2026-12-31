"""Mock exam question verification: shared bundles, canonical keys and every broken link."""

from typing import Any

import pytest
from kitzur_contracts.final_keys import NumberFinalKey, SequenceFinalKey
from kitzur_contracts.mock_exams import GeneratedQuestionDraft
from kitzur_contracts.templates import TemplateQuestion

from app.mock_exams.solvers import verify_and_build_stimuli
from app.mock_exams.stimuli import ExamSolverError
from tests.exam_bundles import HUFFMAN, KNAPSACK, KNAPSACK_TIE

VALUE_PART = {
    "id": "a",
    "label": "א",
    "points": 10,
    "pattern": "Best value",
    "answer_type": "final",
    "final_format": "number",
    "solver_kind": "knapsack_01_value",
}
ITEMS_PART = {
    **VALUE_PART,
    "id": "b",
    "label": "ב",
    "final_format": "sequence",
    "solver_kind": "knapsack_01_items",
}
PROOF_PART = {"id": "c", "label": "ג", "points": 5, "pattern": "Prove", "answer_type": "rubric"}
TEMPLATE = TemplateQuestion.model_validate(
    {"id": "q1", "topic": "Knapsack", "parts": [VALUE_PART, ITEMS_PART, PROOF_PART]}
)
DRAFT_VALUE = {
    "id": "a",
    "label": "א",
    "points": 10,
    "answer_type": "final",
    "final_format": "number",
    "final_key": {"format": "number", "value": 7},
    "stimulus_refs": ["s1"],
}
DRAFT_ITEMS = {
    **DRAFT_VALUE,
    "id": "b",
    "label": "ב",
    "final_format": "sequence",
    "final_key": {"format": "sequence", "items": ["b", "a"]},
}
DRAFT_PROOF = {
    "id": "c",
    "label": "ג",
    "points": 5,
    "answer_type": "rubric",
    "model_solution": "Exchange argument",
    "rubric": [{"id": "r1", "text": "Exchange", "points": 5}],
    "stimulus_refs": ["t1"],
}
TEXT = {"id": "t1", "kind": "text", "title": "Story", "body": "A thief packs a bag"}
DRAFT = {
    "prompt": "A thief packs a bag",
    "topic": "Knapsack",
    "stimuli": [TEXT],
    "solver_bundles": {"s1": KNAPSACK},
    "part_solvers": {"a": "s1", "b": "s1"},
    "parts": [DRAFT_VALUE, DRAFT_ITEMS, DRAFT_PROOF],
}


def _verify(parent_ids: set[str] | None = None, **changes: Any) -> Any:
    """Verify the sample draft with some fields replaced."""
    draft = GeneratedQuestionDraft.model_validate({**DRAFT, **changes})
    return verify_and_build_stimuli(TEMPLATE, draft, parent_ids)


def test_shared_bundle_verifies_value_and_items() -> None:
    """One knapsack bundle backs both parts; the solver's keys replace the AI's."""
    content = _verify()
    assert content.solver_parts_verified == 2
    assert [s.id for s in content.stimuli] == ["t1", "s1"]
    value, items, proof = content.parts
    assert value.final_key == NumberFinalKey(format="number", value=7)
    assert items.final_key == SequenceFinalKey(format="sequence", items=["A", "B"], ordered=False)
    assert proof.model_solution == "Exchange argument"


def test_verified_huffman_key_is_the_canonical_rounding() -> None:
    """An AI key within tolerance is kept as the solver's exact key and tolerance."""
    part = {**VALUE_PART, "solver_kind": "huffman_avg_bits"}
    template = TemplateQuestion.model_validate({"id": "q", "topic": "t", "parts": [part]})
    draft = GeneratedQuestionDraft.model_validate(
        {
            **DRAFT,
            "stimuli": [],
            "solver_bundles": {"s1": HUFFMAN},
            "part_solvers": {"a": "s1"},
            "parts": [{**DRAFT_VALUE, "final_key": {"format": "number", "value": 1.38}}],
        }
    )
    key = verify_and_build_stimuli(template, draft).parts[0].final_key
    assert key == NumberFinalKey(format="number", value=1.375, tolerance=0.01)


def test_key_mismatch_names_the_part_and_solver() -> None:
    """A wrong AI key is rejected with feedback naming the part and the solver kind."""
    wrong = {**DRAFT_VALUE, "final_key": {"format": "number", "value": 6}}
    with pytest.raises(ExamSolverError, match=r"Part 'a': .*knapsack_01_value") as caught:
        _verify(parts=[wrong, DRAFT_ITEMS, DRAFT_PROOF])
    assert "prompt asks for something else" in caught.value.reason


def test_tie_in_the_shared_bundle_rejects_the_items_part() -> None:
    """A tie leaves the value part fine but makes the items part ambiguous."""
    tie = KNAPSACK_TIE
    value = {**DRAFT_VALUE, "final_key": {"format": "number", "value": 1}}
    items = {**DRAFT_ITEMS, "final_key": {"format": "sequence", "items": ["A"]}}
    with pytest.raises(ExamSolverError, match=r"Part 'b': .*more than one optimal answer"):
        _verify(solver_bundles={"s1": tie}, parts=[value, items, DRAFT_PROOF])


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"part_solvers": {"a": "s1"}}, "'b' \\(knapsack_01_items\\) has no entry in part_solvers"),
        (
            {"part_solvers": {"a": "s1", "b": "s1", "c": "s1"}},
            "part_solvers names parts c, which have no solver",
        ),
        (
            {"solver_bundles": {"s1": KNAPSACK, "s9": KNAPSACK}},
            "Solver bundles s9 are not used by any solver part",
        ),
        (
            {"parts": [DRAFT_VALUE, {**DRAFT_ITEMS, "stimulus_refs": ["t1"]}, DRAFT_PROOF]},
            "neither it nor its parent part shows",
        ),
        ({"parts": [DRAFT_VALUE, DRAFT_PROOF], "part_solvers": {"a": "s1"}}, "no answerable part"),
        (
            {"parts": [DRAFT_VALUE, {**DRAFT_PROOF, "id": "b"}], "part_solvers": {"a": "s1"}},
            "needs a final answer",
        ),
        (
            {"parts": [DRAFT_VALUE, DRAFT_ITEMS, {**DRAFT_PROOF, "stimulus_refs": ["zz"]}]},
            "stimuli the question does not have: zz",
        ),
    ],
)
def test_verification_rejects_broken_drafts(changes: dict[str, Any], message: str) -> None:
    """Each missing link between a template solver part and its bundle has its own feedback."""
    with pytest.raises(ExamSolverError, match=message):
        _verify(**changes)


def test_parent_shared_stimulus_refs_resolve() -> None:
    """A part may show a stimulus of the shared parent question."""
    proof = {**DRAFT_PROOF, "stimulus_refs": ["p1"]}
    content = _verify({"p1"}, parts=[DRAFT_VALUE, DRAFT_ITEMS, proof])
    assert content.parts[2].stimulus_refs == ["p1"]
    assert [s.id for s in content.stimuli] == ["t1", "s1"]


def test_bundle_shown_by_the_parent_container_part() -> None:
    """A sub-part solved on a bundle its container shows is verified."""
    container = {"id": "a", "label": "א", "points": 10}
    template_sub = {**VALUE_PART, "id": "a1"}
    container_template = {**container, "pattern": "p", "sub_parts": [template_sub]}
    template = TemplateQuestion.model_validate(
        {"id": "q", "topic": "t", "parts": [container_template]}
    )
    draft_sub = {**DRAFT_VALUE, "id": "a1", "stimulus_refs": []}
    draft = GeneratedQuestionDraft.model_validate(
        {
            **DRAFT,
            "part_solvers": {"a1": "s1"},
            "parts": [{**container, "stimulus_refs": ["s1"], "sub_parts": [draft_sub]}],
        }
    )
    content = verify_and_build_stimuli(template, draft)
    assert content.solver_parts_verified == 1
    assert content.parts[0].sub_parts[0].final_key == NumberFinalKey(format="number", value=7)
