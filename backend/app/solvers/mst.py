"""Minimum spanning trees: Prim's order from a start vertex, and the variable-edge threshold."""

import heapq
from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction

from kitzur_contracts.final_keys import (
    EdgeListFinalKey,
    ExactStringFinalKey,
    NumberFinalKey,
    SequenceFinalKey,
)

from app import messages
from app.solvers.types import SolverInputError, WeightedGraph, solver_key
from app.solvers.validation import exact, require_vertex, to_float
from app.solvers.weighted import WeightedAdjacency, reachable, undirected_adjacency

DEFAULT_VARIABLE = "X"
# Answer texts for the threshold question: "X < 5" (every MST) and "X <= 5" (some MST).
EVERY_MST_CONDITION = "{variable} < {threshold}"
SOME_MST_CONDITION = "{variable} <= {threshold}"
# Fixed-point format, so a threshold reads as a student writes it ("0.0000001", not "1e-07").
FIXED_POINT = "f"

# A frontier entry: (weight, outside vertex, join index of the inside vertex, inside vertex).
type _Crossing = tuple[float, str, int, str]


@dataclass(frozen=True)
class PrimResult:
    """Prim's run from one start vertex.

    Attributes:
        vertex_order: Vertices in the order they joined the tree, the start first.
        edge_order: Tree edges in the order they were added, each ``(in_tree, newly_added)``.
        total_weight: Weight of the tree, summed exactly.
        tie_broken: True when a step had two lightest crossing edges, so the orders are the tie
            rule's pick (the total weight is the same either way).
    """

    vertex_order: list[str]
    edge_order: list[tuple[str, str]]
    total_weight: float
    tie_broken: bool

    def edge_key(self) -> EdgeListFinalKey | None:
        """Return the added edges as an ordered, undirected edge-list key; None for one vertex."""
        if not self.edge_order:
            return None
        return solver_key(EdgeListFinalKey, edges=self.edge_order, ordered=True, directed=False)

    def vertex_key(self) -> SequenceFinalKey:
        """Return the vertex order as an ordered sequence key."""
        return solver_key(SequenceFinalKey, items=self.vertex_order, ordered=True)

    def total_weight_key(self) -> NumberFinalKey:
        """Return the tree weight as an exact number key."""
        return solver_key(NumberFinalKey, value=self.total_weight)


@dataclass(frozen=True)
class MstThresholdResult:
    """When a variable-weight edge ``(u, v)`` belongs to the minimum spanning trees.

    Attributes:
        is_bridge: True when ``u`` and ``v`` are connected only through the edge itself.
        threshold: The minimax weight ``T`` of a ``u``-``v`` path without the edge; None for a
            bridge.
        every_mst_condition: When the edge is in every MST, such as ``"X < 5"``; None for a
            bridge, which is in every MST whatever its weight.
        some_mst_condition: When it is in at least one MST, such as ``"X <= 5"``; None for a
            bridge.
        bottleneck_path: A ``u``-``v`` path whose heaviest edge is ``T``; empty for a bridge.
    """

    is_bridge: bool
    threshold: float | None
    every_mst_condition: str | None
    some_mst_condition: str | None
    bottleneck_path: list[str]

    def threshold_key(self) -> NumberFinalKey | None:
        """Return the threshold as a number key, or None for a bridge."""
        return None if self.threshold is None else solver_key(NumberFinalKey, value=self.threshold)

    def every_mst_key(self) -> ExactStringFinalKey | None:
        """Return the "in every MST" condition as a string key, or None for a bridge."""
        return _condition_key(self.every_mst_condition)

    def some_mst_key(self) -> ExactStringFinalKey | None:
        """Return the "in some MST" condition as a string key, or None for a bridge."""
        return _condition_key(self.some_mst_condition)


def _condition_key(condition: str | None) -> ExactStringFinalKey | None:
    """Wrap a condition text as a key that ignores case and spaces (``x<5`` is ``X < 5``)."""
    if condition is None:
        return None
    return solver_key(
        ExactStringFinalKey, value=condition, case_sensitive=False, ignore_whitespace=True
    )


def solve_prim(graph: WeightedGraph, start: str) -> PrimResult:
    """Run Prim's algorithm on a connected undirected graph.

    Developer note: equal weights would make the order depend on heap internals, so each step
    takes the crossing edge with the smallest ``(weight, out_tree, join index of in_tree)``. The
    outside vertex is compared by Python string order. Among equal edges to the same outside
    vertex the one from the earliest joined tree vertex wins, as in CLRS, where ``DECREASE-KEY``
    changes a parent only on a strictly lighter edge. An entry whose ``out_tree`` already joined is
    dropped, so the heap top is always the minimum over the current crossing edges, and a step
    used the tie rule when the next top weighs the same as the edge just taken.

    Args:
        graph: An undirected graph without self-loops or repeated pairs.
        start: The vertex the tree grows from.

    Returns:
        The vertex order, the edge order, the tree weight and whether a tie decided the order.

    Raises:
        SolverInputError: If the graph is malformed or not connected, or ``start`` is unknown.
    """
    adjacency = undirected_adjacency(graph)
    require_vertex(adjacency, start)
    vertex_order = [start]
    edge_order: list[tuple[str, str]] = []
    total = Fraction()
    tie_broken = False
    frontier: list[_Crossing] = []
    _push_crossing(frontier, adjacency, vertex_order)
    while frontier:
        weight, outside, _, inside = heapq.heappop(frontier)
        _drop_joined(frontier, vertex_order)
        tie_broken |= bool(frontier) and frontier[0][0] == weight
        vertex_order.append(outside)
        edge_order.append((inside, outside))
        total += exact(weight)
        _push_crossing(frontier, adjacency, vertex_order)
        _drop_joined(frontier, vertex_order)
    if len(vertex_order) != len(adjacency):
        raise SolverInputError(messages.DISCONNECTED)
    return PrimResult(
        vertex_order=vertex_order,
        edge_order=edge_order,
        total_weight=to_float(total),
        tie_broken=tie_broken,
    )


def _push_crossing(
    frontier: list[_Crossing], adjacency: WeightedAdjacency, vertex_order: list[str]
) -> None:
    """Push the edges from the newest tree vertex to vertices still outside the tree.

    Args:
        frontier: The heap of crossing edges.
        adjacency: The checked adjacency.
        vertex_order: The tree's vertices in join order, the newest last.
    """
    joined_at = len(vertex_order) - 1
    vertex = vertex_order[joined_at]
    for neighbor, weight in adjacency[vertex]:
        if neighbor not in vertex_order:
            heapq.heappush(frontier, (weight, neighbor, joined_at, vertex))


def _drop_joined(frontier: list[_Crossing], vertex_order: list[str]) -> None:
    """Pop entries off the heap top until it is an edge to a vertex still outside the tree.

    Args:
        frontier: The heap of crossing edges.
        vertex_order: The tree's vertices.
    """
    while frontier and frontier[0][1] in vertex_order:
        heapq.heappop(frontier)


def solve_mst_edge_threshold(
    graph: WeightedGraph, u: str, v: str, variable_name: str = DEFAULT_VARIABLE
) -> MstThresholdResult:
    """Find for which weights ``X`` the edge ``(u, v)`` is in every MST, or in some MST.

    ``graph`` holds the fixed-weight edges. If it also lists an edge between ``u`` and ``v``, that
    edge is the variable one and its weight is ignored. By the cycle and cut properties, with
    ``T`` the minimax weight of a ``u``-``v`` path that avoids the edge, the edge is in every MST
    iff ``X < T`` and in some MST iff ``X <= T``; with no such path it is a bridge and is in every
    MST for all ``X``.

    Args:
        graph: An undirected graph, connected once the variable edge is added.
        u: One endpoint of the variable edge.
        v: The other endpoint.
        variable_name: The name of the variable weight in the condition texts.

    Returns:
        The threshold, the two conditions and a path that attains the threshold.

    Raises:
        SolverInputError: If the graph is malformed or not connected with the edge, an endpoint
            is unknown, the endpoints are equal or the variable name is empty.
    """
    adjacency = _without_edge(undirected_adjacency(graph), u, v)
    if not variable_name:
        raise SolverInputError(messages.EMPTY_VARIABLE)
    from_u = reachable(adjacency, u)
    if v not in from_u:
        if from_u | reachable(adjacency, v) != adjacency.keys():
            raise SolverInputError(messages.DISCONNECTED)
        return MstThresholdResult(
            is_bridge=True,
            threshold=None,
            every_mst_condition=None,
            some_mst_condition=None,
            bottleneck_path=[],
        )
    if from_u != adjacency.keys():
        raise SolverInputError(messages.DISCONNECTED)
    threshold, path = _bottleneck_path(adjacency, u, v)
    shown = _format_number(threshold)
    return MstThresholdResult(
        is_bridge=False,
        threshold=threshold,
        every_mst_condition=EVERY_MST_CONDITION.format(variable=variable_name, threshold=shown),
        some_mst_condition=SOME_MST_CONDITION.format(variable=variable_name, threshold=shown),
        bottleneck_path=path,
    )


def _without_edge(adjacency: WeightedAdjacency, u: str, v: str) -> WeightedAdjacency:
    """Check the endpoints and drop any edge between them.

    Args:
        adjacency: The checked adjacency of the whole graph.
        u: One endpoint of the variable edge.
        v: The other endpoint.

    Returns:
        The adjacency of the graph without the ``u``-``v`` edge.

    Raises:
        SolverInputError: If an endpoint is unknown or both are the same vertex.
    """
    require_vertex(adjacency, u)
    require_vertex(adjacency, v)
    if u == v:
        raise SolverInputError(messages.SAME_ENDPOINTS.format(vertex=u))
    pair = {u, v}
    return {
        node: [(other, w) for other, w in edges if {node, other} != pair]
        for node, edges in adjacency.items()
    }


def _bottleneck_path(adjacency: WeightedAdjacency, u: str, v: str) -> tuple[float, list[str]]:
    """Find a ``u``-``v`` path whose heaviest edge is as light as possible.

    Developer note: this is Dijkstra with "heaviest edge so far" as the path cost. The cost never
    drops along a path, so the first time a vertex is popped its cost is final. Heap entries are
    ``(cost, vertex, parent)``, so equal costs settle in name order and the path is stable.

    Args:
        adjacency: An adjacency in which ``v`` is reachable from ``u``.
        u: The start vertex.
        v: The target vertex.

    Returns:
        The minimax weight and the path from ``u`` to ``v``.
    """
    parents: dict[str, str] = {}
    settled = {u}
    heap = [(weight, neighbor, u) for neighbor, weight in adjacency[u]]
    heapq.heapify(heap)
    cost = 0.0
    while v not in settled:
        cost, vertex, parent = heapq.heappop(heap)
        if vertex in settled:
            continue
        settled.add(vertex)
        parents[vertex] = parent
        for neighbor, weight in adjacency[vertex]:
            if neighbor not in settled:
                heapq.heappush(heap, (max(cost, weight), neighbor, vertex))
    path = [v]
    while path[-1] != u:
        path.append(parents[path[-1]])
    path.reverse()
    return cost, path


def _format_number(value: float) -> str:
    """Show a number in fixed point without trailing zeros, as a student writes it.

    ``5.0`` is ``"5"`` and ``1e-07`` is ``"0.0000001"``; adding ``0.0`` turns ``-0.0`` into ``0``.
    """
    return format(Decimal(repr(value + 0.0)).normalize(), FIXED_POINT)
