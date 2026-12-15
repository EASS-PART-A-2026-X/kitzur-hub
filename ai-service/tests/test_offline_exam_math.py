"""The offline solver examples, solved again independently: one right answer, and it is the key.

These brute-force checks share no code with the backend solvers, so a wrong demo key or a hidden
tie (which the backend would reject) fails here first.
"""

import math
from fractions import Fraction
from itertools import combinations

import pytest
from kitzur_contracts.final_keys import EdgeListFinalKey, NumberFinalKey, SequenceFinalKey
from kitzur_contracts.limits import EXAM_RUBRIC_ITEMS_MIN
from kitzur_contracts.questions import POINTS_TOLERANCE
from kitzur_contracts.solver_inputs import (
    BfsSolverInput,
    DfsSolverInput,
    HuffmanSolverInput,
    KmpSolverInput,
    KnapsackSolverInput,
    MstThresholdSolverInput,
    PrimSolverInput,
)
from kitzur_contracts.templates import SolverKind

from app.offline_exam_data import SOLVER_EXAMPLES
from app.offline_generic_draft import split_points


def example[T](kind: SolverKind, model: type[T]) -> tuple[T, object]:
    """Return a solver kind's offline bundle as its input model, and its key."""
    found = SOLVER_EXAMPLES[kind]
    assert isinstance(found.bundle, model)
    return found.bundle, found.key


def test_every_solver_kind_has_an_example() -> None:
    """A generic draft can use any solver the template allows."""
    assert SOLVER_EXAMPLES.keys() == set(SolverKind) - {SolverKind.NONE}


def test_knapsack_has_one_optimal_set() -> None:
    """The demo knapsack's best value is reached by exactly one item set: the key's."""
    bundle, value_key = example(SolverKind.KNAPSACK_01_VALUE, KnapsackSolverInput)
    _, items_key = example(SolverKind.KNAPSACK_01_ITEMS, KnapsackSolverInput)
    sets = [
        (sum(i.value for i in chosen), sorted(i.id for i in chosen))
        for size in range(len(bundle.items) + 1)
        for chosen in combinations(bundle.items, size)
        if sum(i.weight for i in chosen) <= bundle.capacity
    ]
    best = max(value for value, _ in sets)
    optimal = [ids for value, ids in sets if value == best]

    assert optimal == [["1", "3", "4"]]
    assert value_key == NumberFinalKey(format="number", value=best)
    assert isinstance(items_key, SequenceFinalKey)
    assert sorted(items_key.items) == optimal[0]
    assert not items_key.ordered


def test_huffman_merges_never_tie() -> None:
    """Every merge takes two strictly lightest subtrees, so the code lengths are forced."""
    bundle, key = example(SolverKind.HUFFMAN_AVG_BITS, HuffmanSolverInput)
    queue = [(Fraction(s.frequency), {s.symbol: 0}) for s in bundle.symbols]
    while len(queue) > 1:
        queue.sort(key=lambda entry: entry[0])
        weights = [weight for weight, _ in queue]
        assert len(set(weights[:3])) == len(weights[:3])
        (w1, d1), (w2, d2), *queue = queue
        queue.append((w1 + w2, {s: depth + 1 for s, depth in (d1 | d2).items()}))
    depths = queue[0][1]
    total = sum(Fraction(s.frequency) for s in bundle.symbols)
    average = sum(Fraction(s.frequency) * depths[s.symbol] for s in bundle.symbols) / total

    assert isinstance(key, NumberFinalKey)
    assert key.value == round(float(average), 4)
    assert key.tolerance == 0.01


def test_prim_order_has_distinct_weights() -> None:
    """With distinct weights every Prim step is forced; the key is that order."""
    bundle, key = example(SolverKind.PRIM_ORDER, PrimSolverInput)
    weights = [edge.weight for edge in bundle.edges]
    assert len(set(weights)) == len(weights)
    tree, order = {bundle.start}, []
    while len(tree) < len(bundle.nodes):
        crossing = [e for e in bundle.edges if (e.u in tree) != (e.v in tree)]
        edge = min(crossing, key=lambda e: e.weight)
        inside, outside = (edge.u, edge.v) if edge.u in tree else (edge.v, edge.u)
        order.append((inside, outside))
        tree.add(outside)

    assert isinstance(key, EdgeListFinalKey)
    assert key.edges == order
    assert key.ordered


def _paths(edges: list[tuple[str, str, float]], start: str, end: str) -> list[list[float]]:
    """Return the edge weights of every simple path from ``start`` to ``end``."""
    found: list[list[float]] = []

    def walk(node: str, seen: set[str], weights: list[float]) -> None:
        """Extend the path at ``node`` along every unused edge."""
        if node == end:
            found.append(weights)
            return
        for u, v, w in edges:
            for a, b in ((u, v), (v, u)):
                if a == node and b not in seen:
                    walk(b, seen | {b}, [*weights, w])

    walk(start, {start}, [])
    return found


def test_mst_threshold_is_the_minimax_path_and_not_a_bridge() -> None:
    """The variable edge closes a cycle, and the key is the lightest bottleneck around it."""
    bundle, key = example(SolverKind.MST_EDGE_THRESHOLD, MstThresholdSolverInput)
    pair = {bundle.variable_u, bundle.variable_v}
    fixed = [(e.u, e.v, e.weight) for e in bundle.edges if {e.u, e.v} != pair]
    paths = _paths(fixed, bundle.variable_u, bundle.variable_v)

    assert paths
    assert key == NumberFinalKey(format="number", value=min(max(p) for p in paths))


def test_kmp_prefix_function() -> None:
    """The key is the prefix function of the pattern, by the definition."""
    bundle, key = example(SolverKind.KMP_PREFIX, KmpSolverInput)
    text = bundle.pattern
    pi = [
        max(k for k in range(i + 1) if text[:k] == text[i + 1 - k : i + 1] and k <= i)
        for i in range(len(text))
    ]

    assert bundle.pattern != "aabaaab"
    assert isinstance(key, SequenceFinalKey)
    assert key.items == [str(value) for value in pi]


def test_traversal_orders() -> None:
    """The BFS and DFS keys follow the neighbour lists in their given order."""
    bfs, bfs_key = example(SolverKind.BFS_ORDER, BfsSolverInput)
    dfs, dfs_key = example(SolverKind.DFS_ORDER, DfsSolverInput)
    order, queue = [bfs.start], [bfs.start]
    while queue:
        for v in bfs.adjacency.get(queue.pop(0), []):
            if v not in order:
                order.append(v)
                queue.append(v)
    seen: list[str] = []

    def visit(u: str) -> None:
        """Discover ``u`` and its unvisited neighbours depth first."""
        seen.append(u)
        for v in dfs.adjacency.get(u, []):
            if v not in seen:
                visit(v)

    visit(dfs.start)

    assert isinstance(bfs_key, SequenceFinalKey)
    assert isinstance(dfs_key, SequenceFinalKey)
    assert bfs_key.items == order
    assert dfs_key.items == seen


@pytest.mark.parametrize(
    ("points", "expected"),
    [
        (5, [1.5, 1.5, 2.0]),
        (10, [3.0, 3.0, 4.0]),
        (4.5, [1.5, 1.5, 1.5]),
        (1, [0.25, 0.25, 0.5]),
        (0.5, [0.16, 0.16, 0.18]),
    ],
)
def test_rubric_points_add_up(points: float, expected: list[float]) -> None:
    """Generic rubric items are three positive shares in the coarsest step that fits."""
    split = split_points(points)

    assert split == pytest.approx(expected)
    assert math.isclose(sum(split), points, abs_tol=POINTS_TOLERANCE)


@pytest.mark.parametrize("points", [1.0, 0.5, 0.25, 0.02, 0.001])
def test_tiny_rubric_points_still_split_into_three_positive_items(points: float) -> None:
    """A part worth less than 1.5 points still gets a full rubric that adds up."""
    split = split_points(points)

    assert len(split) == EXAM_RUBRIC_ITEMS_MIN
    assert all(share > 0 for share in split)
    assert math.isclose(sum(split), points, abs_tol=POINTS_TOLERANCE)
