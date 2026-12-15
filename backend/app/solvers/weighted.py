"""Checked adjacency for undirected weighted graphs, shared by the MST solvers."""

from collections import deque

from app import messages
from app.solvers.limits import GRAPH_EDGES_MAX
from app.solvers.types import SolverInputError, WeightedGraph
from app.solvers.validation import require_at_most, require_finite, require_nodes, require_vertex

# Each node maps to its (neighbour, weight) pairs, in edge-list order.
type WeightedAdjacency = dict[str, list[tuple[str, float]]]


def undirected_adjacency(graph: WeightedGraph) -> WeightedAdjacency:
    """Validate an undirected weighted graph and build its adjacency.

    Args:
        graph: The graph.

    Returns:
        Every node, each with its neighbours and edge weights.

    Raises:
        SolverInputError: If the graph is directed or too large, a node is empty, too long or
            repeated, an edge names an unknown vertex, is a self-loop, repeats a pair or has a
            non-finite weight.
    """
    if graph.directed:
        raise SolverInputError(messages.DIRECTED_GRAPH)
    require_nodes(graph.nodes)
    require_at_most(len(graph.edges), GRAPH_EDGES_MAX, messages.TOO_MANY_EDGES)
    adjacency: WeightedAdjacency = {node: [] for node in graph.nodes}
    pairs: set[frozenset[str]] = set()
    for edge in graph.edges:
        require_vertex(adjacency, edge.u)
        require_vertex(adjacency, edge.v)
        if edge.u == edge.v:
            raise SolverInputError(messages.SELF_LOOP.format(u=edge.u, v=edge.v))
        require_finite(edge.u, edge.v, edge.weight)
        pair = frozenset((edge.u, edge.v))
        if pair in pairs:
            raise SolverInputError(messages.PARALLEL_EDGE.format(u=edge.u, v=edge.v))
        pairs.add(pair)
        adjacency[edge.u].append((edge.v, edge.weight))
        adjacency[edge.v].append((edge.u, edge.weight))
    return adjacency


def reachable(adjacency: WeightedAdjacency, start: str) -> set[str]:
    """Return every vertex reachable from ``start``, itself included.

    Args:
        adjacency: A checked adjacency.
        start: A vertex in it.

    Returns:
        The reachable vertices.
    """
    seen = {start}
    queue = deque([start])
    while queue:
        for neighbor, _ in adjacency[queue.popleft()]:
            if neighbor not in seen:
                seen.add(neighbor)
                queue.append(neighbor)
    return seen
