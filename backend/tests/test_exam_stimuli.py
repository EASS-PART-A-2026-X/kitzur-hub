"""Solver bundles drawn as stimuli: one builder per instance kind, and the drawing limits."""

from typing import Any

import pytest
from kitzur_contracts.solver_inputs import SolverInput
from kitzur_contracts.stimuli import GraphStimulus, StringStimulus, TableStimulus
from pydantic import TypeAdapter, ValidationError

from app.mock_exams.stimuli import ExamSolverError, build_stimulus

SOLVER_INPUT = TypeAdapter(SolverInput)
EDGES = [
    {"u": "A", "v": "B", "weight": 1},
    {"u": "B", "v": "C", "weight": 2.5},
    {"u": "A", "v": "C", "weight": 9},
]


def _build(data: dict[str, Any], stimulus_id: str = "s1") -> Any:
    """Parse a bundle and draw it."""
    return build_stimulus(stimulus_id, SOLVER_INPUT.validate_python(data))


def _edges(graph: GraphStimulus) -> list[tuple[str, str, str | None]]:
    """List a graph's edges as plain tuples."""
    return [(edge.source, edge.target, edge.weight) for edge in graph.edges]


def test_knapsack_draws_a_table_with_the_capacity() -> None:
    """One row per item, in input order, and the capacity in the caption."""
    table = _build(
        {
            "kind": "knapsack_01",
            "items": [{"id": "A", "weight": 2, "value": 3}, {"id": "B", "weight": 3, "value": 0}],
            "capacity": 5,
            "title": "Items",
            "item_col": "פריט",
            "weight_col": "משקל",
            "value_col": "ערך",
        }
    )
    assert isinstance(table, TableStimulus)
    assert table.id == "s1"
    assert table.headers == ["פריט", "משקל", "ערך"]
    assert table.rows == [["A", "2", "3"], ["B", "3", "0"]]
    assert table.caption == "W = 5"


def test_huffman_draws_frequencies_as_written() -> None:
    """Whole numbers lose their ``.0`` and decimals stay as typed."""
    table = _build(
        {
            "kind": "huffman",
            "symbols": [{"symbol": "a", "frequency": 5.0}, {"symbol": "b", "frequency": 0.25}],
            "title": "Frequencies",
            "symbol_col": "Symbol",
            "freq_col": "Frequency",
        }
    )
    assert isinstance(table, TableStimulus)
    assert table.headers == ["Symbol", "Frequency"]
    assert table.rows == [["a", "5"], ["b", "0.25"]]
    assert table.caption is None


def test_kmp_draws_an_indexed_string() -> None:
    """The pattern is shown letter by letter with its label."""
    string = _build({"kind": "kmp_prefix", "pattern": "abab", "title": "P", "label": "P ="})
    assert isinstance(string, StringStimulus)
    assert (string.value, string.label, string.indexed) == ("abab", "P =", True)


def test_prim_draws_an_undirected_weighted_graph() -> None:
    """Node labels are the ids and weights read as a student writes them."""
    graph = _build(
        {"kind": "prim", "nodes": ["A", "B", "C"], "edges": EDGES, "start": "A", "title": "G"}
    )
    assert isinstance(graph, GraphStimulus)
    assert not graph.directed
    assert [(node.id, node.label) for node in graph.nodes] == [("A", "A"), ("B", "B"), ("C", "C")]
    assert _edges(graph) == [("A", "B", "1"), ("B", "C", "2.5"), ("A", "C", "9")]


def test_threshold_draws_the_variable_edge_instead_of_a_fixed_one() -> None:
    """A fixed edge on the variable edge's ends is dropped, as the solver ignores it."""
    graph = _build(
        {
            "kind": "mst_threshold",
            "nodes": ["A", "B", "C"],
            "edges": EDGES,
            "variable_u": "C",
            "variable_v": "A",
            "variable_label": "Y",
            "title": "G",
        }
    )
    assert _edges(graph) == [("A", "B", "1"), ("B", "C", "2.5"), ("C", "A", "Y")]


def test_bfs_undirected_draws_each_edge_once() -> None:
    """Both neighbour lists name an undirected edge; the drawing shows it once, first seen."""
    graph = _build(
        {
            "kind": "bfs",
            "nodes": ["A", "B", "C"],
            "adjacency": {"A": ["B", "C"], "B": ["A"], "C": ["A"]},
            "start": "A",
            "title": "G",
        }
    )
    assert not graph.directed
    assert _edges(graph) == [("A", "B", None), ("A", "C", None)]


def test_dfs_directed_keeps_both_directions() -> None:
    """In a directed graph ``A -> B`` and ``B -> A`` are two edges."""
    graph = _build(
        {
            "kind": "dfs",
            "nodes": ["A", "B"],
            "adjacency": {"A": ["B"], "B": ["A"]},
            "directed": True,
            "start": "A",
            "title": "G",
        }
    )
    assert graph.directed
    assert _edges(graph) == [("A", "B", None), ("B", "A", None)]


def test_self_loop_cannot_be_drawn() -> None:
    """The solver accepts a self-loop but a graph stimulus cannot show one."""
    with pytest.raises(ExamSolverError, match="self-loop at 'A'"):
        _build(
            {"kind": "bfs", "nodes": ["A"], "adjacency": {"A": ["A"]}, "start": "A", "title": "G"}
        )


def test_graph_too_large_to_draw_is_rejected_by_the_contract() -> None:
    """A complete graph of 15 vertices has 105 edges: the bundle fails before it is drawn."""
    nodes = [f"v{n:02d}" for n in range(15)]
    adjacency = {node: [other for other in nodes if other != node] for node in nodes}
    bundle = {"kind": "bfs", "nodes": nodes, "adjacency": adjacency, "start": "v00", "title": "G"}
    with pytest.raises(ValidationError, match="at most 100 edges"):
        SOLVER_INPUT.validate_python(bundle)


@pytest.mark.parametrize("kind", ["bfs", "dfs"])
def test_unsorted_neighbours_cannot_be_drawn(kind: str) -> None:
    """A drawing cannot show a scan order, so neighbour lists must be alphabetical."""
    adjacency = {"A": ["C", "B"], "B": ["A"], "C": ["A"]}
    bundle = {"kind": kind, "nodes": ["A", "B", "C"], "adjacency": adjacency, "start": "A"}
    with pytest.raises(ExamSolverError, match="neighbours of 'A' out of order"):
        _build({**bundle, "title": "G"})


@pytest.mark.parametrize(
    ("neighbours", "drawn"),
    [
        (["2", "10"], True),
        (["10", "2"], False),
        (["v2", "v10"], True),
        (["v10", "v2"], False),
        (["a", "B"], True),
        (["B", "a"], False),
        (["2", "A"], True),
    ],
)
def test_neighbours_follow_natural_order(neighbours: list[str], drawn: bool) -> None:
    """Numbers compare by value and letters without case, as a student reads the graph."""
    adjacency = {"1": neighbours, **{node: ["1"] for node in neighbours}}
    bundle = {"kind": "bfs", "nodes": ["1", *neighbours], "adjacency": adjacency, "start": "1"}
    if drawn:
        assert len(_build({**bundle, "title": "G"}).edges) == len(neighbours)
        return
    with pytest.raises(ExamSolverError, match="neighbours of '1' out of order"):
        _build({**bundle, "title": "G"})


def test_dfs_that_restarts_needs_sorted_nodes() -> None:
    """``visit_all`` restarts in ``nodes`` order, so that order must be the one a student uses."""
    bundle = {"kind": "dfs", "adjacency": {"A": ["B"], "B": ["A"]}, "start": "A", "title": "G"}
    unsorted = {**bundle, "nodes": ["A", "D", "C", "B"]}
    with pytest.raises(ExamSolverError, match="lists nodes out of order"):
        _build({**unsorted, "visit_all": True})
    assert _build(unsorted)
    assert _build({**bundle, "nodes": ["A", "B", "C", "D"], "visit_all": True})


def test_edge_to_unknown_node_cannot_be_drawn() -> None:
    """An edge naming a vertex outside ``nodes`` fails as a drawing error, not a crash."""
    edges = [{"u": "A", "v": "Z", "weight": 1}]
    with pytest.raises(ExamSolverError, match="'s2'"):
        _build(
            {"kind": "prim", "nodes": ["A"], "edges": edges, "start": "A", "title": "G"},
            stimulus_id="s2",
        )
