"""BFS and DFS with a given neighbour order."""

import itertools
import math
import random
import re

import pytest

from app import messages
from app.solvers.limits import GRAPH_EDGES_MAX, GRAPH_NODES_MAX
from app.solvers.traversal import solve_bfs, solve_dfs
from app.solvers.types import AdjacencyGraph, SolverInputError

# CLRS figure 22.3 (undirected BFS from s) and figure 22.4 (directed DFS).
BFS_EDGES = [
    ("r", "s"),
    ("r", "v"),
    ("s", "w"),
    ("w", "t"),
    ("w", "x"),
    ("t", "x"),
    ("t", "u"),
    ("x", "u"),
    ("x", "y"),
    ("u", "y"),
]
DFS_EDGES = [
    ("u", "v"),
    ("u", "x"),
    ("x", "v"),
    ("v", "y"),
    ("y", "x"),
    ("w", "y"),
    ("w", "z"),
    ("z", "z"),
]


def _sorted_adjacency(
    nodes: list[str], edges: list[tuple[str, str]], directed: bool = False
) -> AdjacencyGraph:
    """Build a graph whose neighbour lists are in name order (an exam's "alphabetical order")."""
    neighbors: dict[str, set[str]] = {node: set() for node in nodes}
    for u, v in edges:
        neighbors[u].add(v)
        if not directed:
            neighbors[v].add(u)
    return AdjacencyGraph(
        nodes=nodes,
        neighbors={node: sorted(found) for node, found in neighbors.items()},
        directed=directed,
    )


def _random_graph(rng: random.Random, directed: bool) -> AdjacencyGraph:
    """A small random graph with shuffled (non-alphabetical) neighbour lists."""
    nodes = [chr(ord("a") + i) for i in range(rng.randint(1, 7))]
    pairs = itertools.permutations(nodes, 2) if directed else itertools.combinations(nodes, 2)
    edges = [p for p in pairs if rng.random() < 0.35]
    graph = _sorted_adjacency(nodes, edges, directed)
    neighbors = {n: rng.sample(listed, len(listed)) for n, listed in graph.neighbors.items()}
    return AdjacencyGraph(nodes=nodes, neighbors=neighbors, directed=directed)


def test_bfs_clrs() -> None:
    """CLRS figure 22.3 from s with alphabetical neighbours."""
    result = solve_bfs(_sorted_adjacency(list("rstuvwxy"), BFS_EDGES), "s")
    assert result.visit_order == ["s", "r", "w", "v", "t", "x", "u", "y"]
    assert result.distances == {"s": 0, "r": 1, "w": 1, "v": 2, "t": 2, "x": 2, "u": 3, "y": 3}
    assert result.parents["s"] is None
    assert result.parents["u"] == "t"
    assert result.levels == [["s"], ["r", "w"], ["v", "t", "x"], ["u", "y"]]
    assert result.tree_edges[:3] == [("s", "r"), ("s", "w"), ("r", "v")]


def test_bfs_isolated_start_has_no_tree_edge_key() -> None:
    """A start with no neighbours: one visited vertex and no edge-list key."""
    result = solve_bfs(AdjacencyGraph(nodes=["a", "b"], neighbors={}), "a")
    assert result.visit_order == ["a"]
    assert result.tree_edge_key() is None


def test_bfs_follows_given_neighbour_order() -> None:
    """A non-alphabetical neighbour list changes the order and the tree."""
    graph = AdjacencyGraph(
        nodes=["a", "b", "c", "d"],
        neighbors={"a": ["c", "b"], "b": ["d", "a"], "c": ["d", "a"], "d": ["c", "b"]},
    )
    result = solve_bfs(graph, "a")
    assert result.visit_order == ["a", "c", "b", "d"]
    assert result.parents["d"] == "c"
    alphabetical = _sorted_adjacency(graph.nodes, [("a", "b"), ("a", "c"), ("b", "d"), ("c", "d")])
    assert solve_bfs(alphabetical, "a").parents["d"] == "b"


def test_bfs_directed_reaches_only_forward() -> None:
    """In a directed graph BFS follows edge direction; unreached vertices are left out."""
    graph = _sorted_adjacency(["a", "b", "c"], [("b", "a"), ("a", "c")], directed=True)
    result = solve_bfs(graph, "a")
    assert result.visit_order == ["a", "c"]
    assert "b" not in result.distances


def test_bfs_keys() -> None:
    """Visit order and tree edges export as ordered keys carrying the graph's direction."""
    result = solve_bfs(_sorted_adjacency(["a", "b"], [("a", "b")], directed=True), "a")
    assert result.visit_key().model_dump(mode="json") == {
        "format": "sequence",
        "items": ["a", "b"],
        "ordered": True,
        "case_sensitive": False,
    }
    assert result.tree_edge_key().model_dump(mode="json") == {
        "format": "edge_list",
        "edges": [["a", "b"]],
        "ordered": True,
        "directed": True,
    }


def test_bfs_distances_are_shortest_paths() -> None:
    """Break-it check: BFS distances equal shortest edge counts and levels group them."""
    rng = random.Random(22)
    for _ in range(150):
        graph = _random_graph(rng, directed=rng.random() < 0.5)
        result = solve_bfs(graph, graph.nodes[0])
        shortest = {n: math.inf for n in graph.nodes} | {graph.nodes[0]: 0}
        for _ in graph.nodes:
            for u, listed in graph.neighbors.items():
                for v in listed:
                    shortest[v] = min(shortest[v], shortest[u] + 1)
        assert result.distances == {n: d for n, d in shortest.items() if d != math.inf}
        for parent, child in result.tree_edges:
            assert child in graph.neighbors[parent]
            assert result.distances[child] == result.distances[parent] + 1


def test_dfs_clrs_directed() -> None:
    """CLRS figure 22.4: times and the four edge classes."""
    result = solve_dfs(_sorted_adjacency(list("uvwxyz"), DFS_EDGES, directed=True), "u", True)
    assert result.discovery_time == {"u": 1, "v": 2, "y": 3, "x": 4, "w": 9, "z": 10}
    assert result.finish_time == {"x": 5, "y": 6, "v": 7, "u": 8, "z": 11, "w": 12}
    assert result.discovery_order == ["u", "v", "y", "x", "w", "z"]
    assert result.finish_order == ["x", "y", "v", "u", "z", "w"]
    assert result.tree_edges == [("u", "v"), ("v", "y"), ("y", "x"), ("w", "z")]
    assert result.back_edges == [("x", "v"), ("z", "z")]
    assert result.forward_edges == [("u", "x")]
    assert result.cross_edges == [("w", "y")]
    assert result.parents["w"] is None


def test_dfs_without_visit_all_stays_in_the_first_tree() -> None:
    """By default only vertices reachable from the start are visited."""
    result = solve_dfs(_sorted_adjacency(list("uvwxyz"), DFS_EDGES, directed=True), "u")
    assert result.discovery_order == ["u", "v", "y", "x"]
    assert result.cross_edges == []


def test_dfs_visit_all_uses_node_order() -> None:
    """New trees start from unvisited vertices in ``graph.nodes`` order."""
    graph = AdjacencyGraph(nodes=["c", "a", "b"], neighbors={}, directed=True)
    result = solve_dfs(graph, "b", visit_all=True)
    assert result.discovery_order == ["b", "c", "a"]
    assert result.tree_edge_key() is None


def test_dfs_undirected_has_only_tree_and_back_edges() -> None:
    """A triangle with a tail: one back edge closes the cycle, nothing else is non-tree."""
    graph = _sorted_adjacency(list("abcd"), [("a", "b"), ("b", "c"), ("c", "a"), ("c", "d")])
    result = solve_dfs(graph, "a")
    assert result.tree_edges == [("a", "b"), ("b", "c"), ("c", "d")]
    assert result.back_edges == [("c", "a")]
    assert result.forward_edges == result.cross_edges == []


def test_dfs_follows_given_neighbour_order() -> None:
    """The same undirected graph with the neighbours reversed gives another tree."""
    graph = AdjacencyGraph(
        nodes=["a", "b", "c"],
        neighbors={"a": ["c", "b"], "b": ["c", "a"], "c": ["b", "a"]},
    )
    result = solve_dfs(graph, "a")
    assert result.discovery_order == ["a", "c", "b"]
    assert result.back_edges == [("b", "a")]
    assert result.discovery_key().items == ["a", "c", "b"]
    assert result.finish_key().items == ["b", "c", "a"]
    assert result.tree_edge_key().model_dump(mode="json")["directed"] is False


def test_undirected_self_loop_is_one_back_edge() -> None:
    """A self-loop is listed once in its own list: BFS skips it, DFS records one back edge."""
    graph = AdjacencyGraph(nodes=["a", "b"], neighbors={"a": ["a", "b"], "b": ["a"]})
    assert solve_bfs(graph, "a").tree_edges == [("a", "b")]
    result = solve_dfs(graph, "a")
    assert result.tree_edges == [("a", "b")]
    assert result.back_edges == [("a", "a")]


def test_dfs_longest_allowed_path() -> None:
    """A path through the most nodes a graph may have is searched to the end."""
    names = [f"v{i}" for i in range(GRAPH_NODES_MAX)]
    graph = _sorted_adjacency(names, list(itertools.pairwise(names)), directed=True)
    assert len(solve_dfs(graph, "v0").finish_order) == len(names)


def _edge_count(graph: AdjacencyGraph) -> int:
    """Number of edges (an undirected edge counted once)."""
    listed = sum(len(v) for v in graph.neighbors.values())
    loops = sum(n in v for n, v in graph.neighbors.items())
    return listed if graph.directed else (listed + loops) // 2


@pytest.mark.parametrize("directed", [True, False])
def test_dfs_classes_match_the_parenthesis_theorem(directed: bool) -> None:
    """Break-it check: each edge gets one class, and each class fits the times as in CLRS."""
    rng = random.Random(31 if directed else 32)
    for _ in range(150):
        graph = _random_graph(rng, directed)
        r = solve_dfs(graph, graph.nodes[-1], visit_all=True)
        d, f = r.discovery_time, r.finish_time
        classes = [r.tree_edges, r.back_edges, r.forward_edges, r.cross_edges]
        assert sum(len(c) for c in classes) == _edge_count(graph)
        assert sorted([*d.values(), *f.values()]) == list(range(1, 2 * len(graph.nodes) + 1))
        for u, v in r.tree_edges:
            assert r.parents[v] == u
        for u, v in [*r.tree_edges, *r.forward_edges]:
            assert d[u] < d[v] < f[v] < f[u]
        for u, v in r.back_edges:
            assert d[v] <= d[u] < f[u] <= f[v]
        for u, v in r.cross_edges:
            assert f[v] < d[u]
        if not directed:
            assert r.forward_edges == r.cross_edges == []


@pytest.mark.parametrize(
    ("graph", "start", "message"),
    [
        (
            AdjacencyGraph(nodes=["a"], neighbors={}),
            "q",
            messages.UNKNOWN_VERTEX.format(vertex="q"),
        ),
        (
            AdjacencyGraph(nodes=["a"], neighbors={"q": []}),
            "a",
            messages.UNKNOWN_VERTEX.format(vertex="q"),
        ),
        (
            AdjacencyGraph(nodes=["a"], neighbors={"a": ["q"]}),
            "a",
            messages.UNKNOWN_VERTEX.format(vertex="q"),
        ),
        (
            AdjacencyGraph(nodes=["a", "b"], neighbors={"a": ["b", "b"]}, directed=True),
            "a",
            messages.DUPLICATE_NEIGHBOR.format(vertex="a", neighbor="b"),
        ),
        (
            AdjacencyGraph(nodes=["a", "b"], neighbors={"a": ["b"]}),
            "a",
            messages.ASYMMETRIC_NEIGHBORS.format(u="a", v="b"),
        ),
        (
            AdjacencyGraph(nodes=["a", "a"], neighbors={}),
            "a",
            messages.DUPLICATE_NODE.format(item_id="a"),
        ),
        (AdjacencyGraph(nodes=[""], neighbors={}), "a", messages.EMPTY_NODE),
        (
            AdjacencyGraph(nodes=[f"v{i}" for i in range(GRAPH_NODES_MAX + 1)], neighbors={}),
            "v0",
            messages.TOO_MANY_NODES.format(limit=GRAPH_NODES_MAX, count=GRAPH_NODES_MAX + 1),
        ),
        (
            _sorted_adjacency(
                [f"v{i}" for i in range(GRAPH_NODES_MAX)],
                list(itertools.combinations([f"v{i}" for i in range(GRAPH_NODES_MAX)], 2)),
            ),
            "v0",
            messages.TOO_MANY_EDGES.format(
                limit=GRAPH_EDGES_MAX, count=GRAPH_NODES_MAX * (GRAPH_NODES_MAX - 1) // 2
            ),
        ),
    ],
)
def test_rejects_bad_input(graph: AdjacencyGraph, start: str, message: str) -> None:
    """BFS and DFS reject the same malformed graphs with the same messages."""
    with pytest.raises(SolverInputError, match=re.escape(message)):
        solve_bfs(graph, start)
    with pytest.raises(SolverInputError, match=re.escape(message)):
        solve_dfs(graph, start)
