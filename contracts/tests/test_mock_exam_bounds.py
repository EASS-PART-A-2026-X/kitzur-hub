"""Mock exam contract bounds: solver input limits, solve request targets, closed result events."""

from itertools import combinations
from typing import Any

import pytest
from pydantic import TypeAdapter, ValidationError

from kitzur_contracts.exam_stream import (
    GenerateQuestionResult,
    SolvePartsRequest,
    SolvePartsResult,
)
from kitzur_contracts.final_keys import EdgeNode
from kitzur_contracts.limits import (
    CHOICE_OPTIONS_MAX,
    COURSE_NAME_MAX,
    GRAPH_EDGES_MAX,
    GRAPH_NODES_MAX,
    MAX_SUB_PARTS,
    SHORT_ID_MAX,
    SOLVER_FREQUENCY_MAX,
    SOLVER_FREQUENCY_MIN,
    SOLVER_KMP_PATTERN_MAX,
    SOLVER_MST_FIXED_EDGES_MAX,
    SOLVER_WEIGHT_MAX,
)
from kitzur_contracts.mock_exams import SolvedPartAnswer
from kitzur_contracts.solver_inputs import (
    BfsSolverInput,
    DfsSolverInput,
    HuffmanSymbolSpec,
    KmpSolverInput,
    MstThresholdSolverInput,
    SolverItemId,
    WeightedEdgeSpec,
)

NODE_ID = TypeAdapter(EdgeNode)
ITEM_ID = TypeAdapter(SolverItemId)

KMP = {"kind": "kmp_prefix", "pattern": "ababaca", "title": "Pattern"}
THRESHOLD = {
    "kind": "mst_threshold",
    "nodes": ["A", "B", "C"],
    "edges": [{"u": "A", "v": "B", "weight": 1}],
    "variable_u": "A",
    "variable_v": "C",
    "title": "G",
}
BFS = {"kind": "bfs", "nodes": ["A", "B"], "adjacency": {"A": ["B"]}, "start": "A", "title": "G"}
DFS = {**BFS, "kind": "dfs"}

CHOICE = {"id": "a", "label": "א", "points": 5, "answer_type": "choice", "options": ["x", "y"]}
FINAL = {"id": "b", "label": "ב", "points": 5, "answer_type": "final", "final_format": "number"}
RUBRIC = {"id": "c", "label": "ג", "points": 5, "answer_type": "rubric"}
CONTAINER = {"id": "d", "label": "ד", "points": 5, "sub_parts": [{**FINAL, "id": "d1"}]}
REQUEST = {"course_name": "Alg", "prompt": "p", "parts": [CHOICE, FINAL, RUBRIC, CONTAINER]}


def _adjacency(count: int, *, both_ways: bool = False) -> dict[str, list[str]]:
    """Return neighbour lists of ``count`` distinct node pairs, listed one way or both ways."""
    nodes = [f"n{index}" for index in range(GRAPH_NODES_MAX)]
    adjacency: dict[str, list[str]] = {}
    for u, v in list(combinations(nodes, 2))[:count]:
        adjacency.setdefault(u, []).append(v)
        if both_ways:
            adjacency.setdefault(v, []).append(u)
    return adjacency


def test_kmp_pattern_fits_a_sequence_key() -> None:
    """A pattern has at most one prefix entry per key item."""
    pattern = "a" * SOLVER_KMP_PATTERN_MAX
    assert KmpSolverInput.model_validate({**KMP, "pattern": pattern}).pattern == pattern
    with pytest.raises(ValidationError):
        KmpSolverInput.model_validate({**KMP, "pattern": pattern + "a"})


def test_mst_fixed_edges_leave_room_for_the_variable_edge() -> None:
    """Fixed edges plus the variable edge fit one graph stimulus."""
    edges = [{"u": "A", "v": f"n{index}", "weight": 1} for index in range(GRAPH_EDGES_MAX)]
    fits = {**THRESHOLD, "edges": edges[:SOLVER_MST_FIXED_EDGES_MAX]}
    assert len(MstThresholdSolverInput.model_validate(fits).edges) == SOLVER_MST_FIXED_EDGES_MAX
    with pytest.raises(ValidationError):
        MstThresholdSolverInput.model_validate({**THRESHOLD, "edges": edges})


@pytest.mark.parametrize("model", [BfsSolverInput, DfsSolverInput])
def test_traversal_edges_fit_a_graph_stimulus(model: type[BfsSolverInput]) -> None:
    """At most ``GRAPH_EDGES_MAX`` edges; an undirected edge listed both ways counts once."""
    base = BFS if model is BfsSolverInput else DFS
    assert model.model_validate({**base, "adjacency": _adjacency(GRAPH_EDGES_MAX)})
    both_ways = _adjacency(GRAPH_EDGES_MAX, both_ways=True)
    assert model.model_validate({**base, "adjacency": both_ways})
    with pytest.raises(
        ValidationError, match=f"at most {GRAPH_EDGES_MAX} edges, got {GRAPH_EDGES_MAX + 1}"
    ):
        model.model_validate({**base, "adjacency": _adjacency(GRAPH_EDGES_MAX + 1)})


@pytest.mark.parametrize("model", [BfsSolverInput, DfsSolverInput])
def test_directed_edges_count_each_direction(model: type[BfsSolverInput]) -> None:
    """In a directed graph, u to v and v to u are two edges."""
    base = BFS if model is BfsSolverInput else DFS
    pairs = GRAPH_EDGES_MAX // 2 + 1
    there_and_back = _adjacency(pairs, both_ways=True)
    assert model.model_validate({**base, "adjacency": there_and_back})
    with pytest.raises(ValidationError, match=f"edges, got {2 * pairs}"):
        model.model_validate({**base, "adjacency": there_and_back, "directed": True})


@pytest.mark.parametrize(
    "weight",
    [SOLVER_WEIGHT_MAX + 1, -SOLVER_WEIGHT_MAX - 1, 1e300, float("inf"), float("nan")],
)
def test_edge_weight_is_bounded(weight: float) -> None:
    """Edge weights are finite and short enough to label an edge."""
    with pytest.raises(ValidationError):
        WeightedEdgeSpec.model_validate({"u": "A", "v": "B", "weight": weight})


def test_edge_weight_extremes_are_allowed() -> None:
    """Both ends of the weight range are valid."""
    for weight in (SOLVER_WEIGHT_MAX, -SOLVER_WEIGHT_MAX, 0):
        assert WeightedEdgeSpec(u="A", v="B", weight=weight).weight == weight


@pytest.mark.parametrize(
    "frequency", [0, 1e-25, SOLVER_FREQUENCY_MAX * 2, float("inf"), float("nan")]
)
def test_frequency_is_bounded(frequency: float) -> None:
    """Frequencies are finite, not vanishingly small, and short enough for a table cell."""
    with pytest.raises(ValidationError):
        HuffmanSymbolSpec.model_validate({"symbol": "a", "frequency": frequency})


def test_frequency_extremes_are_allowed() -> None:
    """Both ends of the frequency range are valid."""
    for frequency in (SOLVER_FREQUENCY_MIN, SOLVER_FREQUENCY_MAX):
        assert HuffmanSymbolSpec(symbol="a", frequency=frequency).frequency == frequency


@pytest.mark.parametrize("node", ["a b", "a-b", "a,b", "(a)", "a>b", "", "n" * (SHORT_ID_MAX + 1)])
def test_solver_node_id_rejects_key_separators(node: str) -> None:
    """A graph node cannot hold a character the edge list or sequence parser splits on."""
    with pytest.raises(ValidationError):
        NODE_ID.validate_python(node)


@pytest.mark.parametrize("item", ["a b", "a,b", "a;b", "[a]", "", "i" * (SHORT_ID_MAX + 1)])
def test_solver_item_id_rejects_key_separators(item: str) -> None:
    """An item or symbol cannot hold a character the sequence parser splits on."""
    with pytest.raises(ValidationError):
        ITEM_ID.validate_python(item)


def test_solver_ids_accept_plain_names() -> None:
    """Hebrew and plain names pass; an item may hold a dash, a node may not."""
    assert NODE_ID.validate_python("שׁ1") == "שׁ1"
    assert ITEM_ID.validate_python("a-1") == "a-1"


def test_solver_ids_apply_inside_inputs() -> None:
    """Solver inputs use the key-safe ids for nodes, starts, items and symbols."""
    with pytest.raises(ValidationError):
        BfsSolverInput.model_validate({**BFS, "start": "A B"})
    with pytest.raises(ValidationError):
        BfsSolverInput.model_validate({**BFS, "adjacency": {"A": ["B-C"]}})
    with pytest.raises(ValidationError):
        HuffmanSymbolSpec.model_validate({"symbol": "a b", "frequency": 1})


def test_solved_choice_index_is_below_the_option_limit() -> None:
    """A chosen index points at one of at most ``CHOICE_OPTIONS_MAX`` options."""
    answer = {"part_id": "a", "answer_type": "choice"}
    top = CHOICE_OPTIONS_MAX - 1
    assert SolvedPartAnswer.model_validate({**answer, "chosen_index": top}).chosen_index == top
    with pytest.raises(ValidationError):
        SolvedPartAnswer.model_validate({**answer, "chosen_index": CHOICE_OPTIONS_MAX})


def test_solve_request_targets_choice_and_final_leaves() -> None:
    """Choice parts, final parts and final sub-parts are valid targets."""
    request = SolvePartsRequest.model_validate({**REQUEST, "target_part_ids": ["a", "b", "d1"]})
    assert request.target_part_ids == ["a", "b", "d1"]


@pytest.mark.parametrize(
    ("targets", "message"),
    [
        (["zz"], "zz, which are not parts of the question"),
        (["d"], "d, which are not choice or final leaf parts"),
        (["c"], "c, which are not choice or final leaf parts"),
    ],
    ids=["unknown", "container", "rubric"],
)
def test_solve_request_rejects_unsolvable_targets(targets: list[str], message: str) -> None:
    """A target that is missing, a container or a rubric part has no solver answer."""
    with pytest.raises(ValidationError, match=message):
        SolvePartsRequest.model_validate({**REQUEST, "target_part_ids": targets})


@pytest.mark.parametrize(
    ("parts", "message"),
    [
        ([CHOICE, CHOICE], "Part ids must be unique"),
        ([CHOICE, {**CONTAINER, "sub_parts": [{**FINAL, "id": "a"}]}], "Part ids must be unique"),
        ([{**CONTAINER, "sub_parts": [{**CONTAINER, "id": "d2"}]}], "cannot have sub-parts"),
    ],
    ids=["duplicate-top", "duplicate-sub", "too-deep"],
)
def test_solve_request_checks_the_part_tree(parts: list[dict[str, Any]], message: str) -> None:
    """Part ids are unique across the tree and sub-parts are one level deep."""
    with pytest.raises(ValidationError, match=message):
        SolvePartsRequest.model_validate({**REQUEST, "parts": parts, "target_part_ids": ["a"]})


def test_public_part_sub_parts_are_bounded() -> None:
    """A public part holds at most ``MAX_SUB_PARTS`` sub-parts."""
    count = MAX_SUB_PARTS + 1
    subs = [{**FINAL, "id": f"s{index}", "points": 1} for index in range(count)]
    container = {**CONTAINER, "points": count, "sub_parts": subs}
    with pytest.raises(ValidationError):
        SolvePartsRequest.model_validate(
            {**REQUEST, "parts": [container], "target_part_ids": ["s0"]}
        )


def test_solve_request_course_name_is_bounded() -> None:
    """The course name is at most ``COURSE_NAME_MAX`` characters, like the course table."""
    body = {**REQUEST, "course_name": "c" * (COURSE_NAME_MAX + 1), "target_part_ids": ["a"]}
    with pytest.raises(ValidationError):
        SolvePartsRequest.model_validate(body)


@pytest.mark.parametrize("model", [GenerateQuestionResult, SolvePartsResult])
def test_result_events_forbid_extra_fields(model: type[SolvePartsResult]) -> None:
    """A result event with an unknown field is a schema error."""
    with pytest.raises(ValidationError, match="Extra inputs are not permitted"):
        model.model_validate({"type": "result", "extra": 1})
