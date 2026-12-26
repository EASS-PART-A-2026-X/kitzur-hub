"""Mock exam solver parts: every solver kind, uniqueness guards and key agreement."""

from typing import Any

import pytest
from kitzur_contracts.final_keys import FinalKey
from kitzur_contracts.solver_inputs import SolverInput
from kitzur_contracts.templates import SolverKind
from pydantic import TypeAdapter

from app.mock_exams.keys import keys_agree, solve_part
from app.mock_exams.stimuli import ExamSolverError
from tests.exam_bundles import (
    BFS,
    DFS,
    HUFFMAN,
    KNAPSACK,
    KNAPSACK_TIE,
    NODES,
    PRIM,
    THRESHOLD,
    knapsack_items,
    weighted_edges,
)

SOLVER_INPUT = TypeAdapter(SolverInput)
KEY = TypeAdapter(FinalKey)


def _n(value: float, **rules: Any) -> dict[str, Any]:
    """A number key."""
    return {"format": "number", "value": value, **rules}


def _s(*items: str, **rules: Any) -> dict[str, Any]:
    """A sequence key."""
    return {"format": "sequence", "items": list(items), **rules}


def _e(*edges: str, **rules: Any) -> dict[str, Any]:
    """An edge-list key from ``"AB"`` style pairs."""
    return {"format": "edge_list", "edges": [tuple(edge) for edge in edges], **rules}


def _x(value: str, **rules: Any) -> dict[str, Any]:
    """An exact string key."""
    return {"format": "exact_string", "value": value, **rules}


def _solve(kind: SolverKind, data: dict[str, Any]) -> FinalKey:
    """Parse a bundle and solve one part on it."""
    return solve_part(kind, SOLVER_INPUT.validate_python(data))


def _key(data: dict[str, Any]) -> FinalKey:
    """Parse a final key."""
    return KEY.validate_python(data)


@pytest.mark.parametrize(
    ("kind", "bundle", "expected"),
    [
        (SolverKind.KNAPSACK_01_VALUE, KNAPSACK, {"format": "number", "value": 7}),
        (
            SolverKind.KNAPSACK_01_ITEMS,
            KNAPSACK,
            {"format": "sequence", "items": ["A", "B"], "ordered": False},
        ),
        (
            SolverKind.KMP_PREFIX,
            {"kind": "kmp_prefix", "pattern": "ababaca", "title": "P"},
            {"format": "sequence", "items": list("0012301")},
        ),
        (
            SolverKind.PRIM_ORDER,
            PRIM,
            {"format": "edge_list", "edges": [("A", "B"), ("B", "C"), ("C", "D")]},
        ),
        (SolverKind.MST_EDGE_THRESHOLD, THRESHOLD, {"format": "number", "value": 2}),
        (
            SolverKind.HUFFMAN_AVG_BITS,
            HUFFMAN,
            {"format": "number", "value": 1.375, "tolerance": 0.01},
        ),
        (SolverKind.BFS_ORDER, BFS, {"format": "sequence", "items": ["A", "B", "C", "D"]}),
        (SolverKind.DFS_ORDER, DFS, {"format": "sequence", "items": ["A", "B", "D", "C"]}),
        (
            SolverKind.DFS_ORDER,
            {**DFS, "visit_all": True},
            {"format": "sequence", "items": ["A", "B", "D", "C", "E"]},
        ),
    ],
)
def test_solve_part_every_kind(
    kind: SolverKind, bundle: dict[str, Any], expected: dict[str, Any]
) -> None:
    """Each solver kind returns the stage 3.6 key of its instance."""
    assert _solve(kind, bundle) == _key(expected)


@pytest.mark.parametrize(
    ("kind", "bundle"),
    [
        (SolverKind.KNAPSACK_01_ITEMS, KNAPSACK_TIE),
        (
            SolverKind.PRIM_ORDER,
            {
                **PRIM,
                "edges": weighted_edges(("A", "B", 1), ("A", "C", 1), ("B", "C", 2), ("C", "D", 4)),
            },
        ),
    ],
)
def test_solve_part_rejects_ties(kind: SolverKind, bundle: dict[str, Any]) -> None:
    """An instance with two right answers is rejected, so a student is never marked wrong."""
    with pytest.raises(ExamSolverError, match="more than one optimal answer"):
        _solve(kind, bundle)


def test_knapsack_value_accepts_a_tie_between_sets() -> None:
    """Two optimal sets share one best value, so the value part stays valid."""
    assert _solve(SolverKind.KNAPSACK_01_VALUE, KNAPSACK_TIE) == _key(
        {"format": "number", "value": 1}
    )


@pytest.mark.parametrize("tie_rule", ["lexicographic", "oldest_first"])
def test_huffman_average_accepts_a_tie_between_trees(tie_rule: str) -> None:
    """Every optimal tree has the same average length, so a tie does not refuse the part."""
    symbols = [{"symbol": s, "frequency": f} for s, f in zip("abcd", (5, 5, 10, 20), strict=True)]
    bundle = {**HUFFMAN, "symbols": symbols, "tie_rule": tie_rule}
    assert _solve(SolverKind.HUFFMAN_AVG_BITS, bundle) == _key(_n(1.75, tolerance=0.01))


def test_threshold_rejects_a_bridge() -> None:
    """A variable edge that is a bridge has no finite threshold."""
    bridge = {**THRESHOLD, "edges": weighted_edges(("A", "B", 1)), "variable_u": "B"}
    with pytest.raises(ExamSolverError, match="is a bridge"):
        _solve(SolverKind.MST_EDGE_THRESHOLD, bridge)


def test_knapsack_items_rejects_an_empty_choice() -> None:
    """When no item fits there is no set to type."""
    with pytest.raises(ExamSolverError, match="has no answer"):
        _solve(SolverKind.KNAPSACK_01_ITEMS, {**KNAPSACK, "items": knapsack_items(("A", 9, 1))})


@pytest.mark.parametrize(
    ("kind", "bundle", "message"),
    [
        (SolverKind.PRIM_ORDER, {**PRIM, "start": "Z"}, "Vertex 'Z' is not in the graph"),
        (SolverKind.PRIM_ORDER, {**PRIM, "nodes": [*NODES, "E"]}, "not connected"),
        (SolverKind.BFS_ORDER, {**BFS, "adjacency": {"A": ["B"]}}, "but not 'B' -> 'A'"),
        (
            SolverKind.KNAPSACK_01_VALUE,
            {**KNAPSACK, "items": knapsack_items(("A", 1, 1)) * 2},
            "appears",
        ),
        (SolverKind.KMP_PREFIX, KNAPSACK, "needs a kmp_prefix bundle, got knapsack_01"),
        (SolverKind.DFS_ORDER, BFS, "needs a dfs bundle, got bfs"),
    ],
)
def test_solve_part_rejects_malformed_bundles(
    kind: SolverKind, bundle: dict[str, Any], message: str
) -> None:
    """A solver error or a bundle of the wrong kind becomes an exam solver error."""
    with pytest.raises(ExamSolverError, match=message):
        _solve(kind, bundle)


def test_knapsack_items_names_its_own_solver_on_a_wrong_bundle() -> None:
    """A wrong bundle for the items part names ``knapsack_01_items``, not the value solver."""
    with pytest.raises(ExamSolverError, match="Solver knapsack_01_items needs a knapsack_01"):
        _solve(SolverKind.KNAPSACK_01_ITEMS, BFS)


@pytest.mark.parametrize(
    ("expected", "proposed", "agree"),
    [
        (_n(7), _n(7.0), True),
        (_n(1), _n(1.0000001), True),
        (_n(7), _n(7.1), False),
        (_n(1.375, tolerance=0.01), _n(1.38), True),
        (_n(1), _n(1.4, tolerance=0.5), False),
        (_n(1), _n(1.4, tolerance=1e9), False),
        (_n(1e10), _n(1e10 + 9), False),
        (_n(1, tolerance=0.5), _n(1.4), True),
        (_s("A", "B"), _s("A\u200f", "\u200eB"), True),
        (_s("A\u200f", "B"), _s("A", "B"), True),
        (_e("AB"), {"format": "edge_list", "edges": [("A\u200f", "\u200eB")]}, True),
        (_x("O(n)"), _x("\u2067O(n)\u2069"), True),
        (_x("\u200eO(n)"), _x("O(n)"), True),
        (_s("A", "B"), _s("B", "A"), False),
        (_s("A", "B", ordered=False), _s("B", "A"), True),
        (_s("A", "A", ordered=False), _s("A"), False),
        (_s("A"), _s("a"), True),
        (_s("A", case_sensitive=True), _s("a"), False),
        (_e("AB"), _e("BA"), True),
        (_e("AB", directed=True), _e("BA"), False),
        (_e("AB", "CD"), _e("CD", "AB"), False),
        (_e("AB", "CD", ordered=False), _e("DC", "AB"), True),
        (_x("O(n log n)"), _x("o(nlogn)"), True),
        (_x("X < 5", case_sensitive=True), _x("x < 5"), False),
        (_x("a b", ignore_whitespace=False), _x("ab"), False),
        (_n(1), _s("1"), False),
    ],
)
def test_keys_agree(expected: dict[str, Any], proposed: dict[str, Any], agree: bool) -> None:
    """The expected key's order, case and direction rules decide; formats must match."""
    assert keys_agree(_key(expected), _key(proposed)) is agree
