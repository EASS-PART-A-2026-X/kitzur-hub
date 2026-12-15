"""Mock exam contracts: solver inputs, generated drafts, solved answers, warnings and streams."""

from typing import Any

import pytest
from pydantic import TypeAdapter, ValidationError

from kitzur_contracts.exam_stream import (
    ExamExcerpt,
    GenerateQuestionRequest,
    GenerateQuestionResult,
    GenerateQuestionStreamEvent,
    ParentQuestionContext,
    SolvePartsRequest,
    SolvePartsResult,
    SolvePartsStreamEvent,
)
from kitzur_contracts.limits import MAX_STIMULI, SOLVER_CAPACITY_MAX, TABLE_ROWS_MAX
from kitzur_contracts.mock_exams import (
    ExamWarning,
    ExamWarningCode,
    GeneratedQuestionDraft,
    SolvedPartAnswer,
    SolvePartsDraft,
)
from kitzur_contracts.solver_inputs import (
    SOLVER_INPUT_KIND,
    BfsSolverInput,
    DfsSolverInput,
    HuffmanSolverInput,
    HuffmanTieRule,
    KmpSolverInput,
    KnapsackSolverInput,
    MstThresholdSolverInput,
    PrimSolverInput,
    SolverInput,
    SolverInputKind,
)
from kitzur_contracts.templates import SolverKind

SOLVER_INPUT = TypeAdapter(SolverInput)
GENERATE_EVENT = TypeAdapter(GenerateQuestionStreamEvent)
SOLVE_EVENT = TypeAdapter(SolvePartsStreamEvent)

KNAPSACK = {
    "kind": "knapsack_01",
    "items": [{"id": "A", "weight": 2, "value": 3}, {"id": "B", "weight": 3, "value": 4}],
    "capacity": 5,
    "title": "Items",
    "item_col": "Item",
    "weight_col": "Weight",
    "value_col": "Value",
}
KMP = {"kind": "kmp_prefix", "pattern": "ababaca", "title": "Pattern"}
EDGES = [{"u": "A", "v": "B", "weight": 1}, {"u": "B", "v": "C", "weight": 2.5}]
PRIM = {"kind": "prim", "nodes": ["A", "B", "C"], "edges": EDGES, "start": "A", "title": "G"}
THRESHOLD = {
    "kind": "mst_threshold",
    "nodes": ["A", "B", "C"],
    "edges": EDGES,
    "variable_u": "A",
    "variable_v": "C",
    "title": "G",
}
HUFFMAN = {
    "kind": "huffman",
    "symbols": [{"symbol": "a", "frequency": 5}, {"symbol": "b", "frequency": 2}],
    "title": "Frequencies",
    "symbol_col": "Symbol",
    "freq_col": "Frequency",
}
ADJ = {"A": ["B"], "B": ["A"]}
BFS = {"kind": "bfs", "nodes": ["A", "B"], "adjacency": ADJ, "start": "A", "title": "G"}
DFS = {**BFS, "kind": "dfs", "visit_all": True}

SOLVER_PART = {
    "id": "a",
    "label": "א",
    "points": 10,
    "answer_type": "final",
    "final_format": "number",
    "final_key": {"format": "number", "value": 7},
    "stimulus_refs": ["s1"],
}
CHOICE_PART = {
    "id": "b",
    "label": "ב",
    "points": 5,
    "answer_type": "choice",
    "options": ["yes", "no"],
    "correct_index": 0,
}
TEXT = {"id": "t1", "kind": "text", "title": "Story", "body": "A thief packs a bag"}
DRAFT = {
    "prompt": "A thief packs a bag",
    "topic": "Knapsack",
    "stimuli": [TEXT],
    "solver_bundles": {"s1": KNAPSACK},
    "part_solvers": {"a": "s1"},
    "parts": [SOLVER_PART, CHOICE_PART],
}


def _draft(**changes: Any) -> GeneratedQuestionDraft:
    """Validate the sample draft with some fields replaced."""
    return GeneratedQuestionDraft.model_validate({**DRAFT, **changes})


@pytest.mark.parametrize(
    ("data", "model"),
    [
        (KNAPSACK, KnapsackSolverInput),
        (KMP, KmpSolverInput),
        (PRIM, PrimSolverInput),
        (THRESHOLD, MstThresholdSolverInput),
        (HUFFMAN, HuffmanSolverInput),
        (BFS, BfsSolverInput),
        (DFS, DfsSolverInput),
    ],
)
def test_solver_input_union_picks_model_by_kind(data: dict[str, Any], model: type) -> None:
    """Each sample parses into its own model through the ``kind`` discriminator."""
    assert isinstance(SOLVER_INPUT.validate_python(data), model)


def test_solver_input_defaults() -> None:
    """Optional fields default to the exam's usual reading."""
    threshold = MstThresholdSolverInput.model_validate(THRESHOLD)
    huffman = HuffmanSolverInput.model_validate(HUFFMAN)
    bfs = BfsSolverInput.model_validate(BFS)
    dfs = DfsSolverInput.model_validate({**DFS, "visit_all": False})
    assert threshold.variable_label == "X"
    assert huffman.tie_rule == HuffmanTieRule.LEXICOGRAPHIC
    assert not bfs.directed
    assert not dfs.visit_all
    assert KmpSolverInput.model_validate(KMP).label is None


@pytest.mark.parametrize(
    "data",
    [
        {**KNAPSACK, "kind": "knapsack"},
        {**KNAPSACK, "extra": 1},
        {**KNAPSACK, "items": []},
        {**KNAPSACK, "capacity": 0},
        {**KNAPSACK, "capacity": SOLVER_CAPACITY_MAX + 1},
        {**KNAPSACK, "items": [{"id": "A", "weight": 0, "value": 1}]},
        {**KNAPSACK, "items": [{"id": "A", "weight": 1, "value": -1}]},
        {**KNAPSACK, "items": [{"id": f"i{n}", "weight": 1, "value": 1} for n in range(31)]},
        {**KNAPSACK, "title": ""},
        {**KMP, "pattern": ""},
        {**KMP, "pattern": "a" * 201},
        {**PRIM, "edges": []},
        {**PRIM, "nodes": []},
        {**PRIM, "edges": [{"u": "A", "v": "B", "weight": float("nan")}]},
        {**HUFFMAN, "symbols": [{"symbol": "a", "frequency": 1}]},
        {**HUFFMAN, "symbols": [{"symbol": "a", "frequency": 0}, {"symbol": "b", "frequency": 1}]},
        {**HUFFMAN, "tie_rule": "newest_first"},
        {**THRESHOLD, "variable_label": ""},
        {**BFS, "start": ""},
    ],
)
def test_solver_input_rejects_malformed(data: dict[str, Any]) -> None:
    """Unknown kinds, extra fields and values out of bounds are schema errors."""
    with pytest.raises(ValidationError):
        SOLVER_INPUT.validate_python(data)


def test_solver_input_bounds_follow_the_stimulus() -> None:
    """A knapsack can have as many items as a table has rows, and no more."""
    items = [{"id": f"i{n}", "weight": 1, "value": 1} for n in range(TABLE_ROWS_MAX)]
    assert len(KnapsackSolverInput.model_validate({**KNAPSACK, "items": items}).items) == 30


def test_every_solver_kind_maps_to_an_input_kind() -> None:
    """Every solver kind except ``none`` has an instance kind; both knapsack kinds share one."""
    assert set(SOLVER_INPUT_KIND) == set(SolverKind) - {SolverKind.NONE}
    assert set(SOLVER_INPUT_KIND.values()) == set(SolverInputKind)
    knapsack = {SolverKind.KNAPSACK_01_VALUE, SolverKind.KNAPSACK_01_ITEMS}
    assert {SOLVER_INPUT_KIND[kind] for kind in knapsack} == {SolverInputKind.KNAPSACK_01}


def test_draft_accepts_bundles_and_part_solvers() -> None:
    """A draft keeps its bundles typed and its part to bundle map."""
    draft = _draft()
    assert isinstance(draft.solver_bundles["s1"], KnapsackSolverInput)
    assert draft.part_solvers == {"a": "s1"}


def test_draft_allows_refs_to_a_parent_stimulus() -> None:
    """Shared parent stimuli are resolved in the pipeline, so an unknown ref is not rejected."""
    choice = {**CHOICE_PART, "stimulus_refs": ["parent_s1"]}
    assert _draft(parts=[SOLVER_PART, choice]).parts[1].stimulus_refs == ["parent_s1"]


def test_draft_shared_bundle_serves_two_parts() -> None:
    """Two parts may be solved on one bundle (knapsack value and items)."""
    items = {
        **SOLVER_PART,
        "id": "c",
        "final_format": "sequence",
        "final_key": {"format": "sequence", "items": ["A", "B"], "ordered": False},
    }
    draft = _draft(parts=[SOLVER_PART, items], part_solvers={"a": "s1", "c": "s1"})
    assert set(draft.part_solvers.values()) == {"s1"}


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"stimuli": [{**TEXT, "id": "s1"}]}, "used by both stimuli and solver_bundles"),
        (
            {
                "stimuli": [{**TEXT, "id": f"t{n}"} for n in range(MAX_STIMULI)],
                "solver_bundles": {"s1": KNAPSACK},
            },
            "at most 8 stimuli",
        ),
        ({"part_solvers": {"zz": "s1"}}, "not answerable parts"),
        ({"part_solvers": {"a": "s9"}}, "not in solver_bundles"),
        ({"parts": [SOLVER_PART, {**CHOICE_PART, "id": "a"}]}, "Part ids must be unique"),
        ({"choose_k": 2}, "choose_k must be between 1 and 1"),
        ({"stimuli": [TEXT, TEXT]}, "Stimulus ids must be unique"),
    ],
)
def test_draft_rejects_broken_structure(changes: dict[str, Any], message: str) -> None:
    """Each draft rule raises its own message."""
    with pytest.raises(ValidationError, match=message):
        _draft(**changes)


def test_draft_part_solvers_must_name_a_leaf_not_a_container() -> None:
    """A container part is not answered, so it cannot be solved on a bundle."""
    container = {
        "id": "c",
        "label": "ג",
        "points": 10,
        "stimulus_refs": ["s1"],
        "sub_parts": [{**SOLVER_PART, "id": "c1", "stimulus_refs": []}],
    }
    assert _draft(parts=[container], part_solvers={"c1": "s1"}).part_solvers == {"c1": "s1"}
    with pytest.raises(ValidationError, match="not answerable parts"):
        _draft(parts=[container], part_solvers={"c": "s1"})


def test_solved_part_answer_shapes() -> None:
    """A choice answer has an index; a final answer has a key."""
    choice = SolvedPartAnswer(part_id="b", answer_type="choice", chosen_index=1)
    final = SolvedPartAnswer.model_validate(
        {"part_id": "a", "answer_type": "final", "final_key": {"format": "number", "value": 7}}
    )
    assert choice.chosen_index == 1
    assert final.final_key is not None


@pytest.mark.parametrize(
    "data",
    [
        {"part_id": "b", "answer_type": "choice"},
        {
            "part_id": "b",
            "answer_type": "choice",
            "chosen_index": 0,
            "final_key": SOLVER_PART["final_key"],
        },
        {"part_id": "a", "answer_type": "final"},
        {"part_id": "a", "answer_type": "final", "chosen_index": 0},
        {"part_id": "a", "answer_type": "rubric"},
        {"part_id": "b", "answer_type": "choice", "chosen_index": -1},
    ],
)
def test_solved_part_answer_rejects_wrong_shape(data: dict[str, Any]) -> None:
    """The filled field must match the answer type, and rubric parts are never double-solved."""
    with pytest.raises(ValidationError):
        SolvedPartAnswer.model_validate(data)


def test_solve_parts_draft_answers_each_part_once() -> None:
    """Answers are unique by part and at least one is given."""
    answer = {"part_id": "b", "answer_type": "choice", "chosen_index": 0}
    assert len(SolvePartsDraft.model_validate({"answers": [answer]}).answers) == 1
    with pytest.raises(ValidationError, match="Answer part ids must be unique"):
        SolvePartsDraft.model_validate({"answers": [answer, answer]})
    with pytest.raises(ValidationError):
        SolvePartsDraft.model_validate({"answers": []})


def test_exam_warning() -> None:
    """A warning names its code, question and optional part, and rejects unknown codes."""
    warning = ExamWarning(code="cap_adjusted", question_id="q1", detail="Cap lowered to 90")
    assert warning.code == ExamWarningCode.CAP_ADJUSTED
    assert warning.part_id is None
    with pytest.raises(ValidationError):
        ExamWarning.model_validate({"code": "other", "question_id": "q1", "detail": "x"})
    with pytest.raises(ValidationError):
        ExamWarning.model_validate({"code": "cap_adjusted", "question_id": "q1", "detail": ""})


TEMPLATE_QUESTION = {
    "id": "q1",
    "topic": "Knapsack",
    "parts": [
        {
            "id": "a",
            "label": "א",
            "points": 10,
            "pattern": "Give the best value",
            "answer_type": "final",
            "final_format": "number",
            "solver_kind": "knapsack_01_value",
        }
    ],
}


def test_generate_question_request() -> None:
    """A request carries the template question, a parent's context and lecture excerpts."""
    request = GenerateQuestionRequest.model_validate(
        {
            "course_name": "Algorithms 1",
            "template_question": TEMPLATE_QUESTION,
            "parent_context": {"template_question_id": "q0", "prompt": "Bag", "stimuli": [TEXT]},
            "excerpts": [
                {
                    "lecture_id": 1,
                    "lecture_title": "DP",
                    "segment_index": 0,
                    "timestamp": "00:01:00",
                    "text": "We fill the table row by row",
                }
            ],
        }
    )
    assert isinstance(request.parent_context, ParentQuestionContext)
    assert isinstance(request.excerpts[0], ExamExcerpt)
    assert request.retry_feedback is None
    with pytest.raises(ValidationError):
        GenerateQuestionRequest.model_validate(
            {"course_name": "c", "template_question": TEMPLATE_QUESTION, "extra": 1}
        )


def test_generate_question_stream_events() -> None:
    """The result event carries a typed draft; the other events come from the shared stream."""
    result = GENERATE_EVENT.validate_python({"type": "result", "draft": DRAFT})
    assert isinstance(result, GenerateQuestionResult)
    assert GENERATE_EVENT.validate_python({"type": "progress", "chars": 3}).type == "progress"
    assert GENERATE_EVENT.validate_python({"type": "error", "detail": "x"}).type == "error"
    retry = {"type": "validator_retry", "retry": 1, "reason": "bad"}
    assert GENERATE_EVENT.validate_python(retry).type == "validator_retry"
    with pytest.raises(ValidationError):
        GENERATE_EVENT.validate_python({"type": "result", "draft": {**DRAFT, "parts": []}})


def test_solve_parts_request() -> None:
    """A solve request has public parts only and names each target part once."""
    public = {key: value for key, value in CHOICE_PART.items() if key != "correct_index"}
    body = {"course_name": "c", "prompt": "p", "stimuli": [TEXT], "parts": [public]}
    request = SolvePartsRequest.model_validate({**body, "target_part_ids": ["b"]})
    assert request.target_part_ids == ["b"]
    with pytest.raises(ValidationError, match="Target part ids must be unique"):
        SolvePartsRequest.model_validate({**body, "target_part_ids": ["b", "b"]})
    with pytest.raises(ValidationError):
        SolvePartsRequest.model_validate({**body, "target_part_ids": []})
    with pytest.raises(ValidationError):
        SolvePartsRequest.model_validate({**body, "parts": [CHOICE_PART], "target_part_ids": ["b"]})


def test_solve_parts_stream_events() -> None:
    """The result event carries the typed solution."""
    answer = {"part_id": "b", "answer_type": "choice", "chosen_index": 0}
    event = SOLVE_EVENT.validate_python({"type": "result", "solution": {"answers": [answer]}})
    assert isinstance(event, SolvePartsResult)
    assert SOLVE_EVENT.validate_python({"type": "started", "model": "test"}).type == "started"
    with pytest.raises(ValidationError):
        SOLVE_EVENT.validate_python({"type": "result", "solution": {"answers": []}})
