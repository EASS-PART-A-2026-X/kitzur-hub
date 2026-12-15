"""Prim's order and the "edge in every MST" threshold."""

import itertools
import random
import re

import pytest

from app import messages
from app.solvers.limits import GRAPH_EDGES_MAX, GRAPH_NODES_MAX, NODE_ID_MAX
from app.solvers.mst import solve_mst_edge_threshold, solve_prim
from app.solvers.types import SolverInputError, WeightedEdge, WeightedGraph

# CLRS figure 23.1 (Prim from "a": total weight 37).
CLRS_EDGES = [
    ("a", "b", 4),
    ("a", "h", 8),
    ("b", "c", 8),
    ("b", "h", 11),
    ("c", "d", 7),
    ("c", "f", 4),
    ("c", "i", 2),
    ("d", "e", 9),
    ("d", "f", 14),
    ("e", "f", 10),
    ("f", "g", 2),
    ("g", "h", 1),
    ("g", "i", 6),
    ("h", "i", 7),
]


def _graph(edges: list[tuple[str, str, float]], nodes: str | None = None) -> WeightedGraph:
    """Build an undirected graph; nodes default to every endpoint, sorted."""
    names = sorted({e[0] for e in edges} | {e[1] for e in edges}) if nodes is None else list(nodes)
    return WeightedGraph(nodes=names, edges=[WeightedEdge(u=u, v=v, weight=w) for u, v, w in edges])


def _root(parent: dict[str, str], x: str) -> str:
    """Union-find root of ``x``."""
    while parent[x] != x:
        x = parent[x]
    return x


def _spanning_trees(nodes: list[str], edges: list[tuple[str, str, float]]):
    """Yield every spanning tree as a tuple of edges (brute force, tiny graphs only)."""
    for subset in itertools.combinations(edges, len(nodes) - 1):
        parent = {n: n for n in nodes}
        merged = 0
        for u, v, _ in subset:
            ru, rv = _root(parent, u), _root(parent, v)
            if ru != rv:
                parent[ru] = rv
                merged += 1
        if merged == len(nodes) - 1:
            yield subset


def _minimum_trees(nodes: list[str], edges: list[tuple[str, str, float]]) -> list[tuple]:
    """Every minimum spanning tree."""
    trees = list(_spanning_trees(nodes, edges))
    best = min(sum(e[2] for e in t) for t in trees)
    return [t for t in trees if sum(e[2] for e in t) == best]


def _random_connected(rng: random.Random) -> tuple[list[str], list[tuple[str, str, float]]]:
    """A small connected graph with many equal weights."""
    nodes = [chr(ord("a") + i) for i in range(rng.randint(3, 6))]
    edges = [(nodes[i], nodes[rng.randrange(i)], rng.randint(1, 4)) for i in range(1, len(nodes))]
    for u, v in itertools.combinations(nodes, 2):
        if rng.random() < 0.4 and not any({u, v} == {a, b} for a, b, _ in edges):
            edges.append((u, v, rng.randint(1, 4)))
    return nodes, edges


def test_prim_clrs() -> None:
    """CLRS figure 23.1 from a: weight 37, ties broken by vertex name."""
    result = solve_prim(_graph(CLRS_EDGES), "a")
    assert result.vertex_order == ["a", "b", "c", "i", "f", "g", "h", "d", "e"]
    assert result.edge_order == [
        ("a", "b"),
        ("b", "c"),
        ("c", "i"),
        ("c", "f"),
        ("f", "g"),
        ("g", "h"),
        ("c", "d"),
        ("d", "e"),
    ]
    assert result.total_weight == 37
    assert result.tie_broken


def test_prim_equal_weights_pick_smallest_outside_vertex_and_earliest_parent() -> None:
    """All weights equal: the smallest outside name joins, through its earliest tree neighbour."""
    edges = [("s", "z", 1), ("s", "m", 1), ("m", "b", 1), ("z", "b", 1)]
    result = solve_prim(_graph(edges), "s")
    assert result.vertex_order == ["s", "m", "b", "z"]
    assert result.edge_order == [("s", "m"), ("m", "b"), ("s", "z")]


def test_prim_tie_on_outside_vertex_keeps_the_earliest_parent() -> None:
    """Two equal edges reach the same vertex: the earlier tree vertex stays its parent (CLRS)."""
    edges = [("z", "a", 1), ("z", "c", 2), ("a", "c", 2)]
    result = solve_prim(_graph(edges), "z")
    assert result.edge_order == [("z", "a"), ("z", "c")]
    assert result.tie_broken


def test_prim_unique_weights_are_not_a_tie() -> None:
    """Break-it check: distinct crossing weights at every step, so no tie decided the order."""
    result = solve_prim(_graph([("a", "b", 1), ("b", "c", 2), ("a", "c", 3)]), "a")
    assert result.edge_order == [("a", "b"), ("b", "c")]
    assert not result.tie_broken


def test_prim_total_is_exact() -> None:
    """0.1 + 0.2 is 0.3, as the student adds it."""
    result = solve_prim(_graph([("a", "b", 0.1), ("b", "c", 0.2)]), "a")
    assert result.total_weight == 0.3
    assert result.total_weight_key().value == 0.3


def test_prim_total_too_large_for_a_float_is_rejected() -> None:
    """Two huge weights overflow a float: a solver error, not infinity."""
    with pytest.raises(SolverInputError, match=re.escape(messages.NON_FINITE_RESULT)):
        solve_prim(_graph([("a", "b", 1e308), ("b", "c", 1e308)]), "a")


def test_prim_follows_tie_rule_step_by_step() -> None:
    """Break-it check: each step takes the minimum ``(weight, out, join index of in)`` edge."""
    rng = random.Random(23)
    for _ in range(150):
        nodes, edges = _random_connected(rng)
        start = rng.choice(nodes)
        result = solve_prim(_graph(edges, "".join(nodes)), start)
        tree = [start]
        weights = {frozenset((u, v)): w for u, v, w in edges}
        ties = False
        for inside, outside in result.edge_order:
            crossing = sorted(
                (w, b if a in tree else a, tree.index(a if a in tree else b))
                for a, b, w in edges
                if (a in tree) != (b in tree)
            )
            taken = (weights[frozenset((inside, outside))], outside, tree.index(inside))
            assert crossing[0] == taken
            ties |= len(crossing) > 1 and crossing[1][0] == crossing[0][0]
            tree.append(outside)
        assert result.tie_broken == ties
        best = _minimum_trees(nodes, edges)[0]
        assert result.total_weight == sum(e[2] for e in best)


def test_prim_keys() -> None:
    """Edge order, vertex order and weight export as their key shapes."""
    result = solve_prim(_graph([("a", "b", 2), ("b", "c", 1.5)]), "a")
    assert result.edge_key().model_dump(mode="json") == {
        "format": "edge_list",
        "edges": [["a", "b"], ["b", "c"]],
        "ordered": True,
        "directed": False,
    }
    assert result.vertex_key().model_dump(mode="json") == {
        "format": "sequence",
        "items": ["a", "b", "c"],
        "ordered": True,
        "case_sensitive": False,
    }
    assert result.total_weight_key().model_dump(mode="json") == {
        "format": "number",
        "value": 3.5,
        "tolerance": 0.0,
    }


def test_single_vertex() -> None:
    """A one-vertex graph has an empty tree."""
    result = solve_prim(WeightedGraph(nodes=["a"], edges=[]), "a")
    assert result.vertex_order == ["a"]
    assert result.edge_order == []
    assert result.total_weight == 0
    assert result.edge_key() is None
    assert not result.tie_broken


@pytest.mark.parametrize(
    ("graph", "start", "message"),
    [
        (
            WeightedGraph(nodes=["a", "b"], edges=[], directed=True),
            "a",
            messages.DIRECTED_GRAPH,
        ),
        (_graph([("a", "b", 1)]), "q", messages.UNKNOWN_VERTEX.format(vertex="q")),
        (_graph([("a", "b", 1)], "abc"), "a", messages.DISCONNECTED),
        (_graph([("a", "a", 1)], "ab"), "a", messages.SELF_LOOP.format(u="a", v="a")),
        (_graph([("a", "b", 1), ("b", "a", 2)]), "a", messages.PARALLEL_EDGE.format(u="b", v="a")),
        (_graph([("a", "q", 1)], "ab"), "a", messages.UNKNOWN_VERTEX.format(vertex="q")),
        (_graph([("a", "b", 1)], "abb"), "a", messages.DUPLICATE_NODE.format(item_id="b")),
        (_graph([("a", "b", float("nan"))]), "a", messages.NON_FINITE_WEIGHT.format(u="a", v="b")),
        (
            WeightedGraph(nodes=[f"v{i}" for i in range(GRAPH_NODES_MAX + 1)], edges=[]),
            "v0",
            messages.TOO_MANY_NODES.format(limit=GRAPH_NODES_MAX, count=GRAPH_NODES_MAX + 1),
        ),
        (
            _graph([("a", "b", 1)] * (GRAPH_EDGES_MAX + 1)),
            "a",
            messages.TOO_MANY_EDGES.format(limit=GRAPH_EDGES_MAX, count=GRAPH_EDGES_MAX + 1),
        ),
        (
            WeightedGraph(nodes=["n" * (NODE_ID_MAX + 1)], edges=[]),
            "a",
            messages.NAME_TOO_LONG.format(name="n" * (NODE_ID_MAX + 1), limit=NODE_ID_MAX),
        ),
    ],
)
def test_prim_rejects_bad_input(graph: WeightedGraph, start: str, message: str) -> None:
    """Each malformed graph raises the solver error with its message."""
    with pytest.raises(SolverInputError, match=re.escape(message)):
        solve_prim(graph, start)


def test_threshold_exam_style() -> None:
    """Variable edge b-d: the light path b-c-d has heaviest edge 5, so X < 5 / X <= 5."""
    edges = [("a", "b", 2), ("b", "c", 5), ("c", "d", 3), ("a", "d", 7), ("a", "c", 6)]
    result = solve_mst_edge_threshold(_graph(edges), "b", "d")
    assert not result.is_bridge
    assert result.threshold == 5
    assert result.every_mst_condition == "X < 5"
    assert result.some_mst_condition == "X <= 5"
    assert result.bottleneck_path == ["b", "c", "d"]


def test_threshold_ignores_an_existing_variable_edge() -> None:
    """An edge between u and v in the input is the variable edge; its weight does not count."""
    edges = [("a", "b", 2), ("b", "c", 4), ("a", "c", 100)]
    with_edge = solve_mst_edge_threshold(_graph(edges), "a", "c", variable_name="w")
    without = solve_mst_edge_threshold(_graph(edges[:2]), "c", "a", variable_name="w")
    assert with_edge.threshold == without.threshold == 4
    assert with_edge.every_mst_condition == "w < 4"


def test_threshold_shows_fractions() -> None:
    """A fractional threshold keeps its decimals in the condition."""
    result = solve_mst_edge_threshold(_graph([("a", "b", 2.5), ("b", "c", 1)], "abc"), "a", "c")
    assert result.every_mst_condition == "X < 2.5"


@pytest.mark.parametrize(
    ("weight", "shown"),
    [(1e-07, "0.0000001"), (1e17, "100000000000000000"), (-0.0, "0"), (-3.25, "-3.25")],
)
def test_threshold_is_shown_in_fixed_point(weight: float, shown: str) -> None:
    """No scientific notation, no trailing zeros and no negative zero."""
    graph = _graph([("a", "b", weight), ("b", "c", -10)], "abc")
    assert solve_mst_edge_threshold(graph, "a", "c").every_mst_condition == f"X < {shown}"


def test_bridge_is_in_every_mst() -> None:
    """Without the variable edge u and v are apart: it is a bridge, in every MST for all X."""
    result = solve_mst_edge_threshold(_graph([("a", "b", 1), ("c", "d", 1)]), "b", "c")
    assert result.is_bridge
    assert result.threshold is None
    assert result.every_mst_condition is None
    assert result.some_mst_condition is None
    assert result.bottleneck_path == []
    assert result.threshold_key() is None
    assert result.every_mst_key() is None
    assert result.some_mst_key() is None


def test_threshold_keys() -> None:
    """The threshold is a number key; the condition a string key that ignores spaces."""
    result = solve_mst_edge_threshold(_graph([("a", "b", 3), ("b", "c", 1)]), "a", "c")
    key = result.threshold_key()
    assert key is not None
    assert key.model_dump(mode="json") == {"format": "number", "value": 3.0, "tolerance": 0.0}
    every, some = result.every_mst_key(), result.some_mst_key()
    assert every is not None
    assert some is not None
    assert every.model_dump(mode="json") == {
        "format": "exact_string",
        "value": "X < 3",
        "case_sensitive": False,
        "ignore_whitespace": True,
    }
    assert some.value == "X <= 3"


def test_threshold_matches_brute_force_mst_enumeration() -> None:
    """Break-it check: "every MST iff X < T" and "some MST iff X <= T" on random graphs."""
    rng = random.Random(42)
    checked = 0
    bridges = 0
    for _ in range(120):
        nodes, fixed = _random_connected(rng)
        u, v = rng.sample(nodes, 2)
        fixed = [e for e in fixed if {e[0], e[1]} != {u, v}]
        result = solve_mst_edge_threshold(_graph(fixed, "".join(nodes)), u, v)
        bridges += result.is_bridge
        threshold = result.threshold if result.threshold is not None else 0
        for x in (threshold - 1, threshold - 0.5, threshold, threshold + 0.5, threshold + 1):
            trees = _minimum_trees(nodes, [*fixed, (u, v, x)])
            in_tree = [any({a, b} == {u, v} for a, b, _ in t) for t in trees]
            assert all(in_tree) == (result.is_bridge or x < threshold)
            assert any(in_tree) == (result.is_bridge or x <= threshold)
            checked += 1
        if not result.is_bridge:
            path = result.bottleneck_path
            weights = {frozenset((a, b)): w for a, b, w in fixed}
            assert path[0] == u and path[-1] == v
            assert max(weights[frozenset(p)] for p in itertools.pairwise(path)) == threshold
    assert checked == 600
    assert 0 < bridges < 120


@pytest.mark.parametrize(
    ("graph", "u", "v", "name", "message"),
    [
        (_graph([("a", "b", 1)]), "a", "a", "X", messages.SAME_ENDPOINTS.format(vertex="a")),
        (_graph([("a", "b", 1)]), "a", "q", "X", messages.UNKNOWN_VERTEX.format(vertex="q")),
        (_graph([("a", "b", 1)], "abc"), "a", "b", "X", messages.DISCONNECTED),
        (_graph([("a", "b", 1), ("b", "c", 1)], "abcd"), "a", "c", "X", messages.DISCONNECTED),
        (_graph([("a", "b", 1)]), "a", "b", "", messages.EMPTY_VARIABLE),
    ],
)
def test_threshold_rejects_bad_input(
    graph: WeightedGraph, u: str, v: str, name: str, message: str
) -> None:
    """Each bad request raises the solver error with its message."""
    with pytest.raises(SolverInputError, match=re.escape(message)):
        solve_mst_edge_threshold(graph, u, v, variable_name=name)
